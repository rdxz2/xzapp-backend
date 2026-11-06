import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { Button, Dropdown, Flex, Typography, theme } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  FileTextOutlined,
  HolderOutlined,
  RightOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import type { Task } from '../types';
import { PriorityCheckbox } from './PriorityCheckbox';
import { DeadlineLabel } from './DeadlineLabel';
import { TagChip } from './TagChip';
import { ChildProgress } from './ChildProgress';
import { ProjectBadge } from './ProjectBadge';
import { MarkdownView } from './MarkdownView';

export interface TaskRowHandlers {
  onOpen: (task: Task) => void;
  onToggle: (task: Task, completed: boolean) => void;
  onEdit: (task: Task) => void;
  onMove: (task: Task) => void;
  onDelete: (task: Task) => void;
}

interface Props extends TaskRowHandlers {
  task: Task;
  /** Show "Project › Parent" (cross-project lists) */
  showLocation?: boolean;
  /** Render the markdown description under the title (instead of just an icon) */
  showDescription?: boolean;
  /** Listeners/attributes for the drag handle; no handle when omitted */
  dragHandleProps?: HTMLAttributes<HTMLElement>;
  dragging?: boolean;
  overlay?: boolean;
  style?: CSSProperties;
  extra?: ReactNode;
}

export function TaskRow({
  task,
  showLocation = false,
  showDescription = false,
  dragHandleProps,
  dragging = false,
  overlay = false,
  style,
  extra,
  onOpen,
  onToggle,
  onEdit,
  onMove,
  onDelete,
}: Props) {
  const { token } = theme.useToken();
  const parent = task.ancestors[task.ancestors.length - 1];
  const hasMeta =
    !!task.deadline || task.tags.length > 0 || task.child_count > 0 || showLocation || (!!task.description && !showDescription);

  return (
    <div
      className="task-row"
      onClick={() => onOpen(task)}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: '10px 8px 10px 0',
        borderBottom: overlay ? 'none' : `1px solid ${token.colorBorderSecondary}`,
        background: overlay ? token.colorBgElevated : 'transparent',
        boxShadow: overlay ? token.boxShadowSecondary : 'none',
        borderRadius: overlay ? token.borderRadiusLG : 0,
        opacity: dragging ? 0.35 : 1,
        cursor: 'pointer',
        ...style,
      }}
    >
      <span
        className="drag-handle"
        {...dragHandleProps}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 20,
          paddingTop: 2,
          flexShrink: 0,
          display: 'flex',
          justifyContent: 'center',
          color: token.colorTextTertiary,
          cursor: dragHandleProps ? (overlay ? 'grabbing' : 'grab') : 'default',
          visibility: dragHandleProps ? 'visible' : 'hidden',
          touchAction: 'none',
        }}
      >
        <HolderOutlined />
      </span>
      <span style={{ paddingTop: 1 }}>
        <PriorityCheckbox
          priority={task.priority}
          checked={task.is_completed}
          onChange={(checked) => onToggle(task, checked)}
        />
      </span>
      <Flex vertical gap={4} style={{ flex: 1, minWidth: 0 }}>
        <Typography.Text
          delete={task.is_completed}
          type={task.is_completed ? 'secondary' : undefined}
          style={{ fontSize: 15, wordBreak: 'break-word' }}
        >
          {task.title}
        </Typography.Text>
        {showDescription && task.description.trim() && (
          <MarkdownView
            value={task.description}
            style={{
              fontSize: 13,
              color: task.is_completed ? token.colorTextTertiary : token.colorTextSecondary,
            }}
          />
        )}
        {hasMeta && (
          <Flex wrap align="center" gap={10} style={{ rowGap: 4 }}>
            <DeadlineLabel deadline={task.deadline} hasTime={task.deadline_has_time} completed={task.is_completed} />
            {task.child_count > 0 && <ChildProgress done={task.child_done_count} total={task.child_count} />}
            {task.description && !showDescription && (
              <FileTextOutlined style={{ color: token.colorTextTertiary, fontSize: 12 }} title="Has a description" />
            )}
            {task.tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} />
            ))}
            {showLocation && (
              <Typography.Text type="secondary" style={{ fontSize: 12, display: 'inline-flex', gap: 4, minWidth: 0 }}>
                <ProjectBadge project={task.project_detail} />
                {parent && (
                  <>
                    <span>›</span>
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, maxWidth: 180 }}>
                      {parent.title}
                    </Typography.Text>
                  </>
                )}
              </Typography.Text>
            )}
          </Flex>
        )}
      </Flex>
      {extra}
      <span onClick={(e) => e.stopPropagation()} style={{ flexShrink: 0 }}>
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              { key: 'edit', icon: <EditOutlined />, label: 'Edit', onClick: () => onEdit(task) },
              { key: 'move', icon: <SwapOutlined />, label: 'Move to…', onClick: () => onMove(task) },
              { type: 'divider' },
              { key: 'delete', icon: <DeleteOutlined />, label: 'Delete', danger: true, onClick: () => onDelete(task) },
            ],
          }}
        >
          <Button type="text" size="small" icon={<EllipsisOutlined />} aria-label="Task actions" />
        </Dropdown>
      </span>
      <RightOutlined style={{ color: token.colorTextQuaternary, fontSize: 11, paddingTop: 6, flexShrink: 0 }} />
    </div>
  );
}
