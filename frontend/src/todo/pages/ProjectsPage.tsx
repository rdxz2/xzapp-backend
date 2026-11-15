import { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Collapse, Dropdown, Empty, Flex, Progress, Skeleton, Typography, theme } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  FolderOpenOutlined,
  HolderOutlined,
  InboxOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { deleteProject, errorMessage, getProjects, reorderProjects, updateProject } from '../api';
import type { Project } from '../types';
import { useProjects } from '../hooks/projectsContext';
import { useLiveVersion } from '../hooks/liveContext';
import { ProjectModal } from '../components/ProjectModal';

interface CardActions {
  onOpen: (p: Project) => void;
  onEdit: (p: Project) => void;
  onArchive: (p: Project, archived: boolean) => void;
  onDelete: (p: Project) => void;
}

function ProjectCard({
  project,
  dragHandleProps,
  dragging,
  overlay,
  ...actions
}: { project: Project; dragHandleProps?: object; dragging?: boolean; overlay?: boolean } & CardActions) {
  const { token } = theme.useToken();
  const percent = project.total_count ? Math.round((project.completed_count / project.total_count) * 100) : 0;
  const stat = (label: string, value: number, color?: string) => (
    <Flex vertical>
      <Typography.Text style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2, color }}>{value}</Typography.Text>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Typography.Text>
    </Flex>
  );
  return (
    <Card
      hoverable={!overlay}
      onClick={() => actions.onOpen(project)}
      style={{
        height: '100%',
        borderTop: `4px solid ${project.color}`,
        opacity: dragging ? 0.35 : project.is_archived ? 0.75 : 1,
        boxShadow: overlay ? token.boxShadowSecondary : undefined,
        cursor: overlay ? 'grabbing' : 'pointer',
      }}
      styles={{ body: { padding: 20 } }}
    >
      <Flex vertical gap={16}>
        <Flex align="flex-start" gap={8}>
          <span style={{ fontSize: 30, lineHeight: 1 }}>{project.emoji || '📁'}</span>
          <Typography.Title level={4} style={{ margin: 0, flex: 1, minWidth: 0 }} ellipsis={{ rows: 2 }}>
            {project.name}
          </Typography.Title>
          <span onClick={(e) => e.stopPropagation()}>
            {dragHandleProps && (
              <Button
                type="text"
                size="small"
                icon={<HolderOutlined />}
                aria-label="Drag to reorder"
                style={{ cursor: 'grab', touchAction: 'none' }}
                {...dragHandleProps}
              />
            )}
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'edit', icon: <EditOutlined />, label: 'Edit', onClick: () => actions.onEdit(project) },
                  {
                    key: 'archive',
                    icon: project.is_archived ? <FolderOpenOutlined /> : <InboxOutlined />,
                    label: project.is_archived ? 'Unarchive' : 'Archive',
                    onClick: () => actions.onArchive(project, !project.is_archived),
                  },
                  { type: 'divider' },
                  { key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true, onClick: () => actions.onDelete(project) },
                ],
              }}
            >
              <Button type="text" size="small" icon={<EllipsisOutlined />} aria-label="Project actions" />
            </Dropdown>
          </span>
        </Flex>
        <Flex gap={24}>
          {stat('Pending', project.pending_count)}
          {stat('Done', project.completed_count)}
          {stat('Overdue', project.overdue_count, project.overdue_count > 0 ? token.colorError : undefined)}
        </Flex>
        <Progress
          percent={percent}
          size="small"
          strokeColor={project.color}
          format={() => `${project.completed_count}/${project.total_count}`}
        />
      </Flex>
    </Card>
  );
}

function SortableProjectCard({ project, ...actions }: { project: Project } & CardActions) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: project.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <ProjectCard project={project} dragHandleProps={{ ...attributes, ...listeners }} dragging={isDragging} {...actions} />
    </div>
  );
}

const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 } as const;

export function ProjectsPage() {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const { projects, loading, reload, setProjects } = useProjects();
  const live = useLiveVersion();
  const [archived, setArchived] = useState<Project[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const loadArchived = useCallback(() => {
    getProjects('true').then(setArchived).catch(() => setArchived([]));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(loadArchived, [loadArchived, live]);

  const refresh = () => {
    void reload();
    loadArchived();
  };

  const actions: CardActions = {
    onOpen: (p) => navigate(`/todo/projects/${p.id}`),
    onEdit: (p) => {
      setEditing(p);
      setModalOpen(true);
    },
    onArchive: async (p, value) => {
      try {
        await updateProject(p.id, { is_archived: value });
        message.success(value ? 'Project archived' : 'Project restored');
        refresh();
      } catch (err) {
        message.error(errorMessage(err));
      }
    },
    onDelete: (p) =>
      modal.confirm({
        title: `Delete “${p.name}”?`,
        content: `All ${p.total_count} task${p.total_count === 1 ? '' : 's'} in it will be deleted too. This cannot be undone.`,
        okText: 'Delete',
        okButtonProps: { danger: true },
        onOk: async () => {
          try {
            await deleteProject(p.id);
            message.success('Project deleted');
            refresh();
          } catch (err) {
            message.error(errorMessage(err));
          }
        },
      }),
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = projects.findIndex((p) => p.id === active.id);
    const to = projects.findIndex((p) => p.id === over.id);
    const next = arrayMove(projects, from, to);
    setProjects(next);
    reorderProjects(next.map((p) => p.id)).catch((err) => {
      message.error(errorMessage(err, 'Could not save the order'));
      void reload();
    });
  };

  const activeProject = projects.find((p) => p.id === activeId);

  return (
    <Flex vertical gap={20}>
      <Flex align="center" justify="space-between" gap={12} wrap>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Projects
        </Typography.Title>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          New project
        </Button>
      </Flex>

      {loading ? (
        <div style={GRID}>
          {[0, 1, 2].map((i) => (
            <Card key={i}>
              <Skeleton active />
            </Card>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <Empty description="No projects yet">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
            Create your first project
          </Button>
        </Empty>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={(e) => setActiveId(Number(e.active.id))}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <SortableContext items={projects.map((p) => p.id)} strategy={rectSortingStrategy}>
            <div style={GRID}>
              {projects.map((p) => (
                <SortableProjectCard key={p.id} project={p} {...actions} />
              ))}
            </div>
          </SortableContext>
          <DragOverlay dropAnimation={{ duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
            {activeProject && <ProjectCard project={activeProject} dragHandleProps={{}} overlay {...actions} />}
          </DragOverlay>
        </DndContext>
      )}

      {archived.length > 0 && (
        <Collapse
          ghost
          items={[
            {
              key: 'archived',
              label: <Typography.Text type="secondary">Archived ({archived.length})</Typography.Text>,
              children: (
                <div style={GRID}>
                  {archived.map((p) => (
                    <ProjectCard key={p.id} project={p} {...actions} />
                  ))}
                </div>
              ),
            },
          ]}
        />
      )}

      <ProjectModal
        open={modalOpen}
        project={editing}
        onClose={() => setModalOpen(false)}
        onSaved={(saved) => {
          setModalOpen(false);
          refresh();
          if (!editing) navigate(`/todo/projects/${saved.id}`);
        }}
      />
    </Flex>
  );
}
