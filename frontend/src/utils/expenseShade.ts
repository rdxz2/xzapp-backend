import type { GlobalToken } from 'antd/es/theme/interface';
import type { AppSettings } from '../hooks/useSettings';

/** Grey below `min`, then a ramp from `light` (at min) to `deep` (at/above max) */
const rampColor = (abs: number, min: number, max: number, light: string, deep: string, token: GlobalToken): string => {
  if (abs < min) return token.colorTextTertiary;

  const ratio = max > min ? Math.min(1, (abs - min) / (max - min)) : 1;
  const pct = Math.round(ratio * 100);
  return `color-mix(in srgb, ${deep} ${pct}%, ${light})`;
};

/**
 * Color for an expense amount: grey below `expenseShadeMin`, then a red ramp
 * from the light red palette step (at min) to the deep one (at/above max).
 * Uses palette tokens, so the ramp follows light/dark mode.
 */
export const getExpenseShadeColor = (
  amount: number,
  settings: AppSettings,
  token: GlobalToken
): string => rampColor(Math.abs(amount), settings.expenseShadeMin, settings.expenseShadeMax, token.red4, token.red8, token);

/**
 * Color for an income amount: grey below `incomeShadeMin`, then a green ramp
 * from the light green palette step (at min) to the deep one (at/above max).
 */
export const getIncomeShadeColor = (
  amount: number,
  settings: AppSettings,
  token: GlobalToken
): string => rampColor(Math.abs(amount), settings.incomeShadeMin, settings.incomeShadeMax, token.green4, token.green8, token);
