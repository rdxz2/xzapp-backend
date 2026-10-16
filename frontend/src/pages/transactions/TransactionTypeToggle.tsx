import React from 'react';
import { ConfigProvider, Segmented, theme } from 'antd';
import type { ActiveFormState } from './types';

type TransactionType = ActiveFormState['type'];

interface TransactionTypeToggleProps {
  value: TransactionType;
  onChange: (value: TransactionType) => void;
  /** In the income column a positive row is income; in a spending column it is an allocation from the pool */
  isIncomeCategory?: boolean;
}

/** Expense/Income (or Expense/Allocate) switch; the selected option is filled red (expense) or green (positive). */
export const TransactionTypeToggle: React.FC<TransactionTypeToggleProps> = ({ value, onChange, isIncomeCategory = false }) => {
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
          { label: isIncomeCategory ? 'Income' : 'Allocate', value: 'income' },
        ]}
      />
    </ConfigProvider>
  );
};
