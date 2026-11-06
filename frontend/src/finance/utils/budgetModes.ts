import type { BudgetMode } from '../types';

// Names and explanations of the budget modes (category modals, Category Overview badge)
export const BUDGET_MODE_LABEL: Record<BudgetMode, string> = { rollover: 'Rollover', budgeted: 'Budgeted', flow: 'Flow' };

export const BUDGET_MODE_HELP: Record<BudgetMode, string> = {
  rollover: 'Give it money with Allocate rows; what is left (or overspent) carries over to next month.',
  budgeted: 'Give it money with Allocate rows each month; it starts fresh every month and what is left goes back to the pool.',
  flow: 'No budget: expenses come straight out of the unallocated pool, nothing carries over and it takes no Allocate rows.',
};
