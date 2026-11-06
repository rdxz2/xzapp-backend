import type { Category, Transaction } from '../../../types';
import type { PaidAndAll } from './rows';

/**
 * Balance of one category in the month on screen. Paid figures count paid rows only; `all` figures include
 * unpaid (planned) rows.
 * - Rollover category: funds = carry-over + this month's allocations; remaining = funds - expenses.
 * - Budgeted category: the same with no carry-over (it resets every month; the backend sends 0).
 * - Flow category: no funds and no carry-over; only what was spent (it comes straight from the pool, and its
 *   allocation rows have no effect).
 * - Income category: the pool = carry-over + income; remaining (unallocated) = pool - this month's
 *   allocations to rollover and budgeted categories - this month's flow spending.
 * Paid remaining counts paid allocations, income and expenses only, so it adds up from the paid figures shown.
 */
export interface CategorySummary {
  carryover: number;
  /** Rollover / budgeted: this month's allocation rows. Income: this month's allocations of the whole board. Flow: 0. */
  allocated: PaidAndAll;
  /** Income only: this month's flow spending of the whole board (positive) */
  flowSpent: PaidAndAll;
  /** Income rows (income category only, 0 elsewhere) */
  income: PaidAndAll;
  /** Expense rows as a positive number (spending categories only, 0 for income) */
  spent: PaidAndAll;
  /** Rollover / budgeted: funds. Income: the pool. Flow: 0. */
  funds: number;
  /** Rollover / budgeted: remaining. Income: unallocated. Flow: 0. */
  remaining: PaidAndAll;
  /** Remaining as a share of funds (0 when there are no funds), floored at 0 */
  remainingPct: PaidAndAll;
  /** Income only: share of the pool allocated or spent by flow categories (all rows), 0..100 */
  usedPct: number;
}

/** What left the pool this month across the board: allocations to rollover and budgeted categories (all rows) and flow spending */
export interface PoolOutflow {
  allocated: PaidAndAll;
  flowSpent: PaidAndAll;
}

const sum = (transactions: Transaction[], predicate: (tx: Transaction) => boolean) =>
  transactions.filter(predicate).reduce((acc, tx) => acc + Number(tx.amount), 0);

const isPaid = (tx: Transaction) => tx.is_paid !== false;

const ZERO: PaidAndAll = { paid: 0, all: 0 };

const spentOf = (transactions: Transaction[]): PaidAndAll => ({
  paid: -sum(transactions, (tx) => Number(tx.amount) < 0 && isPaid(tx)),
  all: -sum(transactions, (tx) => Number(tx.amount) < 0),
});

const allocatedOf = (transactions: Transaction[]): PaidAndAll => ({
  paid: sum(transactions, (tx) => Number(tx.amount) > 0 && isPaid(tx)),
  all: sum(transactions, (tx) => Number(tx.amount) > 0),
});

export const isFlow = (category: Category) => !category.is_income && category.budget_mode === 'flow';

/** Pool outflow of the month from the categories on screen (same figures as `stats.allocated` / `stats.flow_spent`) */
export const summarizePoolOutflow = (categories: Category[]): PoolOutflow => {
  const pool: PoolOutflow = { allocated: { paid: 0, all: 0 }, flowSpent: { paid: 0, all: 0 } };
  for (const category of categories) {
    if (category.is_income) continue;
    const transactions = category.transactions || [];
    if (isFlow(category)) {
      const spent = spentOf(transactions);
      pool.flowSpent.paid += spent.paid;
      pool.flowSpent.all += spent.all;
    } else {
      const allocated = allocatedOf(transactions);
      pool.allocated.paid += allocated.paid;
      pool.allocated.all += allocated.all;
    }
  }
  return pool;
};

export const summarizeCategory = (category: Category, pool: PoolOutflow): CategorySummary => {
  const transactions = category.transactions || [];
  const carryover = Number(category.carryover) || 0;
  const toPct = (value: number, funds: number) => (funds > 0 ? Math.round((Math.max(0, value) / funds) * 100) : 0);

  if (category.is_income) {
    const income = { paid: sum(transactions, isPaid), all: sum(transactions, () => true) };
    const funds = carryover + income.all;
    const remaining = {
      paid: carryover + income.paid - pool.allocated.paid - pool.flowSpent.paid,
      all: funds - pool.allocated.all - pool.flowSpent.all,
    };
    const used = pool.allocated.all + pool.flowSpent.all;
    return {
      carryover,
      allocated: pool.allocated,
      flowSpent: pool.flowSpent,
      income,
      spent: ZERO,
      funds,
      remaining,
      remainingPct: { paid: toPct(remaining.paid, funds), all: toPct(remaining.all, funds) },
      usedPct: funds > 0 ? Math.max(0, Math.min(100, Math.round((used / funds) * 100))) : 0,
    };
  }

  const spent = spentOf(transactions);
  if (isFlow(category)) {
    return {
      carryover: 0,
      allocated: ZERO,
      flowSpent: ZERO,
      income: ZERO,
      spent,
      funds: 0,
      remaining: ZERO,
      remainingPct: ZERO,
      usedPct: 0,
    };
  }

  const allocated = allocatedOf(transactions);
  const funds = carryover + allocated.all;
  const remaining = { paid: carryover + allocated.paid - spent.paid, all: funds - spent.all };
  return {
    carryover,
    allocated,
    flowSpent: ZERO,
    income: ZERO,
    spent,
    funds,
    remaining,
    remainingPct: { paid: toPct(remaining.paid, funds), all: toPct(remaining.all, funds) },
    usedPct: 0,
  };
};

/** Paid and expected differ by at least a cent */
export const differs = (value: PaidAndAll) => Math.abs(value.paid - value.all) >= 0.01;
