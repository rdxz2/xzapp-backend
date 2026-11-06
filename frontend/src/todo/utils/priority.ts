import type { GlobalToken } from 'antd';
import type { Priority } from '../types';

export const PRIORITIES: Priority[] = [1, 2, 3, 4];

/** Todoist-style ring color: p1 red, p2 orange, p3 blue, p4 neutral. */
export function priorityColor(priority: Priority, token: GlobalToken): string {
  switch (priority) {
    case 1:
      return token.colorError;
    case 2:
      return token.orange6;
    case 3:
      return token.colorPrimary;
    default:
      return token.colorTextQuaternary;
  }
}

export const priorityLabel = (priority: Priority) => (priority === 4 ? 'P4 (none)' : `P${priority}`);
