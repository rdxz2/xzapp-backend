import React from 'react';
import { ConfigProvider, Segmented, theme } from 'antd';
import type { ActiveFormState } from './types';

type TransactionType = ActiveFormState['type'];

interface TransactionTypeToggleProps {
  value: TransactionType;
  onChange: (value: TransactionType) => void;
}

/** Expense/Income switch; the selected option is filled red (expense) or green (income). */
export const TransactionTypeToggle: React.FC<TransactionTypeToggleProps> = ({ value, onChange }) => {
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
          { label: 'Expense', value: 'expense' },
          { label: 'Income', value: 'income' },
        ]}
      />
    </ConfigProvider>
  );
};
