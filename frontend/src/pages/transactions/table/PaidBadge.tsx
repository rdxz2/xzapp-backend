import React from 'react';
import { theme } from 'antd';

interface PaidBadgeProps {
  paid: boolean;
  /** Toggles paid/unpaid; the click then does not reach the row. Without it the click passes through. */
  onToggle?: () => void;
}

/** "Paid" badge of the table and mobile list: filled when paid, greyed out when unpaid (same look as the Kanban rows). */
export const PaidBadge: React.FC<PaidBadgeProps> = ({ paid, onToggle }) => {
  const { token } = theme.useToken();
  return (
    <span
      onClick={(e) => {
        if (!onToggle) return;
        e.stopPropagation();
        onToggle();
      }}
      title={paid ? 'Paid (click to mark unpaid)' : 'Unpaid (click to mark paid)'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 6px',
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        lineHeight: '16px',
        cursor: 'pointer',
        userSelect: 'none',
        transition: 'all 0.2s ease',
        backgroundColor: paid ? token.colorPrimary : token.colorFillAlter,
        color: paid ? token.colorTextLightSolid : token.colorTextQuaternary,
        border: `1px solid ${paid ? token.colorPrimary : token.colorBorderSecondary}`,
      }}
    >
      Paid
    </span>
  );
};
