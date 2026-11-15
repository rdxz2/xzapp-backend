import dayjs from 'dayjs';
import type { Category, NameSuggestion } from '../../../types';
import type { CategoryOption, RowValues, TxType } from './rows';

// Amount word: optional sign, digits (with "," thousands separators or a "." decimal) and a scale suffix:
// k / rb / ribu (thousand), m / mio / jt / juta (million), b / bio / miliar (billion)
const AMOUNT_TOKEN = /^([+-])?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)(k|rb|ribu|m|mio|jt|juta|b|bio|miliar)?$/i;
const SCALES: Record<string, number> = {
  k: 1e3,
  rb: 1e3,
  ribu: 1e3,
  m: 1e6,
  mio: 1e6,
  jt: 1e6,
  juta: 1e6,
  b: 1e9,
  bio: 1e9,
  miliar: 1e9,
};
// Longest category name matched, in words
const MAX_CATEGORY_WORDS = 3;

/** Amount word ("25k", "-1.5jt", "+500,000") as a positive amount and its sign; null when it is not one */
export const parseAmountToken = (token: string): { amount: number; sign: '+' | '-' | null } | null => {
  const match = AMOUNT_TOKEN.exec(token);
  if (!match) return null;
  const [, sign, digits, suffix] = match;
  const amount = Number(digits.replace(/,/g, '')) * (suffix ? SCALES[suffix.toLowerCase()] : 1);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount: Math.round(amount * 100) / 100, sign: (sign as '+' | '-' | undefined) ?? null };
};

/** Leading "YYYY-MM-DD" word of a quick add line (a real calendar day) and the rest of the line */
export const splitDatePrefix = (text: string): { date: string | null; rest: string } => {
  const match = /^\s*(\d{4}-\d{2}-\d{2})(?:\s+|$)/.exec(text);
  if (!match || dayjs(match[1]).format('YYYY-MM-DD') !== match[1]) return { date: null, rest: text };
  return { date: match[1], rest: text.slice(match[0].length) };
};

/** The board's suggestion for a name (case-insensitive, trimmed) */
export const findSuggestion = (name: string, suggestions: NameSuggestion[]) => {
  const key = name.trim().toLowerCase();
  return key ? suggestions.find((s) => s.name.toLowerCase() === key) : undefined;
};

// Autocomplete entries listed at once
const MAX_MATCHES = 8;

/** Suggestions for a typed name: names starting with it first, then names containing it (in board order of use) */
export const matchSuggestions = (query: string, suggestions: NameSuggestion[]): NameSuggestion[] => {
  const key = query.trim().toLowerCase();
  if (!key) return [];
  const starts = suggestions.filter((s) => s.name.toLowerCase().startsWith(key));
  const contains = suggestions.filter((s) => !s.name.toLowerCase().startsWith(key) && s.name.toLowerCase().includes(key));
  // An exact match alone needs no dropdown
  const matches = [...starts, ...contains].slice(0, MAX_MATCHES);
  return matches.length === 1 && matches[0].name.toLowerCase() === key ? [] : matches;
};

/**
 * Fields a known name fills in when they are still empty (a new row): the category of its latest row, when that
 * category is selectable in this month, and its amount with its sign.
 */
export const suggestionFill = (
  name: string,
  values: Pick<RowValues, 'categoryId' | 'amount'>,
  suggestions: NameSuggestion[],
  categoryOptions: CategoryOption[],
): Partial<RowValues> => {
  const suggestion = findSuggestion(name, suggestions);
  if (!suggestion) return {};
  const fill: Partial<RowValues> = {};
  if (values.categoryId === null && categoryOptions.some((o) => o.value === suggestion.category)) {
    fill.categoryId = suggestion.category;
  }
  if (values.amount === null) {
    const amount = Number(suggestion.amount);
    fill.amount = Math.abs(amount);
    fill.type = amount < 0 ? 'expense' : 'income';
  }
  return fill;
};

export interface QuickAddParse {
  /** Complete row values ready to create, or null when something is missing */
  values: RowValues | null;
  name: string;
  category: Category | null;
  /** Signed amount as it will be saved (null when missing) */
  amount: number | null;
  missing: ('name' | 'amount' | 'category')[];
}

/**
 * Quick add: one line such as "coffee 25k food" or "2026-11-03 salary +8jt income". A leading "YYYY-MM-DD" word
 * is the date (else `date`). Of the remaining words, the last amount word is the amount,
 * the last words naming a selectable category (case-insensitive, up to three words, or a "#prefix") the category,
 * and the rest the name. A known name fills in a missing category and amount from its latest row; otherwise the
 * category falls back to `fallbackCategoryId` (the filtered one). Without a sign the amount is an expense in a
 * spending category and income in the income category; "+" makes it an allocation (or income), "-" an expense
 * (or a deduction). The row is paid.
 */
export const parseQuickAdd = (
  text: string,
  options: {
    categoryOptions: CategoryOption[];
    suggestions: NameSuggestion[];
    fallbackCategoryId: number | null;
    date: string;
  },
): QuickAddParse => {
  const { date, rest } = splitDatePrefix(text);
  const words = rest.trim().split(/\s+/).filter(Boolean);

  let amount: { amount: number; sign: '+' | '-' | null } | null = null;
  for (let i = words.length - 1; i >= 0; i -= 1) {
    amount = parseAmountToken(words[i]);
    if (amount) {
      words.splice(i, 1);
      break;
    }
  }

  let category: Category | null = null;
  const byName = new Map(options.categoryOptions.map((o) => [o.label.toLowerCase(), o.category]));
  outer: for (let n = Math.min(MAX_CATEGORY_WORDS, words.length); n >= 1; n -= 1) {
    for (let i = words.length - n; i >= 0; i -= 1) {
      const phrase = words.slice(i, i + n).join(' ').toLowerCase();
      const match =
        byName.get(phrase) ??
        (n === 1 && phrase.startsWith('#') && phrase.length > 1
          ? options.categoryOptions.find((o) => o.label.toLowerCase().startsWith(phrase.slice(1)))?.category
          : undefined);
      // Keep at least one word for the name
      if (match && words.length > n) {
        category = match;
        words.splice(i, n);
        break outer;
      }
    }
  }

  const name = words.join(' ');
  const fill = suggestionFill(
    name,
    { categoryId: category?.id ?? null, amount: amount?.amount ?? null },
    options.suggestions,
    options.categoryOptions,
  );
  if (!category) {
    const categoryId = fill.categoryId ?? options.fallbackCategoryId;
    category = options.categoryOptions.find((o) => o.value === categoryId)?.category ?? null;
  }
  const positive = amount?.amount ?? fill.amount ?? null;
  let type: TxType | null = null;
  if (amount?.sign) type = amount.sign === '+' ? 'income' : 'expense';
  else if (!amount && fill.type) type = fill.type;
  const effective: TxType = type ?? (category?.is_income ? 'income' : 'expense');

  const missing: QuickAddParse['missing'] = [];
  if (!name) missing.push('name');
  if (positive === null) missing.push('amount');
  if (!category) missing.push('category');

  return {
    values:
      missing.length === 0 && category && positive !== null
        ? {
            date: date ?? options.date,
            categoryId: category.id,
            name,
            type: effective,
            amount: positive,
            is_paid: true,
            is_recurring: false,
            note: '',
          }
        : null,
    name,
    category,
    amount: positive === null ? null : effective === 'expense' ? -positive : positive,
    missing,
  };
};
