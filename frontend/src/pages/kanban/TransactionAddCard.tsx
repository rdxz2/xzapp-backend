import React, { useEffect } from 'react';
import { Card, Button, Input, InputNumber, Space, DatePicker, theme } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { ActiveFormState } from './types';
import { TransactionTypeToggle } from './TransactionTypeToggle';
import { amountFormatter, amountParser, handleAmountKeyDown } from '../../utils/formatters';

interface TransactionAddCardProps {
  cardRef: React.RefObject<HTMLDivElement | null>;
  activeForm: ActiveFormState;
  submitting: boolean;
  onFieldChange: <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => void;
  onSubmit: () => void;
  onCancel: () => void;
  isIncomeCategory?: boolean;
}

export const TransactionAddCard: React.FC<TransactionAddCardProps> = ({
  cardRef,
  activeForm,
  submitting,
  onFieldChange,
  onSubmit,
  onCancel,
  isIncomeCategory = false,
}) => {
  const { token } = theme.useToken();

  useEffect(() => {
    if (!activeForm.date) {
      onFieldChange('date', dayjs().format('YYYY-MM-DD'));
    }
  }, [activeForm.date, onFieldChange]);

  return (
    <div ref={cardRef}>
      <Card
        size="small"
        style={{
          marginBottom: 6,
          borderColor: activeForm.type === 'income' ? token.colorSuccess : token.colorError,
          background: token.colorBgContainer,
        }}
        styles={{ body: { padding: 8 } }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onCancel();
            }
          }}
          style={{ width: '100%', margin: 0, padding: 0 }}
        >
          <Space vertical size={8} style={{ width: '100%' }}>
            <DatePicker
              size="small"
              style={{ width: '100%' }}
              value={activeForm.date ? dayjs(activeForm.date) : dayjs()}
              onChange={(d) => {
                onFieldChange('date', d ? d.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'));
              }}
              allowClear={false}
              format="YYYY-MM-DD"
            />

            <Input
              size="small"
              placeholder="Name (e.g. Dairy Queen)"
              value={activeForm.name}
              onChange={(e) => onFieldChange('name', e.target.value)}
              autoFocus
            />

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <TransactionTypeToggle
                value={activeForm.type}
                onChange={(val) => onFieldChange('type', val)}
                isIncomeCategory={isIncomeCategory}
              />
              <InputNumber
                size="small"
                placeholder="Amount"
                style={{ flex: 1 }}
                min={0}
                formatter={amountFormatter}
                parser={amountParser}
                onKeyDown={handleAmountKeyDown}
                value={activeForm.amount}
                onChange={(val) => onFieldChange('amount', val)}
              />
              <span
                onClick={() => onFieldChange('is_paid', !activeForm.is_paid)}
                title={activeForm.is_paid ? 'Paid (click to mark unpaid)' : 'Unpaid (click to mark paid)'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '3px 8px',
                  borderRadius: 4,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.2s ease',
                  backgroundColor: activeForm.is_paid ? token.colorPrimary : token.colorFillAlter,
                  color: activeForm.is_paid ? '#ffffff' : token.colorTextQuaternary,
                  border: `1px solid ${activeForm.is_paid ? token.colorPrimary : token.colorBorderSecondary}`,
                }}
              >
                Paid
              </span>
            </div>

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
