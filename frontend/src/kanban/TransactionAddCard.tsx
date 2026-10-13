import React from 'react';
import { Card, Button, Input, InputNumber, Space, Radio, theme } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import type { ActiveFormState } from './types';
import { amountFormatter, amountParser, handleAmountKeyDown } from './formatters';

interface TransactionAddCardProps {
  cardRef: React.RefObject<HTMLDivElement | null>;
  activeForm: ActiveFormState;
  submitting: boolean;
  onFieldChange: <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export const TransactionAddCard: React.FC<TransactionAddCardProps> = ({
  cardRef,
  activeForm,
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
            activeForm.type === 'income'
              ? token.colorSuccess
              : token.colorError,
          background: token.colorBgContainer,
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
              value={activeForm.type}
              onChange={(e) => onFieldChange('type', e.target.value)}
              style={{ width: '100%', display: 'flex' }}
            >
              <Radio.Button
                value="expense"
                style={{
                  flex: 1,
                  textAlign: 'center',
                  backgroundColor: activeForm.type === 'expense' ? token.colorError : undefined,
                  borderColor: activeForm.type === 'expense' ? token.colorError : undefined,
                  color: activeForm.type === 'expense' ? '#ffffff' : undefined,
                }}
              >
                Expense (-)
              </Radio.Button>
              <Radio.Button
                value="income"
                style={{
                  flex: 1,
                  textAlign: 'center',
                  backgroundColor: activeForm.type === 'income' ? token.colorSuccess : undefined,
                  borderColor: activeForm.type === 'income' ? token.colorSuccess : undefined,
                  color: activeForm.type === 'income' ? '#ffffff' : undefined,
                }}
              >
                Income (+)
              </Radio.Button>
            </Radio.Group>

            <Input
              size="small"
              placeholder="Name (e.g. Dairy Queen)"
              value={activeForm.name}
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
              value={activeForm.amount}
              onChange={(val) => onFieldChange('amount', val)}
            />

            <Input
              size="small"
              placeholder="Note (optional)"
              value={activeForm.note}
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
                disabled={!activeForm.name || !activeForm.amount || submitting}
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
