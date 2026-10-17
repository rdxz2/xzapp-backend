import type { Category, Transaction } from '../../../types';
import type { PaidAndAll } from './rows';

/**
 * Balance of one category in the month on screen. Paid figures count paid rows only; `all` figures include
 * unpaid (planned) rows.
 * - Spending category: funds = carry-over + this month's allocations; remaining = funds - expenses.
 * - Income category: the pool = carry-over + income; remaining (unallocated) = pool - this month's
 *   allocations across all spending categories.
 */
export interface CategorySummary {
  carryover: number;
  /** Spending: this month's allocation rows. Income: this month's allocations of the whole board. */
  allocated: number;
  /** Income rows (income category only, 0 elsewhere) */
  income: PaidAndAll;
  /** Expense rows as a positive number (spending categories only, 0 for income) */
  spent: PaidAndAll;
  /** Spending: funds. Income: the pool. */
  funds: number;
  /** Spending: remaining. Income: unallocated. */
  remaining: PaidAndAll;
  /** Remaining as a share of funds (0 when there are no funds), floored at 0 */
  remainingPct: PaidAndAll;
  /** Income only: allocated share of the pool, 0..100 */
  allocatedPct: number;
}

const sum = (transactions: Transaction[], predicate: (tx: Transaction) => boolean) =>
  transactions.filter(predicate).reduce((acc, tx) => acc + Number(tx.amount), 0);

const isPaid = (tx: Transaction) => tx.is_paid !== false;

/** `boardAllocated` is this month's allocations across all spending categories (`stats.allocated`). */
export const summarizeCategory = (category: Category, boardAllocated: number): CategorySummary => {
  const transactions = category.transactions || [];
  const carryover = Number(category.carryover) || 0;
  const toPct = (value: number, funds: number) => (funds > 0 ? Math.round((Math.max(0, value) / funds) * 100) : 0);

  if (category.is_income) {
    const income = { paid: sum(transactions, isPaid), all: sum(transactions, () => true) };
    const funds = carryover + income.all;
    const remaining = { paid: carryover + income.paid - boardAllocated, all: funds - boardAllocated };
    return {
      carryover,
      allocated: boardAllocated,
      income,
      spent: { paid: 0, all: 0 },
      funds,
      remaining,
      remainingPct: { paid: toPct(remaining.paid, funds), all: toPct(remaining.all, funds) },
      allocatedPct: funds > 0 ? Math.max(0, Math.min(100, Math.round((boardAllocated / funds) * 100))) : 0,
    };
  }

  const allocated = sum(transactions, (tx) => Number(tx.amount) > 0);
  const spent = {
    paid: -sum(transactions, (tx) => Number(tx.amount) < 0 && isPaid(tx)),
    all: -sum(transactions, (tx) => Number(tx.amount) < 0),
  };
  const funds = carryover + allocated;
  const remaining = { paid: funds - spent.paid, all: funds - spent.all };
  return {
    carryover,
    allocated,
    income: { paid: 0, all: 0 },
    spent,
    funds,
    remaining,
    remainingPct: { paid: toPct(remaining.paid, funds), all: toPct(remaining.all, funds) },
    allocatedPct: 0,
  };
};

/** Paid and expected differ by at least a cent */
export const differs = (value: PaidAndAll) => Math.abs(value.paid - value.all) >= 0.01;
