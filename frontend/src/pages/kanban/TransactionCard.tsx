import React, { useEffect, useRef, useState } from 'react';
import { Typography, Dropdown, Button, theme } from 'antd';
import type { MenuProps } from 'antd';
import { CopyOutlined, DeleteOutlined, CheckOutlined, EllipsisOutlined } from '@ant-design/icons';
import type { Transaction } from '../../types';
import { formatTransactionAmount } from '../../utils/formatters';
import { HumanAmount } from '../../components/HumanAmount';
import { getExpenseShadeColor, getIncomeShadeColor } from '../../utils/expenseShade';
import { useSettings } from '../../hooks/useSettings';

const { Text } = Typography;

interface TransactionCardProps {
  tx: Transaction;
  categoryId: number;
  /** Just created: scroll into view and blink */
  highlighted?: boolean;
  onClick: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onTogglePaid?: () => void;
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
  tx,
  highlighted = false,
  onClick,
  onCopy,
  onDelete,
  onTogglePaid,
}) => {
  const { token } = theme.useToken();
  const [hovered, setHovered] = useState(false);
  const { settings } = useSettings();
  const amount = Number(tx.amount);
  const isPaid = tx.is_paid !== false; // defaults to true
  const rowRef = useRef<HTMLDivElement>(null);

  // Scroll the new row into view, then blink its background (Web Animations API, no CSS needed)
  useEffect(() => {
    const row = rowRef.current;
    if (!highlighted || !row) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    const animation = row.animate(
      [
        { backgroundColor: 'transparent', boxShadow: 'none' },
        { backgroundColor: token.colorPrimaryBg, boxShadow: `inset 0 0 0 1px ${token.colorPrimaryBorder}` },
        { backgroundColor: 'transparent', boxShadow: 'none' },
      ],
      { duration: 500, iterations: reduceMotion ? 1 : 2, easing: 'ease-in-out' },
    );
    return () => animation.cancel();
  }, [highlighted, token.colorPrimaryBg, token.colorPrimaryBorder]);

  const menuItems: MenuProps['items'] = [
    {
      key: 'toggle-paid',
      icon: <CheckOutlined />,
      label: isPaid ? 'Mark as Unpaid' : 'Mark as Paid',
      onClick: onTogglePaid,
    },
    {
      key: 'copy',
      icon: <CopyOutlined />,
      label: 'Copy',
      onClick: onCopy,
    },
    {
      type: 'divider',
    },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      danger: true,
      label: 'Delete',
      onClick: onDelete,
    },
  ];

  // Menu clicks bubble through the React tree (despite the portal) to the card's onClick, which opens the editor
  const menu: MenuProps = { items: menuItems, onClick: ({ domEvent }) => domEvent.stopPropagation() };

  return (
    <Dropdown menu={menu} trigger={['contextMenu']}>
      <div
        ref={rowRef}
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          padding: '6px 4px',
          borderRadius: token.borderRadiusSM,
          background: hovered ? token.colorFillTertiary : undefined,
          cursor: 'pointer',
          transition: 'background 0.2s ease',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text strong style={{ fontSize: 13, wordBreak: 'break-word', display: 'block' }}>
              {tx.name}
            </Text>
            {tx.note && (
              <Text
                type="secondary"
                style={{
                  fontSize: 11,
                  wordBreak: 'break-word',
                  display: 'block',
                  marginTop: 1,
                }}
              >
                {tx.note}
              </Text>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <HumanAmount
              value={tx.amount}
              fullText={formatTransactionAmount(tx.amount)}
              prefix={amount < 0 ? undefined : '+'}
              alwaysFull
              strong
              style={{
                color: amount < 0 ? getExpenseShadeColor(amount, settings, token) : getIncomeShadeColor(amount, settings, token),
                fontSize: 13,
                lineHeight: '18px',
              }}
            />
            <span
              onClick={(e) => {
                e.stopPropagation();
                if (onTogglePaid) {
                  onTogglePaid();
                }
              }}
              title={isPaid ? 'Paid (click to mark unpaid)' : 'Unpaid (click to mark paid)'}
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
                backgroundColor: isPaid ? token.colorPrimary : token.colorFillAlter,
                color: isPaid ? '#ffffff' : token.colorTextQuaternary,
                border: `1px solid ${isPaid ? token.colorPrimary : token.colorBorderSecondary}`,
              }}
            >
              Paid
            </span>
            <Dropdown menu={menu} trigger={['click']}>
              <Button
                type="text"
                size="small"
                icon={<EllipsisOutlined style={{ fontSize: 13, color: token.colorTextSecondary }} />}
                onClick={(e) => e.stopPropagation()}
                style={{ width: 18, height: 18, padding: 0 }}
                aria-label="Transaction options"
              />
            </Dropdown>
          </div>
        </div>
      </div>
    </Dropdown>
  );
};
