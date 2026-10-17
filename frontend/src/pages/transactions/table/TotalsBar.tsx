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

const MONTH_HINT = 'Whole month, not affected by filters';

const differs = (value: PaidAndAll) => Math.abs(value.paid - value.all) >= 0.01;

const Label: React.FC<{ text: string; hint?: string }> = ({ text, hint }) => {
  const label = (
    <Text type="secondary" style={{ fontSize: 12 }}>
      {text}:{' '}
    </Text>
  );
  return hint ? <Tooltip title={hint}>{label}</Tooltip> : label;
};

/** `<Label>: <Paid> (<Expected>)`, the bracketed part only when unpaid rows make them differ. */
const Figure: React.FC<{ label: string; value: PaidAndAll; color?: string; expectedColor?: string; hint?: string }> = ({
  label,
  value,
  color,
  expectedColor,
  hint,
}) => (
  <span style={{ whiteSpace: 'nowrap' }}>
    <Label text={label} hint={hint} />
    <HumanAmount value={value.paid} strong style={{ color, fontSize: 13 }} />
    {differs(value) && (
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
  const tooltip = (
    <>
      <div>Remaining of the month's funds</div>
      <div>
        Paid: <strong>{paidPct}%</strong>
      </div>
      {paidPct !== expectedPct && (
        <div>
          Expected: <strong>{expectedPct}%</strong>
        </div>
      )}
    </>
  );
  return (
    <Tooltip title={tooltip}>
      <span
        role="img"
        aria-label={`Remaining ${paidPct}% paid, ${expectedPct}% expected`}
        style={{
          display: 'inline-flex',
          width: 80,
          height: 6,
          borderRadius: 100,
          backgroundColor: token.colorFillTertiary,
          overflow: 'hidden',
          alignSelf: 'center',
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
    </Tooltip>
  );
};

/**
 * Footer of the table: row count, the month's Starting carry-over, Income (with Allocated) and Expenses of the rows on
 * screen, then the month's Remaining and its bar (percentages on hover). Amounts are `<Paid> (<Expected>)`.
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
  const { income, allocated } = totals;
  const incomeHint =
    differs(income) || differs(allocated) ? (
      <>
        <div>Paid figures; with unpaid rows:</div>
        <div>
          Income <HumanAmount value={income.all} />, allocated <HumanAmount value={allocated.all} />
        </div>
      </>
    ) : undefined;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 20, rowGap: 4 }}>
      <Text strong style={{ fontSize: 13 }}>
        Total ({rowCount} {rowCount === 1 ? 'row' : 'rows'})
      </Text>
      <Figure label="Starting" value={starting} hint={MONTH_HINT} />
      <Tooltip title={incomeHint}>
        <span style={{ whiteSpace: 'nowrap' }}>
          <Label text="Income" />
          <HumanAmount value={income.paid} strong style={{ color: token.colorSuccess, fontSize: 13 }} />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {' ('}
            <HumanAmount value={allocated.paid} style={{ fontSize: 12 }} />
            {' allocated)'}
          </Text>
        </span>
      </Tooltip>
      <Figure label="Expenses" value={totals.expenses} color={token.colorError} />
      <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, whiteSpace: 'nowrap' }}>
        <Figure label="Remaining" value={remaining} color={paidColor} expectedColor={expectedColor} hint={MONTH_HINT} />
        <RemainingBar paidPct={paidPct} expectedPct={expectedPct} paidColor={paidColor} expectedColor={expectedColor} />
      </span>
    </div>
  );
};
