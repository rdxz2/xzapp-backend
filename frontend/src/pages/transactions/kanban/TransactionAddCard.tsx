import React from 'react';
import { Card, Button, Input, InputNumber, Space, DatePicker, theme } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { ActiveFormState } from '../types';
import { TransactionTypeToggle } from '../TransactionTypeToggle';
import { useCardDraft } from './useCardDraft';
import { amountFormatter, amountParser, handleAmountKeyDown } from '../../../utils/formatters';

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
  const [form, setField] = useCardDraft(activeForm, onFieldChange);

  return (
    <div ref={cardRef}>
      <Card
        size="small"
        style={{
          marginBottom: 6,
          borderColor: form.type === 'income' ? token.colorSuccess : token.colorError,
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
              value={form.date ? dayjs(form.date) : dayjs()}
              onChange={(d) => {
                setField('date', d ? d.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'));
              }}
              allowClear={false}
              format="YYYY-MM-DD"
            />

            <Input
              size="small"
              placeholder="Name (e.g. Dairy Queen)"
              value={form.name}
              onChange={(e) => setField('name', e.target.value)}
              autoFocus
            />

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <TransactionTypeToggle
                value={form.type}
                onChange={(val) => setField('type', val)}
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
                value={form.amount}
                onChange={(val) => setField('amount', val)}
              />
              <span
                onClick={() => setField('is_paid', !form.is_paid)}
                title={form.is_paid ? 'Paid (click to mark unpaid)' : 'Unpaid (click to mark paid)'}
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
                  backgroundColor: form.is_paid ? token.colorPrimary : token.colorFillAlter,
                  color: form.is_paid ? '#ffffff' : token.colorTextQuaternary,
                  border: `1px solid ${form.is_paid ? token.colorPrimary : token.colorBorderSecondary}`,
                }}
              >
                Paid
              </span>
            </div>

            <Input
              size="small"
              placeholder="Note (optional)"
              value={form.note}
              onChange={(e) => setField('note', e.target.value)}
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
                disabled={!form.name || !form.amount || submitting}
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
