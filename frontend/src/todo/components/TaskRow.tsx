import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { Button, Dropdown, Flex, Typography, theme } from 'antd';
import { Link } from 'react-router';
import {
  DeleteOutlined,
  EditOutlined,
  CommentOutlined,
  EllipsisOutlined,
  FileTextOutlined,
  HolderOutlined,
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
  onToggle,
  onEdit,
  onMove,
  onDelete,
}: Props) {
  const { token } = theme.useToken();
  const parent = task.ancestors[task.ancestors.length - 1];
  const hasMeta =
    !!task.deadline || task.tags.length > 0 || task.child_count > 0 || task.comment_count > 0 || showLocation || (!!task.description && !showDescription);

  return (
    <div
      className="task-row"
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
        ...style,
      }}
    >
      <span
        className="drag-handle"
        {...dragHandleProps}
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
        <div style={{ wordBreak: 'break-word' }}>
          <Typography.Text
            delete={task.is_completed}
            type={task.is_completed ? 'secondary' : undefined}
            style={{ fontSize: 15 }}
          >
            <Link
              to={`/todo/tasks/${task.id}`}
              className="task-title"
              style={{ '--task-title-hover': token.colorPrimary } as CSSProperties}
            >
              {task.title}
            </Link>
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 6, whiteSpace: 'nowrap' }}>
            #{task.id}
          </Typography.Text>
        </div>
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
            {task.comment_count > 0 && (
              <Typography.Text
                type="secondary"
                style={{ fontSize: 12, whiteSpace: 'nowrap' }}
                title={`${task.comment_count} comment${task.comment_count === 1 ? '' : 's'}`}
              >
                <CommentOutlined style={{ marginRight: 4 }} />
                {task.comment_count}
              </Typography.Text>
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
      <span style={{ flexShrink: 0 }}>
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
    </div>
  );
}
