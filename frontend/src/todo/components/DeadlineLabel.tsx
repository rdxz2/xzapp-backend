import { Tooltip, Typography, theme } from 'antd';
import { CalendarOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { deadlineTooltip, formatDeadline, isOverdue } from '../utils/deadline';

interface Props {
  deadline: string | null;
  hasTime: boolean;
  completed?: boolean;
  fontSize?: number;
}

/** Human-readable deadline: red when overdue, green when today. */
export function DeadlineLabel({ deadline, hasTime, completed = false, fontSize = 12 }: Props) {
  const { token } = theme.useToken();
  if (!deadline) return null;
  const overdue = isOverdue(deadline, completed);
  const today = dayjs(deadline).isSame(dayjs(), 'day');
  const color = completed
    ? token.colorTextTertiary
    : overdue
      ? token.colorError
      : today
        ? token.colorSuccess
        : token.colorTextSecondary;
  return (
    <Tooltip title={deadlineTooltip(deadline, hasTime)}>
      <Typography.Text style={{ color, fontSize, whiteSpace: 'nowrap' }}>
        <CalendarOutlined style={{ marginRight: 4 }} />
        {formatDeadline(deadline, hasTime)}
      </Typography.Text>
    </Tooltip>
  );
}
