import React, { useState } from 'react';
import { Grid, Tooltip, theme } from 'antd';
import type { TooltipProps } from 'antd';
import { formatHumanAmount, formatCurrency } from '../utils/formatters';
import { getThresholdColor, type ThresholdColorOptions } from '../utils/statusColor';
import { useFeedback } from '../hooks/useFeedback';
import { useAmountMode } from '../hooks/useAmountMode';

export interface HumanAmountProps {
  /** The numeric amount to format and display */
  value: number | string;
  /** Custom text to display in compact mode instead of formatHumanAmount(value) */
  humanText?: string;
  /** Custom text for the full amount (full-mode display, tooltip, copy) instead of formatCurrency(value) */
  fullText?: string;
  /** Always render the full amount, ignoring the global amount mode (default: false) */
  alwaysFull?: boolean;
  /** Prefix displayed before the amount (inside the hoverable element) */
  prefix?: React.ReactNode;
  /** Suffix displayed after the amount (inside the hoverable element) */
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
 * HumanAmount displays an amount in the global display mode (`useAmountMode`):
 * compact, human-readable (e.g. 1.5 K, 2.4 Mio, 1.2 Bio) with a tooltip revealing the
 * full exact amount (e.g. 1,500,000.00), or the full amount directly.
 *
 * Features:
 * - Hover and keyboard focus tooltips (`trigger={['hover', 'focus']}`).
 * - Standard 1px dashed underline affordance signaling interactive details.
 * - One-click copy of the exact formatted amount with user feedback (no copy hint on mobile).
 * - Colored by sign unless `style.color` or `statusPct` is given: negative red (with its minus sign), positive green.
 * - Full Ant Design dark/light theme token compliance.
 */
export const HumanAmount: React.FC<HumanAmountProps> = ({
  value,
  humanText,
  fullText,
  alwaysFull = false,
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
  const { amountMode } = useAmountMode();
  const [copied, setCopied] = useState(false);
  const isMobile = Grid.useBreakpoint().md === false;

  const full = fullText ?? formatCurrency(value);
  const isFull = alwaysFull || amountMode === 'full';
  const display = isFull ? full : humanText ?? formatHumanAmount(value);
  // On mobile a tap copies straight away, so the "Click to copy" hint is not shown
  const showCopyHint = copyable && !onClick && !isMobile;

  // Sign color unless told otherwise: negative red, positive green, zero plain
  const num = Number(value);
  const signColor = num < 0 ? token.colorError : num > 0 ? token.colorSuccess : undefined;
  const computedColor =
    style?.color ?? (statusPct !== undefined ? getThresholdColor(statusPct, token, statusOptions) : signColor);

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

  // In full mode the amount is already visible, so the tooltip only carries the copy hint
  const tooltipTitle = isFull ? (
    showCopyHint ? <span style={{ fontSize: 12 }}>{copied ? 'Copied!' : 'Click to copy'}</span> : null
  ) : (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, userSelect: 'none' }}>
      <span style={{ fontWeight: token.fontWeightStrong }}>{full}</span>
      {showCopyHint && (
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
        aria-label={ariaLabel || (isFull ? full : `${display}, full amount: ${full}`)}
        onClick={handleCopy}
        onKeyDown={handleKeyDown}
        className={className}
        style={{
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
          color: computedColor,
        }}
      >
        {prefix}
        {display}
        {suffix}
      </span>
    </Tooltip>
  );
};

export default HumanAmount;
