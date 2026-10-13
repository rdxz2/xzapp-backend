import React from 'react';
import { Card, Typography, Dropdown, theme } from 'antd';
import type { MenuProps } from 'antd';
import { CopyOutlined, DeleteOutlined } from '@ant-design/icons';
import type { Transaction } from '../types';
import { formatTransactionAmount } from './formatters';

const { Text } = Typography;

interface TransactionCardProps {
  tx: Transaction;
  categoryId: number;
  isBeingDragged: boolean;
  onDragStart: (e: React.DragEvent, tx: Transaction, categoryId: number) => void;
  onDragEnd: () => void;
  onClick: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

export const TransactionCard: React.FC<TransactionCardProps> = ({
  tx,
  categoryId,
  isBeingDragged,
  onDragStart,
  onDragEnd,
  onClick,
  onCopy,
  onDelete,
}) => {
  const { token } = theme.useToken();

  const menuItems: MenuProps['items'] = [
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
        draggable
        onDragStart={(e) => onDragStart(e, tx, categoryId)}
        onDragEnd={onDragEnd}
        onClick={onClick}
        style={{
          marginBottom: 3,
          background: token.colorBgContainer,
          border: `1px solid ${token.colorBorderSecondary}`,
          cursor: 'pointer',
          opacity: isBeingDragged ? 0.4 : 1,
          transition: 'opacity 0.2s ease, box-shadow 0.2s ease',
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
          <Text
            strong
            style={{
              color:
                Number(tx.amount) >= 0
                  ? token.colorSuccess
                  : token.colorError,
              fontSize: 13,
              lineHeight: '18px',
              flexShrink: 0,
            }}
          >
            {formatTransactionAmount(tx.amount)}
          </Text>
        </div>
      </Card>
    </Dropdown>
  );
};
