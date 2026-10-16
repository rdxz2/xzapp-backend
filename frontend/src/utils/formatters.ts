export const formatCurrency = (val: string | number) => {
  const num = Number(val);
  if (isNaN(num)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(num);
};

// Whole-number variant used by dashboard charts and summary cards
export const formatWholeAmount = (val: string | number) => {
  const num = Number(val);
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(isNaN(num) ? 0 : num);
};

export const formatHumanAmount =(val: string | number): string => {
  const num = Number(val);
  if (isNaN(num)) return '0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);

  if (abs >= 1_000_000_000) {
    const formatted = (abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 1 : 2).replace(/\.?0+$/, '');
    return `${sign}${formatted} Bio`;
  }
  if (abs >= 1_000_000) {
    const formatted = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2).replace(/\.?0+$/, '');
    return `${sign}${formatted} Mio`;
  }
  if (abs >= 1_000) {
    const formatted = (abs / 1_000).toFixed(abs >= 10_000 ? 1 : 2).replace(/\.?0+$/, '');
    return `${sign}${formatted} K`;
  }
  return `${sign}${new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(abs)}`;
};

export const formatTransactionAmount = (val: string | number) => {
  const num = Number(val);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(Math.abs(num));
};

export const amountFormatter = (value?: number | string) => {
  if (value === undefined || value === null || value === '') return '';
  const parts = `${value}`.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
};

export const amountParser = (displayValue?: string) => {
  if (!displayValue) return '' as unknown as number;
  const cleaned = displayValue.replace(/,/g, '').replace(/[^\d.]/g, '');
  return cleaned as unknown as number;
};

/** Like `amountParser`, but keeps a leading minus sign */
export const signedAmountParser = (displayValue?: string) => {
  if (!displayValue) return '' as unknown as number;
  const cleaned = displayValue.replace(/[^\d.]/g, '');
  return (displayValue.trim().startsWith('-') ? `-${cleaned}` : cleaned) as unknown as number;
};

/** Lets through digits, one dot and editing keys; with `allowNegative`, also a minus sign at the start */
export const handleAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, allowNegative = false) => {
  if (
    ['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) ||
    e.ctrlKey ||
    e.metaKey
  ) {
    return;
  }
  const currentVal = (e.currentTarget as HTMLInputElement).value || '';
  if (/^[0-9]$/.test(e.key)) {
    return;
  }
  if (e.key === '.' && !currentVal.includes('.')) {
    return;
  }
  if (allowNegative && e.key === '-') {
    const { selectionStart, selectionEnd } = e.currentTarget;
    if (selectionStart === 0 && (!currentVal.startsWith('-') || (selectionEnd ?? 0) > 0)) return;
  }
  e.preventDefault();
};
