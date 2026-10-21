import React from 'react';
import { ConfigProvider, Segmented, Tooltip, theme } from 'antd';
import type { TxType as TransactionType } from './table/rows';

interface TransactionTypeToggleProps {
  value: TransactionType;
  onChange: (value: TransactionType) => void;
  /** In the income category a positive row is income; in a spending category it is an allocation from the pool */
  isIncomeCategory?: boolean;
  /** A flow category takes no allocations: Allocate is disabled */
  isFlowCategory?: boolean;
}

/** Expense/Income (or Expense/Allocate) switch; the selected option is filled red (expense) or green (positive). */
export const TransactionTypeToggle: React.FC<TransactionTypeToggleProps> = ({
  value,
  onChange,
  isIncomeCategory = false,
  isFlowCategory = false,
}) => {
  const { token } = theme.useToken();

  return (
    <ConfigProvider
      theme={{
        components: {
          Segmented: {
            itemSelectedBg: value === 'income' ? token.colorSuccess : token.colorError,
            itemSelectedColor: token.colorTextLightSolid,
          },
        },
      }}
    >
      <Segmented<TransactionType>
        size="small"
        value={value}
        onChange={onChange}
        options={[
          { label: isIncomeCategory ? 'Deduction' : 'Expense', value: 'expense' },
          {
            label: isFlowCategory ? (
              <Tooltip title="A flow category takes no allocations. Record a refund as income.">Allocate</Tooltip>
            ) : isIncomeCategory ? (
              'Income'
            ) : (
              'Allocate'
            ),
            value: 'income',
            disabled: isFlowCategory,
          },
        ]}
      />
    </ConfigProvider>
  );
};
