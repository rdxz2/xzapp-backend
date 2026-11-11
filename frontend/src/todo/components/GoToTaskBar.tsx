import { useEffect, useRef, useState, type RefObject } from 'react';
import { Flex, Input, Modal, Spin, Typography, theme, type InputRef } from 'antd';
import { FlagOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router';
import { getTask } from '../api';
import type { Task } from '../types';
import { useLoader } from '../hooks/useLoader';
import { priorityColor } from '../utils/priority';
import { ChildProgress } from './ChildProgress';
import { DeadlineLabel } from './DeadlineLabel';
import { MarkdownView } from './MarkdownView';
import { ProjectBadge } from './ProjectBadge';
import { TagChip } from './TagChip';

const DEBOUNCE_MS = 500;

/**
 * Ctrl+G opens a floating bar to jump to a task by id: type the id, the task is looked up after
 * 0.5s without typing and previewed, Enter opens it. Works from text fields too; Esc closes.
 */
export function GoToTaskBar() {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<InputRef>(null);

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.key.toLowerCase() !== 'g') return;
      // Another dialog (edit, move, confirm) keeps the keyboard
      if (e.target instanceof Element && e.target.closest('.ant-modal')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <Modal
      open={open}
      onCancel={() => setOpen(false)}
      afterOpenChange={(visible) => {
        if (visible) inputRef.current?.focus();
      }}
      footer={null}
      closable={false}
      destroyOnHidden
      width={520}
      style={{ top: 96 }}
      styles={{ body: { padding: 0 } }}
    >
      <GoToTaskPanel inputRef={inputRef} onClose={() => setOpen(false)} />
    </Modal>
  );
}

function GoToTaskPanel({ inputRef, onClose }: { inputRef: RefObject<InputRef | null>; onClose: () => void }) {
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const [value, setValue] = useState('');
  /** The id being looked up: follows `value` once typing has stopped for DEBOUNCE_MS */
  const [lookupId, setLookupId] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const id = value ? Number(value) : null;
  const { data, error, loading } = useLoader(
    async (): Promise<Task | null> => (lookupId === null ? null : getTask(lookupId)),
    [lookupId],
  );
  const waiting = id !== lookupId || loading;
  const task = !waiting && !error && data?.id === id ? data : null;

  const change = (text: string) => {
    const digits = text.replace(/\D/g, '');
    setValue(digits);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLookupId(digits ? Number(digits) : null), DEBOUNCE_MS);
  };

  const go = async () => {
    if (id === null) return;
    if (!task) {
      // Enter before the lookup finished: check now, and stay open when the task does not exist
      window.clearTimeout(timer.current);
      try {
        await getTask(id);
      } catch {
        setLookupId(id);
        return;
      }
    }
    onClose();
    navigate(`/todo/tasks/${id}`);
  };

  return (
    <Flex vertical gap={12}>
      <Input
        ref={inputRef}
        autoFocus
        size="large"
        variant="borderless"
        prefix={<Typography.Text type="secondary">#</Typography.Text>}
        suffix={waiting && id !== null ? <Spin size="small" /> : undefined}
        placeholder="Go to task id…"
        inputMode="numeric"
        value={value}
        onChange={(e) => change(e.target.value)}
        onPressEnter={() => void go()}
        aria-label="Task id"
      />
      {id !== null && !waiting && (
        <div style={{ borderTop: `1px solid ${token.colorBorderSecondary}`, padding: '12px 12px 4px' }}>
          {task ? <TaskPreview task={task} /> : <Typography.Text type="secondary">No task #{id}.</Typography.Text>}
        </div>
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12, padding: '0 12px' }}>
        Enter to open · Esc to close
      </Typography.Text>
    </Flex>
  );
}

function TaskPreview({ task }: { task: Task }) {
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={6}>
      <Typography.Text type="secondary" style={{ fontSize: 12, display: 'inline-flex', gap: 4, minWidth: 0 }}>
        <ProjectBadge project={task.project_detail} />
        {task.ancestors.map((a) => (
          <Flex key={a.id} gap={4} style={{ minWidth: 0 }}>
            <span>›</span>
            <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, maxWidth: 140 }}>
              {a.title}
            </Typography.Text>
          </Flex>
        ))}
      </Typography.Text>
      <Typography.Text
        strong
        delete={task.is_completed}
        type={task.is_completed ? 'secondary' : undefined}
        style={{ fontSize: 15, wordBreak: 'break-word' }}
      >
        {task.title}
      </Typography.Text>
      <Flex wrap align="center" gap={10} style={{ rowGap: 4 }}>
        <Typography.Text type={task.is_completed ? 'success' : 'secondary'} style={{ fontSize: 12 }}>
          {task.is_completed ? 'Completed' : 'Open'}
        </Typography.Text>
        <DeadlineLabel deadline={task.deadline} hasTime={task.deadline_has_time} completed={task.is_completed} />
        {task.priority < 4 && (
          <Typography.Text style={{ color: priorityColor(task.priority, token), fontSize: 12 }}>
            <FlagOutlined /> P{task.priority}
          </Typography.Text>
        )}
        {task.child_count > 0 && <ChildProgress done={task.child_done_count} total={task.child_count} />}
        {task.tags.map((tag) => (
          <TagChip key={tag.id} tag={tag} />
        ))}
      </Flex>
      {task.description.trim() && (
        <div style={{ maxHeight: 240, overflowY: 'auto', borderTop: `1px solid ${token.colorBorderSecondary}`, paddingTop: 8 }}>
          <MarkdownView value={task.description} style={{ fontSize: 13, color: token.colorTextSecondary }} />
        </div>
      )}
    </Flex>
  );
}
