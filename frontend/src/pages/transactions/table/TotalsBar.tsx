import React from 'react';
import { Typography, theme } from 'antd';
import { HumanAmount } from '../../../components/HumanAmount';
import type { PaidAndAll, Totals } from './rows';

const { Text } = Typography;

interface TotalsBarProps {
  totals: Totals;
  rowCount: number;
}

const Figure: React.FC<{ label: string; value: PaidAndAll; color?: string }> = ({ label, value, color }) => (
  <span style={{ whiteSpace: 'nowrap' }}>
    <Text type="secondary" style={{ fontSize: 12 }}>
      {label}:{' '}
    </Text>
    <HumanAmount value={value.paid} strong style={{ color, fontSize: 13 }} />
    {value.paid !== value.all && (
      <Text type="secondary" style={{ fontSize: 12 }}>
        {' ('}
        <HumanAmount value={value.all} style={{ fontSize: 12 }} />
        {')'}
      </Text>
    )}
  </span>
);

/** Totals of the rows on screen: `<Paid> (<All>)`, the bracketed part only when unpaid rows make them differ. */
export const TotalsBar: React.FC<TotalsBarProps> = ({ totals, rowCount }) => {
  const { token } = theme.useToken();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 20, rowGap: 4 }}>
      <Text strong style={{ fontSize: 13 }}>
        Total ({rowCount} {rowCount === 1 ? 'row' : 'rows'})
      </Text>
      <Figure label="Income" value={totals.income} color={token.colorSuccess} />
      <Figure label="Allocated" value={totals.allocated} />
      <Figure label="Expenses" value={totals.expenses} color={token.colorError} />
      <Figure label="Net" value={totals.net} />
    </div>
  );
};
