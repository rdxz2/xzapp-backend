import { useCallback, useState } from 'react';
import { App } from 'antd';
import { useNavigate } from 'react-router';
import { deleteTask, errorMessage, updateTask } from '../api';
import type { Task } from '../types';
import type { TaskRowHandlers } from '../components/TaskRow';
import { TaskEditModal } from '../components/TaskEditModal';
import { MoveTaskModal } from '../components/MoveTaskModal';
import { useProjects } from './projectsContext';

interface Options {
  /** Refresh the page data after any change */
  onChanged: () => void;
  /** Runs after a delete instead of onChanged (e.g. leave the deleted task's page) */
  onDeleted?: (task: Task) => void;
}

/** Complete (with undo), edit, move and delete tasks; render `modals` once in the page. */
export function useTaskActions({ onChanged, onDeleted }: Options) {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const { reload: reloadProjects } = useProjects();
  const [editing, setEditing] = useState<Task | null>(null);
  const [moving, setMoving] = useState<Task | null>(null);

  const changed = useCallback(() => {
    onChanged();
    void reloadProjects();
  }, [onChanged, reloadProjects]);

  const toggle = useCallback(
    async (task: Task, completed: boolean) => {
      try {
        await updateTask(task.id, { is_completed: completed });
        changed();
        if (completed) {
          const key = `done-${task.id}`;
          message.success({
            key,
            content: (
              <span>
                Completed “{task.title}” ·{' '}
                <a
                  onClick={async () => {
                    message.destroy(key);
                    await updateTask(task.id, { is_completed: false });
                    changed();
                  }}
                >
                  Undo
                </a>
              </span>
            ),
          });
        }
      } catch (err) {
        message.error(errorMessage(err, 'Could not update the task'));
      }
    },
    [changed, message],
  );

  const remove = useCallback(
    (task: Task) => {
      modal.confirm({
        title: `Delete “${task.title}”?`,
        content:
          task.child_count > 0
            ? `Its ${task.child_count} subtask${task.child_count === 1 ? '' : 's'} and everything below ${task.child_count === 1 ? 'it' : 'them'} will be deleted too. This cannot be undone.`
            : 'This cannot be undone.',
        okText: 'Delete',
        okButtonProps: { danger: true },
        onOk: async () => {
          try {
            await deleteTask(task.id);
            message.success('Task deleted');
            if (onDeleted) {
              onDeleted(task);
              void reloadProjects();
            } else changed();
          } catch (err) {
            message.error(errorMessage(err, 'Could not delete the task'));
          }
        },
      });
    },
    [modal, message, onDeleted, changed, reloadProjects],
  );

  const handlers: TaskRowHandlers = {
    onOpen: (task) => navigate(`/todo/tasks/${task.id}`),
    onToggle: (task, completed) => void toggle(task, completed),
    onEdit: setEditing,
    onMove: setMoving,
    onDelete: remove,
  };

  const modals = (
    <>
      <TaskEditModal
        task={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          changed();
        }}
      />
      <MoveTaskModal
        task={moving}
        onClose={() => setMoving(null)}
        onMoved={() => {
          setMoving(null);
          changed();
        }}
      />
    </>
  );

  return { handlers, toggle, remove, edit: setEditing, move: setMoving, modals };
}
