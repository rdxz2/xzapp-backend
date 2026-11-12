import type { CSSProperties, MouseEvent } from 'react';
import { App, Typography, theme } from 'antd';

/** A task's `#<id>` in secondary text, tinted on hover (`.task-id` in `src/index.css`); clicking it copies the id (digits only) to the clipboard. */
export function TaskId({ id, style }: { id: number; style?: CSSProperties }) {
  const { message } = App.useApp();
  const { token } = theme.useToken();

  const copy = async (e: MouseEvent) => {
    // Keep the click away from the surrounding title (click-to-edit on the task page)
    e.stopPropagation();
    await navigator.clipboard.writeText(String(id));
    message.success({ content: `Copied task id ${id}`, key: 'task-id-copy', duration: 1.5 });
  };

  return (
    <Typography.Text
      type="secondary"
      title="Click to copy the task id"
      className="task-id"
      onClick={(e) => void copy(e)}
      style={{ whiteSpace: 'nowrap', '--task-id-hover-bg': token.colorFillTertiary, ...style } as CSSProperties}
    >
      #{id}
    </Typography.Text>
  );
}
