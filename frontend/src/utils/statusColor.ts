import { theme } from 'antd';
import type { GlobalToken } from 'antd/es/theme/interface';

export type StatusLevel = 'error' | 'warning' | 'success';

export type PresetName = 'banner' | 'category' | 'default';

export const THRESHOLD_PRESETS: Record<PresetName, { critical: number; warning: number }> = {
  banner: { critical: 30, warning: 60 },
  category: { critical: 20, warning: 50 },
  default: { critical: 25, warning: 50 },
};

export type ShadeOption =
  | 'solid'
  | 'faded'
  | 'subtle'
  | 'bg'
  | 'border'
  | number;

export interface ThresholdColorOptions {
  /** Preset threshold configuration ('banner' [30/60], 'category' [20/50], or 'default' [25/50]) */
  preset?: PresetName;
  /** Custom critical (red) threshold. Values <= critical return error color */
  critical?: number;
  /** Custom warning (yellow) threshold. Values <= warning return warning color */
  warning?: number;
  /** Shading mode: 'solid', 'faded' (~45%), 'subtle' (~20%), 'bg' (theme bg tint), 'border', or a number 0..1 for opacity */
  shade?: ShadeOption;
  /** Optional opacity override (0 to 1) */
  opacity?: number;
  /** Invert logic (higher percentage is worse, e.g. for expense/debt metrics) */
  inverted?: boolean;
}

/**
 * Evaluates whether a percentage falls into 'error', 'warning', or 'success'.
 */
export const getStatusLevel = (pct: number, options?: ThresholdColorOptions): StatusLevel => {
  const presetConfig = options?.preset ? THRESHOLD_PRESETS[options.preset] : THRESHOLD_PRESETS.default;
  const critical = options?.critical ?? presetConfig.critical;
  const warning = options?.warning ?? presetConfig.warning;

  if (options?.inverted) {
    if (pct >= critical) return 'error';
    if (pct >= warning) return 'warning';
    return 'success';
  }

  if (pct <= critical) return 'error';
  if (pct <= warning) return 'warning';
  return 'success';
};

/**
 * Returns the theme token color for a given percentage and shading options.
 * Fully compatible with Ant Design light and dark themes.
 */
export const getThresholdColor = (
  pct: number,
  token: GlobalToken,
  options?: ThresholdColorOptions
): string => {
  const status = getStatusLevel(pct, options);
  const shade = options?.shade ?? (options?.opacity !== undefined ? options.opacity : 'solid');

  // Surface tints directly from Ant Design theme tokens
  if (shade === 'bg') {
    if (status === 'error') return token.colorErrorBg;
    if (status === 'warning') return token.colorWarningBg;
    return token.colorSuccessBg;
  }
  if (shade === 'border') {
    if (status === 'error') return token.colorErrorBorder;
    if (status === 'warning') return token.colorWarningBorder;
    return token.colorSuccessBorder;
  }

  const baseColor =
    status === 'error'
      ? token.colorError
      : status === 'warning'
      ? token.colorWarning
      : token.colorSuccess;

  // Numeric opacity or preset shading
  if (typeof shade === 'number') {
    const alphaPct = Math.max(0, Math.min(100, Math.round(shade * 100)));
    return `color-mix(in srgb, ${baseColor} ${alphaPct}%, transparent)`;
  }
  if (shade === 'faded') {
    return `color-mix(in srgb, ${baseColor} 45%, transparent)`;
  }
  if (shade === 'subtle') {
    return `color-mix(in srgb, ${baseColor} 20%, transparent)`;
  }

  return baseColor;
};

/**
 * Returns a React CSSProperties object containing color and optional opacity.
 */
export const getThresholdStyle = (
  pct: number,
  token: GlobalToken,
  options?: ThresholdColorOptions
): React.CSSProperties => {
  const color = getThresholdColor(pct, token, options);
  if (options?.opacity !== undefined && options?.shade === undefined) {
    return { color, opacity: options.opacity };
  }
  return { color };
};

/**
 * React hook that accesses current theme tokens and provides pre-bound helper functions.
 */
export const useStatusColor = () => {
  const { token } = theme.useToken();

  return {
    token,
    getStatus: (pct: number, options?: ThresholdColorOptions) => getStatusLevel(pct, options),
    getColor: (pct: number, options?: ThresholdColorOptions) => getThresholdColor(pct, token, options),
    getStyle: (pct: number, options?: ThresholdColorOptions) => getThresholdStyle(pct, token, options),
  };
};
