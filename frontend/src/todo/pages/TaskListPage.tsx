import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Alert, App, Breadcrumb, Button, Card, Divider, Empty, Flex, Progress, Result, Skeleton, Switch, Tooltip, Typography, theme } from 'antd';
import { ArrowLeftOutlined, CompressOutlined, DeleteOutlined, EditOutlined, ExpandOutlined, FlagOutlined, SwapOutlined } from '@ant-design/icons';
import { Link, useNavigate, useParams } from 'react-router';
import { createTask, errorMessage, getProject, getTask, getTasks, reorderTasks, updateTask } from '../api';
import { MAX_DEPTH, type Project, type Task } from '../types';
import { useTaskActions } from '../hooks/useTaskActions';
import { useLoader } from '../hooks/useLoader';
import { useLocalStorageFlag } from '../hooks/useLocalStorageFlag';
import { useShortcuts } from '../hooks/useShortcuts';
import { useProjects } from '../hooks/projectsContext';
import { QuickAdd, QuickAddHelp } from '../components/QuickAdd';
import { SortableTaskList } from '../components/SortableTaskList';
import { PriorityCheckbox } from '../components/PriorityCheckbox';
import { DeadlineLabel } from '../components/DeadlineLabel';
import { TagChip } from '../components/TagChip';
import { ChildProgress } from '../components/ChildProgress';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { ShowMore } from '../components/ShowMore';
import { TaskComments } from '../components/TaskComments';
import { ProjectBadge } from '../components/ProjectBadge';
import { TaskId } from '../components/TaskId';
import { ProjectModal } from '../components/ProjectModal';
import { priorityColor } from '../utils/priority';
import type { ParsedQuickAdd } from '../utils/quickAdd';

interface PageData {
  task: Task | null;
  project: Project;
  /** Direct children, or the whole subtree when "show all subs" is on */
  tasks: Task[];
}

const SHOW_COMPLETED_KEY = 'tasks.showCompleted';
const SHOW_ALL_SUBS_KEY = 'tasks.showAllSubs';
const STICKY_COMPACT_KEY = 'tasks.stickyHeaderCompact';

const byPosition = (a: Task, b: Task) => a.position - b.position || a.id - b.id;

/** Siblings grouped by parent id (null = top level), each group in manual order. */
function groupByParent(tasks: Task[]): Map<number | null, Task[]> {
  const groups = new Map<number | null, Task[]>();
  for (const t of tasks) {
    const list = groups.get(t.parent) ?? [];
    list.push(t);
    groups.set(t.parent, list);
  }
  for (const list of groups.values()) list.sort(byPosition);
  return groups;
}

/** `/todo/projects/:projectId` (top-level tasks) and `/todo/tasks/:taskId` (a task and its direct children). */
export function TaskListPage() {
  const { projectId, taskId } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const { reload: reloadProjects } = useProjects();
  const [showCompleted, setShowCompleted, toggleShowCompleted] = useLocalStorageFlag(SHOW_COMPLETED_KEY);
  const [showAllSubs, setShowAllSubs, toggleShowAllSubs] = useLocalStorageFlag(SHOW_ALL_SUBS_KEY);
  const [stickyCompact, , toggleStickyCompact] = useLocalStorageFlag(STICKY_COMPACT_KEY);
  const [projectModalOpen, setProjectModalOpen] = useState(false);

  const { data, error, loading, reload: load, setData } = useLoader(async (): Promise<PageData> => {
    if (taskId) {
      const task = await getTask(Number(taskId));
      const [project, tasks] = await Promise.all([
        getProject(task.project),
        showAllSubs
          ? getTasks({ project: task.project }).then((all) =>
              all.filter((t) => t.ancestors.some((a) => a.id === task.id)),
            )
          : getTasks({ parent: task.id }),
      ]);
      return { task, project, tasks };
    }
    const pid = Number(projectId);
    const [project, tasks] = await Promise.all([
      getProject(pid),
      getTasks(showAllSubs ? { project: pid } : { project: pid, parent: 'root' }),
    ]);
    return { task: null, project, tasks };
  }, [projectId, taskId, showAllSubs]);
  const task = data?.task ?? null;
  const project = data?.project ?? null;
  const tasks = data?.tasks ?? [];
  const rootKey = task?.id ?? null;
  const groups = groupByParent(tasks);
  const setTask = (next: Task) => setData((prev) => ({ ...prev, task: next }));

  const { handlers, toggle, remove, edit, move, modals } = useTaskActions({
    onChanged: load,
    onDeleted: (deleted) => {
      if (task && deleted.id === task.id) {
        navigate(task.parent ? `/todo/tasks/${task.parent}` : `/todo/projects/${task.project}`);
      } else load();
    },
  });

  const add = async (parsed: ParsedQuickAdd) => {
    try {
      await createTask({
        ...(task ? { parent: task.id } : { project: Number(projectId) }),
        title: parsed.title,
        deadline: parsed.deadline ? parsed.deadline.toISOString() : null,
        deadline_has_time: parsed.hasTime,
        priority: parsed.priority ?? 4,
        tag_names: parsed.tags,
      });
      load();
      reloadProjects();
    } catch (err) {
      message.error(errorMessage(err, 'Could not add the task'));
      throw err;
    }
  };

  const reorder = (parentKey: number | null, ids: number[]) => {
    // Optimistic: put the visible siblings in their new order, hidden (completed) ones keep their slots,
    // then hand the existing positions out in the new order
    const siblings = groups.get(parentKey) ?? [];
    const byId = new Map(siblings.map((c) => [c.id, c]));
    const wanted = new Set(ids);
    const slots = siblings.flatMap((c, index) => (wanted.has(c.id) ? [index] : []));
    const next = [...siblings];
    slots.forEach((slot, k) => {
      next[slot] = byId.get(ids[k])!;
    });
    const positions = new Map(next.map((t, index) => [t.id, siblings[index].position]));
    setData((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (positions.has(t.id) ? { ...t, position: positions.get(t.id)! } : t)),
    }));
    reorderTasks(ids).catch((err) => {
      message.error(errorMessage(err, 'Could not save the order'));
      load();
    });
  };

  const saveDescription = async (markdown: string) => {
    if (!task || markdown === task.description) return;
    try {
      setTask(await updateTask(task.id, { description: markdown }));
    } catch (err) {
      message.error(errorMessage(err, 'Could not save the description'));
    }
  };

  // Autosave the description shortly after typing stops, and on blur
  const descriptionTimer = useRef<number | undefined>(undefined);
  const lastSavedDescription = useRef<string | null>(null);
  useEffect(() => () => window.clearTimeout(descriptionTimer.current), []);
  const queueDescription = (markdown: string) => {
    window.clearTimeout(descriptionTimer.current);
    descriptionTimer.current = window.setTimeout(() => void flushDescription(markdown), 1000);
  };
  const flushDescription = async (markdown: string) => {
    window.clearTimeout(descriptionTimer.current);
    if (lastSavedDescription.current === markdown) return;
    lastSavedDescription.current = markdown;
    await saveDescription(markdown);
  };

  const saveTitle = async (title: string) => {
    if (!task || !title.trim() || title === task.title) return;
    try {
      setTask(await updateTask(task.id, { title }));
    } catch (err) {
      message.error(errorMessage(err, 'Could not rename the task'));
    }
  };

  // Keyboard shortcuts (hinted in the switch labels' tooltips)
  useShortcuts({ s: toggleShowAllSubs, c: toggleShowCompleted });

  // Sticky header (title + metadata) once the task's title row scrolls out of view
  const [titleRow, setTitleRow] = useState<HTMLElement | null>(null);
  const [titleHidden, setTitleHidden] = useState(false);
  useEffect(() => {
    if (!titleRow) return;
    const observer = new IntersectionObserver(([entry]) => setTitleHidden(!entry.isIntersecting));
    observer.observe(titleRow);
    return () => observer.disconnect();
  }, [titleRow]);

  // Browser tab shows the open task's title (follows renames); restored when leaving the task
  const taskTitle = task?.title;
  useEffect(() => {
    if (!taskTitle) return;
    const previous = document.title;
    document.title = taskTitle;
    return () => {
      document.title = previous;
    };
  }, [taskTitle]);

  if (loading && !data) {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 6 }} />
      </Card>
    );
  }
  if (error || !project) {
    return (
      <Result
        status="404"
        title="Not found"
        subTitle="This task or project does not exist (anymore)."
        extra={<Button onClick={() => navigate('/todo/projects')}>Back to projects</Button>}
      />
    );
  }

  const visibleOf = (parentKey: number | null) => {
    const list = groups.get(parentKey) ?? [];
    return showCompleted ? list : list.filter((t) => !t.is_completed);
  };
  const visible = visibleOf(rootKey);
  const hiddenCount = showCompleted ? 0 : tasks.filter((t) => t.is_completed).length;

  const renderLevel = (parentKey: number | null, list: Task[]) => (
    <SortableTaskList
      tasks={list}
      onReorder={(ids) => reorder(parentKey, ids)}
      showDescription
      renderBelow={
        showAllSubs
          ? (t) => {
              const sub = visibleOf(t.id);
              return sub.length > 0 ? (
                <div style={{ marginLeft: 28, borderLeft: `1px solid ${token.colorBorderSecondary}` }}>
                  {renderLevel(t.id, sub)}
                </div>
              ) : null;
            }
          : undefined
      }
      {...handlers}
    />
  );
  const canAddChildren = !task || task.depth < MAX_DEPTH;

  const breadcrumb = [
    { key: 'projects', title: <Link to="/todo/projects">Projects</Link> },
    {
      key: `p${project.id}`,
      title: task ? (
        <Link to={`/todo/projects/${project.id}`}>
          <ProjectBadge project={project} />
        </Link>
      ) : (
        <ProjectBadge project={project} strong />
      ),
    },
    ...(task?.ancestors ?? []).map((a) => ({
      key: `t${a.id}`,
      title: (
        <Link to={`/todo/tasks/${a.id}`}>
          <Typography.Text ellipsis style={{ maxWidth: 200, color: 'inherit' }}>
            {a.title}
          </Typography.Text>
        </Link>
      ),
    })),
    ...(task
      ? [
          {
            key: `t${task.id}`,
            title: (
              <Typography.Text strong ellipsis style={{ maxWidth: 240 }}>
                {task.title}
              </Typography.Text>
            ),
          },
        ]
      : []),
  ];

  // Back goes one level up: the parent task, or the project for a top-level task.
  const parentTask = task?.ancestors[task.ancestors.length - 1];
  const back = task
    ? parentTask
      ? { to: `/todo/tasks/${parentTask.id}`, label: parentTask.title }
      : { to: `/todo/projects/${project.id}`, label: project.name }
    : null;

  // Pieces shared by the task card header and its sticky copy
  const breadcrumbRow = (
    <Flex align="center" gap={8} style={{ minWidth: 0 }}>
      {back && (
        <Tooltip title={`Back to ${back.label}`}>
          <Button
            type="text"
            size="small"
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate(back.to)}
            aria-label={`Back to ${back.label}`}
          />
        </Tooltip>
      )}
      <Breadcrumb items={breadcrumb} />
    </Flex>
  );
  // `compact` = the sticky bar's compact mode: smaller checkbox, title, buttons and metadata
  const taskCheckbox = (t: Task, compact: boolean) => (
    <span style={{ paddingTop: compact ? 3 : 6 }}>
      <PriorityCheckbox
        priority={t.priority}
        checked={t.is_completed}
        size={compact ? 18 : 24}
        onChange={(checked) => void toggle(t, checked)}
      />
    </span>
  );
  const taskActions = (t: Task, compact: boolean) => (
    <Flex gap={compact ? 0 : 4}>
      <Tooltip title="Edit">
        <Button type="text" size={compact ? 'small' : 'middle'} icon={<EditOutlined />} onClick={() => edit(t)} aria-label="Edit task" />
      </Tooltip>
      <Tooltip title="Move to…">
        <Button type="text" size={compact ? 'small' : 'middle'} icon={<SwapOutlined />} onClick={() => move(t)} aria-label="Move task" />
      </Tooltip>
      <Tooltip title="Delete">
        <Button
          type="text"
          size={compact ? 'small' : 'middle'}
          danger
          icon={<DeleteOutlined />}
          onClick={() => remove(t)}
          aria-label="Delete task"
        />
      </Tooltip>
    </Flex>
  );
  const taskMeta = (t: Task, compact: boolean) => {
    const fontSize = compact ? 12 : 13;
    return (
      <Flex wrap gap={compact ? 8 : 12} align="center" style={{ paddingLeft: compact ? 30 : 36 }}>
        <DeadlineLabel deadline={t.deadline} hasTime={t.deadline_has_time} completed={t.is_completed} fontSize={fontSize} />
        {t.priority < 4 && (
          <Typography.Text style={{ color: priorityColor(t.priority, token), fontSize }}>
            <FlagOutlined /> P{t.priority}
          </Typography.Text>
        )}
        {t.tags.map((tag) => (
          <TagChip key={tag.id} tag={tag} />
        ))}
        <ChildProgress done={t.child_done_count} total={t.child_count} width={compact ? 100 : 140} />
      </Flex>
    );
  };
  const titleDecoration = task?.is_completed ? 'line-through' : undefined;

  // Sticky bar: 12px wider than the card on each side, inner padding (20 + 12) lines its content up with the card's
  const STICKY_OVERHANG = 12;

  return (
    <Flex vertical gap={16}>
      {/* titleRow guard: a stale "hidden" from an unmounted title row never shows the bar */}
      {task && titleRow && titleHidden && (
        // Zero-height sticky anchor (negative margin cancels the flex gap) so showing the bar never shifts the page
        <div style={{ position: 'sticky', top: 8, zIndex: 10, height: 0, marginBottom: -16 }}>
          <Flex
            vertical
            gap={stickyCompact ? 4 : 12}
            style={{
              position: 'absolute',
              left: -STICKY_OVERHANG,
              right: -STICKY_OVERHANG,
              padding: `${stickyCompact ? 6 : 12}px ${20 + STICKY_OVERHANG}px`,
              // Halfway between the card (and description) background and the page background
              background: `color-mix(in srgb, ${token.colorBgContainer} 50%, ${token.colorBgLayout})`,
              border: `1px solid ${token.colorBorder}`,
              borderRadius: token.borderRadiusLG,
              boxShadow: token.boxShadowSecondary,
            }}
          >
            <Flex align="center" justify="space-between" gap={8}>
              {breadcrumbRow}
              <Tooltip title={stickyCompact ? 'Regular header' : 'Compact header'}>
                <Button
                  type="text"
                  size="small"
                  icon={stickyCompact ? <ExpandOutlined /> : <CompressOutlined />}
                  onClick={toggleStickyCompact}
                  aria-label={stickyCompact ? 'Regular header' : 'Compact header'}
                />
              </Tooltip>
            </Flex>
            <Flex gap={stickyCompact ? 8 : 12} align="flex-start">
              {taskCheckbox(task, stickyCompact)}
              <Flex align="baseline" gap={stickyCompact ? 6 : 10} style={{ flex: 1, minWidth: 0 }}>
                <Typography.Title
                  level={stickyCompact ? 5 : 3}
                  ellipsis={{ tooltip: task.title }}
                  onClick={() => titleRow.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  style={{ margin: 0, cursor: 'pointer', textDecoration: titleDecoration }}
                >
                  {task.title}
                </Typography.Title>
                <TaskId id={task.id} style={{ fontSize: stickyCompact ? 12 : 15 }} />
              </Flex>
              {taskActions(task, stickyCompact)}
            </Flex>
            {taskMeta(task, stickyCompact)}
          </Flex>
        </div>
      )}

      {breadcrumbRow}

      {task ? (
        <Card styles={{ body: { padding: 20 } }}>
          <Flex vertical gap={12}>
            <Flex ref={setTitleRow} gap={12} align="flex-start">
              {taskCheckbox(task, false)}
              <div style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>
                <Typography.Title
                  level={3}
                  className="task-title-editable"
                  title="Click to edit"
                  style={{ margin: 0, '--task-title-hover-bg': token.colorFillTertiary } as CSSProperties}
                  editable={{ text: task.title, onChange: (v) => void saveTitle(v), triggerType: ['text'] }}
                >
                  <span style={{ textDecoration: titleDecoration }}>{task.title}</span>
                </Typography.Title>
                <TaskId id={task.id} style={{ fontSize: 15, marginLeft: 10 }} />
              </div>
              {taskActions(task, false)}
            </Flex>
            {taskMeta(task, false)}
            <div style={{ paddingLeft: 24 }}>
              <ShowMore key={task.id} lines={100}>
                <MarkdownEditor
                  value={task.description}
                  onChange={queueDescription}
                  onBlur={(md) => void flushDescription(md)}
                  placeholder="Add a description…"
                  compact
                />
              </ShowMore>
            </div>
            <Divider style={{ margin: '4px 0' }} />
            <TaskComments key={task.id} taskId={task.id} />
          </Flex>
        </Card>
      ) : (
        <Flex vertical gap={8}>
          <Flex align="center" gap={12} wrap>
            <span style={{ fontSize: 32, lineHeight: 1 }}>{project.emoji || '📁'}</span>
            <Typography.Title level={2} style={{ margin: 0, flex: 1, minWidth: 0 }}>
              {project.name}
            </Typography.Title>
            <Button icon={<EditOutlined />} onClick={() => setProjectModalOpen(true)}>
              Edit
            </Button>
          </Flex>
          <Flex gap={16} wrap align="center">
            <Typography.Text type="secondary">{project.pending_count} pending</Typography.Text>
            <Typography.Text type="secondary">{project.completed_count} done</Typography.Text>
            {project.overdue_count > 0 && (
              <Typography.Text type="danger">{project.overdue_count} overdue</Typography.Text>
            )}
            {project.total_count > 0 && (
              <Progress
                percent={Math.round((project.completed_count / project.total_count) * 100)}
                size="small"
                strokeColor={project.color}
                style={{ width: 200, margin: 0 }}
              />
            )}
          </Flex>
          {project.is_archived && <Alert type="info" showIcon title="This project is archived." />}
        </Flex>
      )}

      <Flex vertical gap={8}>
        <Flex align="center" justify="space-between" gap={8} wrap>
          <Typography.Title level={5} style={{ margin: 0 }}>
            {task ? 'Subtasks' : 'Tasks'}
            {task && task.child_count > 0 && (
              <Typography.Text type="secondary" style={{ fontWeight: 400, marginLeft: 8 }}>
                {task.child_done_count}/{task.child_count} done
              </Typography.Text>
            )}
          </Typography.Title>
          <Flex align="center" gap={16} wrap>
            {canAddChildren && <QuickAddHelp />}
            <Flex align="center" gap={8}>
              <Tooltip title="Shortcut: S">
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  Show all subs
                </Typography.Text>
              </Tooltip>
              <Switch
                size="small"
                checked={showAllSubs}
                onChange={setShowAllSubs}
              />
            </Flex>
            <Flex align="center" gap={8}>
              <Tooltip title="Shortcut: C">
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  Show completed{hiddenCount > 0 ? ` (${hiddenCount})` : ''}
                </Typography.Text>
              </Tooltip>
              <Switch
                size="small"
                checked={showCompleted}
                onChange={setShowCompleted}
              />
            </Flex>
          </Flex>
        </Flex>

        {canAddChildren ? (
          <QuickAdd onSubmit={add} autoFocus={!task} />
        ) : (
          <Alert type="info" showIcon title={`Tasks can be nested at most ${MAX_DEPTH} levels deep.`} />
        )}

        {visible.length > 0 ? (
          renderLevel(rootKey, visible)
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={hiddenCount > 0 ? 'All done here 🎉' : task ? 'No subtasks yet' : 'No tasks yet'}
          />
        )}
      </Flex>

      {modals}
      <ProjectModal
        open={projectModalOpen}
        project={project}
        onClose={() => setProjectModalOpen(false)}
        onSaved={() => {
          setProjectModalOpen(false);
          load();
          reloadProjects();
        }}
      />
    </Flex>
  );
}
