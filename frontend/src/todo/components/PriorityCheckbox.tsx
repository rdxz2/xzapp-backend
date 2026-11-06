import { useState } from 'react';
import { theme } from 'antd';
import { CheckOutlined } from '@ant-design/icons';
import type { Priority } from '../types';
import { priorityColor } from '../utils/priority';

interface Props {
  priority: Priority;
  checked: boolean;
  onChange: (checked: boolean) => void;
  size?: number;
}

/** Round Todoist-style checkbox whose ring color shows the priority. */
export function PriorityCheckbox({ priority, checked, onChange, size = 20 }: Props) {
  const { token } = theme.useToken();
  const [hover, setHover] = useState(false);
  const color = priorityColor(priority, token);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? 'Mark as not completed' : 'Mark as completed'}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: '50%',
        border: `2px solid ${color}`,
        background: checked ? color : 'transparent',
        color: checked ? token.colorWhite : color,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        cursor: 'pointer',
        transition: 'background 0.15s',
      }}
    >
      {(checked || hover) && <CheckOutlined style={{ fontSize: Math.round(size * 0.55) }} />}
    </button>
  );
}
