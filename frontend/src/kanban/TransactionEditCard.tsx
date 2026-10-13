import React from 'react';
import { Card, Button, Input, InputNumber, Space, Radio, theme } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import type { EditingTxState } from './types';
import { amountFormatter, amountParser, handleAmountKeyDown } from './formatters';

interface TransactionEditCardProps {
  cardRef: React.RefObject<HTMLDivElement | null>;
  editingTx: EditingTxState;
  submitting: boolean;
  onFieldChange: <K extends keyof EditingTxState>(field: K, value: EditingTxState[K]) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export const TransactionEditCard: React.FC<TransactionEditCardProps> = ({
  cardRef,
  editingTx,
  submitting,
  onFieldChange,
  onSubmit,
  onCancel,
}) => {
  const { token } = theme.useToken();

  return (
    <div ref={cardRef}>
      <Card
        size="small"
        style={{
          marginBottom: 3,
          borderColor:
            editingTx.type === 'income'
              ? token.colorSuccess
              : token.colorError,
          background: token.colorBgContainer,
          boxShadow: `0 0 0 1px ${
            editingTx.type === 'income'
              ? token.colorSuccess
              : token.colorError
          }`,
        }}
        styles={{ body: { padding: 8 } }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          style={{ width: '100%', margin: 0, padding: 0 }}
        >
          <Space vertical size={8} style={{ width: '100%' }}>
            {/* Toggle between Expense / Income */}
            <Radio.Group
              size="small"
              buttonStyle="solid"
              optionType="button"
              value={editingTx.type}
              onChange={(e) => onFieldChange('type', e.target.value)}
              style={{ width: '100%', display: 'flex' }}
            >
              <Radio.Button
                value="expense"
                style={{
                  flex: 1,
                  textAlign: 'center',
                  backgroundColor: editingTx.type === 'expense' ? token.colorError : undefined,
                  borderColor: editingTx.type === 'expense' ? token.colorError : undefined,
                  color: editingTx.type === 'expense' ? '#ffffff' : undefined,
                }}
              >
                Expense (-)
              </Radio.Button>
              <Radio.Button
                value="income"
                style={{
                  flex: 1,
                  textAlign: 'center',
                  backgroundColor: editingTx.type === 'income' ? token.colorSuccess : undefined,
                  borderColor: editingTx.type === 'income' ? token.colorSuccess : undefined,
                  color: editingTx.type === 'income' ? '#ffffff' : undefined,
                }}
              >
                Income (+)
              </Radio.Button>
            </Radio.Group>

            <Input
              size="small"
              placeholder="Name (e.g. Dairy Queen)"
              value={editingTx.name}
              onChange={(e) => onFieldChange('name', e.target.value)}
              autoFocus
            />

            <InputNumber
              size="small"
              placeholder="Amount"
              style={{ width: '100%' }}
              min={0}
              formatter={amountFormatter}
              parser={amountParser}
              onKeyDown={handleAmountKeyDown}
              value={editingTx.amount}
              onChange={(val) => onFieldChange('amount', val)}
            />

            <Input
              size="small"
              placeholder="Note (optional)"
              value={editingTx.note}
              onChange={(e) => onFieldChange('note', e.target.value)}
            />

            <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
              <Button
                size="small"
                htmlType="button"
                icon={<CloseOutlined />}
                onClick={onCancel}
              >
                Cancel
              </Button>
              <Button
                type="primary"
                size="small"
                htmlType="submit"
                icon={<CheckOutlined />}
                loading={submitting}
                disabled={!editingTx.name || !editingTx.amount || submitting}
              >
                Save
              </Button>
            </Space>
          </Space>
        </form>
      </Card>
    </div>
  );
};
