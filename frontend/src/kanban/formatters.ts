export const formatCurrency = (val: string | number) => {
  const num = Number(val);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(num);
};

export const formatTransactionAmount = (val: string | number) => {
  const num = Number(val);
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(Math.abs(num));
  if (num > 0) return `+${formatted}`;
  if (num < 0) return `-${formatted}`;
  return formatted;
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

export const handleAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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
  e.preventDefault();
};
