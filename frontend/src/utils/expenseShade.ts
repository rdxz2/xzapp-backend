import type { GlobalToken } from 'antd/es/theme/interface';
import type { AppSettings } from '../hooks/useSettings';

/**
 * Color for an expense amount: grey below `expenseShadeMin`, then a red ramp
 * from the light red palette step (at min) to the deep one (at/above max).
 * Uses palette tokens, so the ramp follows light/dark mode.
 */
export const getExpenseShadeColor = (
  amount: number,
  settings: AppSettings,
  token: GlobalToken
): string => {
  const abs = Math.abs(amount);
  const { expenseShadeMin: min, expenseShadeMax: max } = settings;
  if (abs < min) return token.colorTextTertiary;

  const ratio = max > min ? Math.min(1, (abs - min) / (max - min)) : 1;
  const pct = Math.round(ratio * 100);
  return `color-mix(in srgb, ${token.red8} ${pct}%, ${token.red4})`;
};
