import React from 'react';
import { Tooltip, Typography, theme } from 'antd';
import type { BoardStats } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { useStatusColor } from '../../../utils/statusColor';
import type { PaidAndAll, Totals } from './rows';

const { Text } = Typography;

interface TotalsBarProps {
  totals: Totals;
  rowCount: number;
  /** Month figures (Starting carry-over, Remaining with its percentage bar), shown whatever the filters */
  stats: BoardStats;
}

const Figure: React.FC<{ label: string; value: PaidAndAll; color?: string; expectedColor?: string }> = ({
  label,
  value,
  color,
  expectedColor,
}) => (
  <span style={{ whiteSpace: 'nowrap' }}>
    <Text type="secondary" style={{ fontSize: 12 }}>
      {label}:{' '}
    </Text>
    <HumanAmount value={value.paid} strong style={{ color, fontSize: 13 }} />
    {Math.abs(value.paid - value.all) >= 0.01 && (
      <Text type="secondary" style={{ fontSize: 12 }}>
        {' ('}
        <HumanAmount value={value.all} style={{ fontSize: 12, color: expectedColor }} />
        {')'}
      </Text>
    )}
  </span>
);

/** Remaining share of the month's funds: paid bar, then the gap to the expected share in a lighter shade. */
const RemainingBar: React.FC<{ paidPct: number; expectedPct: number; paidColor: string; expectedColor: string }> = ({
  paidPct,
  expectedPct,
  paidColor,
  expectedColor,
}) => {
  const { token } = theme.useToken();
  const paid = Math.max(0, Math.min(100, paidPct));
  const expected = Math.max(0, Math.min(100, expectedPct));
  return (
    <span
      style={{
        display: 'inline-flex',
        width: 80,
        height: 6,
        borderRadius: 100,
        backgroundColor: token.colorFillTertiary,
        overflow: 'hidden',
        verticalAlign: 'middle',
      }}
    >
      <span style={{ width: `${Math.min(paid, expected)}%`, backgroundColor: paidColor, transition: 'width 0.3s ease' }} />
      <span
        style={{
          width: `${Math.abs(paid - expected)}%`,
          backgroundColor: expectedColor,
          opacity: 0.35,
          transition: 'width 0.3s ease',
        }}
      />
    </span>
  );
};

/**
 * Totals of the rows on screen, then the month's Starting carry-over and Remaining (with its percentage bar):
 * `<Paid> (<Expected>)`, the bracketed part only when unpaid rows make them differ.
 */
export const TotalsBar: React.FC<TotalsBarProps> = ({ totals, rowCount, stats }) => {
  const { token } = theme.useToken();
  const { getColor } = useStatusColor();
  const paidPct = stats.remaining_percentage;
  const expectedPct = stats.expected_percentage;
  const paidColor = getColor(paidPct, { preset: 'banner' });
  const expectedColor = getColor(expectedPct, { preset: 'banner' });
  const starting = { paid: Number(stats.starting_balance), all: Number(stats.expected_starting_balance) };
  const remaining = { paid: Number(stats.ending_balance), all: Number(stats.expected_ending_balance) };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 20, rowGap: 4 }}>
      <Text strong style={{ fontSize: 13 }}>
        Total ({rowCount} {rowCount === 1 ? 'row' : 'rows'})
      </Text>
      <Figure label="Income" value={totals.income} color={token.colorSuccess} />
      <Figure label="Allocated" value={totals.allocated} />
      <Figure label="Expenses" value={totals.expenses} color={token.colorError} />
      <Figure label="Net" value={totals.net} />
      <Tooltip title="Whole month, not affected by filters. Paid (expected)">
        <span
          style={{
            display: 'inline-flex',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            columnGap: 20,
            rowGap: 4,
            marginLeft: 'auto',
            paddingLeft: 20,
            borderLeft: `1px solid ${token.colorSplit}`,
          }}
        >
          <Figure label="Starting" value={starting} />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
            <Figure label="Remaining" value={remaining} color={paidColor} expectedColor={expectedColor} />
            <Text strong style={{ fontSize: 12, color: paidColor }}>
              {paidPct}%
            </Text>
            {Math.abs(remaining.paid - remaining.all) >= 0.01 && (
              <Text style={{ fontSize: 12, color: expectedColor, opacity: 0.65 }}>({expectedPct}%)</Text>
            )}
            <RemainingBar paidPct={paidPct} expectedPct={expectedPct} paidColor={paidColor} expectedColor={expectedColor} />
          </span>
        </span>
      </Tooltip>
    </div>
  );
};
