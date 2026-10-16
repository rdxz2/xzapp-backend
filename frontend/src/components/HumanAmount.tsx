import React, { useState } from 'react';
import { Tooltip, theme } from 'antd';
import type { TooltipProps } from 'antd';
import { formatHumanAmount, formatCurrency } from '../pages/kanban/formatters';
import { getThresholdColor, type ThresholdColorOptions } from '../utils/statusColor';
import { useFeedback } from '../hooks/useFeedback';

export interface HumanAmountProps {
  /** The numeric amount to format and display */
  value: number | string;
  /** Custom text to display as the compact amount instead of formatHumanAmount(value) */
  humanText?: string;
  /** Custom text to display in the full amount tooltip instead of formatCurrency(value) */
  fullText?: string;
  /** Prefix displayed before the human amount (inside the hoverable element) */
  prefix?: React.ReactNode;
  /** Suffix displayed after the human amount (inside the hoverable element) */
  suffix?: React.ReactNode;
  /** Tooltip placement, defaults to 'top' */
  placement?: TooltipProps['placement'];
  /** Whether clicking the amount copies the full amount to the clipboard (default: true) */
  copyable?: boolean;
  /** Custom click handler (overrides clipboard copy if provided) */
  onClick?: (e: React.MouseEvent<HTMLSpanElement>) => void;
  /** Optional custom CSS styling for the wrapper element */
  style?: React.CSSProperties;
  /** Optional CSS class name */
  className?: string;
  /** Whether to show a subtle dashed underline as a visual cue (default: true) */
  underline?: boolean;
  /** Thickness of the dashed underline (default: '1px') */
  underlineThickness?: string | number;
  /** Custom color for the dashed underline */
  underlineColor?: string;
  /** Percentage used to determine red/yellow/green threshold color */
  statusPct?: number;
  /** Options for red/yellow/green threshold calculation and shading */
  statusOptions?: ThresholdColorOptions;
  /** Strong font weight (shortcut for fontWeight: 600) */
  strong?: boolean;
  /** TabIndex for keyboard accessibility (default: 0) */
  tabIndex?: number;
  /** Aria label for screen readers */
  ariaLabel?: string;
}

/**
 * HumanAmount displays a compact, human-readable number (e.g. 1.5 K, 2.4 Mio, 1.2 Bio)
 * with a popup tooltip revealing the full exact amount (e.g. 1,500,000.00).
 *
 * Features:
 * - Hover and keyboard focus tooltips (`trigger={['hover', 'focus']}`).
 * - Standard 1px dashed underline affordance signaling interactive details.
 * - One-click copy of the exact formatted amount with user feedback.
 * - Full Ant Design dark/light theme token compliance.
 */
export const HumanAmount: React.FC<HumanAmountProps> = ({
  value,
  humanText,
  fullText,
  prefix,
  suffix,
  placement = 'top',
  copyable = true,
  onClick,
  style,
  className,
  underline = true,
  underlineThickness = '1px',
  underlineColor,
  statusPct,
  statusOptions,
  strong = false,
  tabIndex = 0,
  ariaLabel,
}) => {
  const { token } = theme.useToken();
  const feedback = useFeedback();
  const [copied, setCopied] = useState(false);

  const human = humanText ?? formatHumanAmount(value);
  const full = fullText ?? formatCurrency(value);

  const computedColor =
    style?.color ?? (statusPct !== undefined ? getThresholdColor(statusPct, token, statusOptions) : undefined);

  const handleCopy = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (onClick) {
      onClick(e);
      return;
    }
    if (!copyable) return;
    e.stopPropagation();

    const textToCopy = full;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(textToCopy).then(() => {
        setCopied(true);
        feedback.success({
          content: `Copied ${textToCopy} to clipboard`,
          key: 'human-amount-copy',
          duration: 1.5,
        });
        setTimeout(() => setCopied(false), 2000);
      }).catch(() => {
        // Fallback silently if clipboard permissions are blocked
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleCopy(e as unknown as React.MouseEvent<HTMLSpanElement>);
    }
  };

  const tooltipTitle = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, userSelect: 'none' }}>
      <span style={{ fontWeight: 600 }}>{full}</span>
      {copyable && !onClick && (
        <span style={{ opacity: 0.75, fontSize: 11 }}>
          {copied ? '(Copied!)' : '(Click to copy)'}
        </span>
      )}
    </span>
  );

  return (
    <Tooltip title={tooltipTitle} placement={placement} trigger={['hover', 'focus']}>
      <span
        tabIndex={tabIndex}
        role={copyable || onClick ? 'button' : undefined}
        aria-label={ariaLabel || `${human}, full amount: ${full}`}
        onClick={handleCopy}
        onKeyDown={handleKeyDown}
        className={className}
        style={{
          color: computedColor,
          cursor: copyable || onClick ? 'pointer' : 'help',
          fontWeight: strong ? 600 : undefined,
          textDecorationLine: underline ? 'underline' : undefined,
          textDecorationStyle: underline ? 'dashed' : undefined,
          textDecorationThickness: underline
            ? (typeof underlineThickness === 'number' ? `${underlineThickness}px` : underlineThickness)
            : undefined,
          textUnderlineOffset: underline ? '3px' : undefined,
          textDecorationColor: underline
            ? (underlineColor || token.colorTextTertiary)
            : undefined,
          outline: 'none',
          display: 'inline-block',
          ...style,
        }}
      >
        {prefix}
        {human}
        {suffix}
      </span>
    </Tooltip>
  );
};

/** Alias for HumanAmount */
export const CompactAmount = HumanAmount;

export default HumanAmount;
