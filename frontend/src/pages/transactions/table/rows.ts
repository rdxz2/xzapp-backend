import dayjs from 'dayjs';
import type { BoardMobData, Category, MobPeriod, Transaction } from '../../../types';

export type TxType = 'income' | 'expense';

/** Table columns, left to right (also the Tab / arrow key order) */
export type ColKey = 'date' | 'category' | 'name' | 'type' | 'amount' | 'is_paid' | 'note';
export const COLUMN_KEYS: ColKey[] = ['date', 'category', 'name', 'type', 'amount', 'is_paid', 'note'];

/**
 * Editable values of a row (an existing transaction or the draft). `amount` is positive; its sign is `type`.
 * `type` is only null in a draft whose type follows its category (income category: income, else expense).
 */
export interface RowValues {
  date: string;
  categoryId: number | null;
  name: string;
  type: TxType | null;
  amount: number | null;
  is_paid: boolean;
  note: string;
}

export interface TableRow {
  key: number;
  tx: Transaction;
  category: Category;
  values: RowValues;
}

/** Meaning of a row from its category and sign (filter values of the Type column) */
export type RowKind = 'income' | 'deduction' | 'allocation' | 'expense';

export const transactionType = (tx: Transaction): TxType => (Number(tx.amount) < 0 ? 'expense' : 'income');

export const effectiveType = (values: RowValues, category: Category | null | undefined): TxType =>
  values.type ?? (category?.is_income ? 'income' : 'expense');

export const typeLabel = (type: TxType, isIncomeCategory: boolean) => {
  if (type === 'expense') return isIncomeCategory ? 'Deduction' : 'Expense';
  return isIncomeCategory ? 'Income' : 'Allocation';
};

export const rowKind = (row: TableRow): RowKind => {
  const positive = Number(row.tx.amount) >= 0;
  if (row.category.is_income) return positive ? 'income' : 'deduction';
  return positive ? 'allocation' : 'expense';
};

export const signedAmount = (amount: number, type: TxType) => (type === 'expense' ? -amount : amount);

export const toRowValues = (tx: Transaction): RowValues => ({
  date: tx.date,
  categoryId: tx.category,
  name: tx.name,
  type: transactionType(tx),
  amount: Math.abs(Number(tx.amount)),
  is_paid: tx.is_paid !== false,
  note: tx.note || '',
});

export const flattenRows = (data: BoardMobData): TableRow[] =>
  data.categories.flatMap((category) =>
    category.transactions.map((tx) => ({ key: tx.id, tx, category, values: toRowValues(tx) })),
  );

/** Categories a row can be created in or moved to: not archived in this MOB */
export const isSelectableCategory = (category: Category, mob: string) =>
  !category.archived_from || mob < category.archived_from;

/** Today when it falls in the MOB, else the MOB's first day */
export const defaultDraftDate = (period: MobPeriod) => {
  const today = dayjs().format('YYYY-MM-DD');
  return today >= period.start_date && today <= period.end_date ? today : period.start_date;
};

export const isDraftComplete = (values: RowValues) =>
  values.categoryId !== null && !!values.name.trim() && values.amount !== null && values.amount > 0;

// Ledger order: date, then creation time
export const compareLedger = (a: TableRow, b: TableRow) =>
  a.tx.date.localeCompare(b.tx.date) || a.tx.created_at.localeCompare(b.tx.created_at);

export type SortField = 'date' | 'category' | 'name' | 'type' | 'amount' | 'is_paid' | 'note';
export type SortState = { field: SortField; order: 'ascend' | 'descend' } | null;

export interface FilterState {
  category: number[];
  type: RowKind[];
  is_paid: ('paid' | 'unpaid')[];
}

export const EMPTY_FILTERS: FilterState = { category: [], type: [], is_paid: [] };

const KIND_ORDER: RowKind[] = ['income', 'deduction', 'allocation', 'expense'];

/** Filtered and sorted row ids; without a sort the rows are in ledger order. Ties fall back to ledger order. */
export const orderRows = (rows: TableRow[], sort: SortState, filters: FilterState, categories: Category[]) => {
  const categoryIndex = new Map(categories.map((c, i) => [c.id, i]));
  const compareField = (a: TableRow, b: TableRow): number => {
    switch (sort?.field) {
      case 'date':
        return a.tx.date.localeCompare(b.tx.date);
      case 'category':
        return (categoryIndex.get(a.category.id) ?? 0) - (categoryIndex.get(b.category.id) ?? 0);
      case 'name':
        return a.tx.name.localeCompare(b.tx.name, undefined, { sensitivity: 'base' });
      case 'type':
        return KIND_ORDER.indexOf(rowKind(a)) - KIND_ORDER.indexOf(rowKind(b));
      case 'amount':
        return Number(a.tx.amount) - Number(b.tx.amount);
      case 'is_paid':
        return Number(b.values.is_paid) - Number(a.values.is_paid);
      case 'note':
        return a.values.note.localeCompare(b.values.note, undefined, { sensitivity: 'base' });
      default:
        return 0;
    }
  };
  const direction = sort?.order === 'descend' ? -1 : 1;
  return rows
    .filter(
      (row) =>
        (filters.category.length === 0 || filters.category.includes(row.category.id)) &&
        (filters.type.length === 0 || filters.type.includes(rowKind(row))) &&
        (filters.is_paid.length === 0 || filters.is_paid.includes(row.values.is_paid ? 'paid' : 'unpaid')),
    )
    .sort((a, b) => direction * compareField(a, b) || compareLedger(a, b))
    .map((row) => row.key);
};

export interface PaidAndAll {
  paid: number;
  all: number;
}

export interface Totals {
  income: PaidAndAll;
  allocated: PaidAndAll;
  expenses: PaidAndAll;
  /** Real money of the rows: income minus expenses (allocations move money between categories) */
  net: PaidAndAll;
}

export const computeTotals = (rows: TableRow[]): Totals => {
  const totals: Totals = {
    income: { paid: 0, all: 0 },
    allocated: { paid: 0, all: 0 },
    expenses: { paid: 0, all: 0 },
    net: { paid: 0, all: 0 },
  };
  const add = (bucket: PaidAndAll, amount: number, paid: boolean) => {
    bucket.all += amount;
    if (paid) bucket.paid += amount;
  };
  for (const row of rows) {
    const amount = Number(row.tx.amount);
    const paid = row.values.is_paid;
    if (row.category.is_income) add(totals.income, amount, paid);
    else if (amount >= 0) add(totals.allocated, amount, paid);
    else add(totals.expenses, -amount, paid);
  }
  totals.net = {
    paid: totals.income.paid - totals.expenses.paid,
    all: totals.income.all - totals.expenses.all,
  };
  return totals;
};
