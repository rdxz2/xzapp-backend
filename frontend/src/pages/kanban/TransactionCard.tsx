import React from 'react';
import { Card, Typography, Dropdown, Button, theme } from 'antd';
import type { MenuProps } from 'antd';
import { CopyOutlined, DeleteOutlined, CheckOutlined, EllipsisOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Transaction } from '../../types';
import { formatTransactionAmount } from '../../utils/formatters';
import { HumanAmount } from '../../components/HumanAmount';
import { getExpenseShadeColor } from '../../utils/expenseShade';
import { useSettings } from '../../hooks/useSettings';

const { Text } = Typography;

interface TransactionCardProps {
  tx: Transaction;
  categoryId: number;
  onClick: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onTogglePaid?: () => void;
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
  tx,
  onClick,
  onCopy,
  onDelete,
  onTogglePaid,
}) => {
  const { token } = theme.useToken();
  const { settings } = useSettings();
  const amount = Number(tx.amount);
  const isPaid = tx.is_paid !== false; // defaults to true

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
      label: 'Copy transaction',
      onClick: onCopy,
    },
    {
      type: 'divider',
    },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      danger: true,
      label: 'Delete transaction',
      onClick: onDelete,
    },
  ];

  return (
    <Dropdown menu={{ items: menuItems }} trigger={['contextMenu']}>
      <Card
        size="small"
        onClick={onClick}
        style={{
          marginBottom: 6,
          background: token.colorBgContainer,
          border: `1px solid ${token.colorBorderSecondary}`,
          cursor: 'pointer',
          transition: 'box-shadow 0.2s ease, border-color 0.2s ease',
        }}
        styles={{ body: { padding: '6px 8px' } }}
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
            <Text
              type="secondary"
              style={{
                fontSize: 11,
                display: 'block',
                marginBottom: 2,
                lineHeight: '14px',
              }}
            >
              {dayjs(tx.date).format('YYYY-MM-DD')}
            </Text>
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
              alwaysFull
              strong
              style={{
                color: amount < 0 ? getExpenseShadeColor(amount, settings, token) : token.colorError,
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
            <Dropdown menu={{ items: menuItems }} trigger={['click']}>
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
      </Card>
    </Dropdown>
  );
};
