export interface Transaction {
  id: number;
  category: number;
  mob: number;
  date: string;
  name: string;
  amount: string; // decimal string e.g. "2000000.00" or "-42500.00"
  is_paid?: boolean;
  is_recurring?: boolean; // copied into the next MOB as an unpaid row
  note: string;
  type?: 'income' | 'expense';
  // income: row of the income category; allocation: positive row of a spending category (no effect in a flow
  // category); expense: negative row
  kind?: 'income' | 'allocation' | 'expense';
  created_at: string;
  updated_at: string;
}

// rollover: funded by allocations, its balance carries over; budgeted: funded by allocations, resets every month
// (leftover or overspend goes back to the pool); flow: no budget, expenses come straight from the pool
export type BudgetMode = 'rollover' | 'budgeted' | 'flow';

// Board-level category (shared by every MOB) with its rows and carry-over for one MOB
export interface Category {
  id: number;
  board: number;
  name: string;
  order: number;
  color: string; // '#rrggbb'
  is_income: boolean;
  budget_mode: BudgetMode; // ignored for the income category
  archived_from: string | null;
  carryover: string; // cumulative balance of earlier MOBs (paid and unpaid); can be negative; always 0 for budgeted and flow
  transactions: Transaction[];
}

export interface Board {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  expense_shade_min: string;
  expense_shade_max: string;
  income_shade_min: string;
  income_shade_max: string;
  updated_at: string;
}

// Paid figures are actual; expected_* figures include unpaid (planned) rows
export interface BoardStats {
  starting_balance: string;
  total_income: string;
  total_expenses: string;
  net_change: string;
  ending_balance: string;
  remaining_percentage: number;
  expected_starting_balance: string;
  expected_income: string;
  expected_expenses: string;
  expected_net_change: string;
  expected_ending_balance: string;
  expected_percentage: number;
  allocated: string; // this MOB's allocations to rollover and budgeted categories (paid and unpaid)
  flow_spent: string; // this MOB's expenses of flow categories as a positive number (paid and unpaid)
  unallocated: string; // income pool balance after this MOB's allocations and flow spending; negative = over-spent
}

export interface MobPeriod {
  start_date: string;
  end_date: string;
  dates: string[];
}

export interface BoardMobData {
  exists?: boolean;
  board: Board;
  mob: string;
  mob_id: number;
  is_new_mob?: boolean;
  reviewed_at?: string | null; // when the month was marked reviewed (month-end review); null while not reviewed
  period: MobPeriod;
  categories: Category[];
  stats: BoardStats;
}

// A name used on the board with its latest row's category and signed amount (autocomplete and quick add)
export interface NameSuggestion {
  name: string;
  category: number;
  amount: string;
  count: number;
  last_date: string;
}

// Planned (unpaid) row listed by the needs-attention inbox
export interface AttentionRow {
  id: number;
  board_id: number;
  board_name: string;
  mob: string;
  category_id: number;
  category_name: string;
  category_color: string;
  category_is_income: boolean;
  name: string;
  amount: string;
  date: string;
  is_recurring: boolean;
}

export interface AttentionRows {
  total: number; // every matching row; `items` holds the first 50
  items: AttentionRow[];
}

export interface AttentionData {
  today: string;
  count: number; // actionable items: overdue rows, over-budget categories, negative pools, months to review
  overdue: AttentionRows;
  due_soon: AttentionRows;
  over_budget: {
    board_id: number;
    board_name: string;
    mob: string;
    category_id: number;
    category_name: string;
    category_color: string;
    budget_mode: BudgetMode;
    remaining: string;
  }[];
  negative_pool: { board_id: number; board_name: string; mob: string; unallocated: string }[];
  unreviewed: { board_id: number; board_name: string; mob: string; mob_id: number; unpaid_count: number }[];
}

export type ResolveUnpaidAction = 'pay' | 'delete' | 'move';

export interface InsightsSummary {
  total_income: number;
  total_expenses: number;
  net_savings: number;
  savings_rate: number;
  total_budget: number;
  budget_utilization_pct: number;
}

export interface InsightsMobTrend {
  mob: string;
  income: number;
  expenses: number;
  net: number;
  by_bucket: Record<
    number,
    {
      board_id: number;
      board_name: string;
      income: number;
      expenses: number;
      net: number;
      budget: number;
    }
  >;
}

export interface MobBucketSeriesItem {
  mob: string;
  board_id: number;
  board_name: string;
  income: number;
  expenses: number;
  net: number;
  budget: number;
}

export interface InsightsWeeklyTrend {
  week_start: string;
  week_label: string;
  expenses: number;
  income: number;
  by_bucket: Record<string, number>;
}

export interface InsightsDailyCumulative {
  day_of_cycle: number;
  daily_expenses: number;
  cumulative_expenses: number;
  is_current_day?: boolean;
}

export interface InsightsBucketBreakdown {
  board_id: number;
  board_name: string;
  income: number;
  expenses: number;
  budget: number;
  budget_utilization_pct: number | null;
}

export interface InsightsCategoryBreakdown {
  category_id: number;
  category_name: string;
  board_id: number;
  board_name: string;
  income: number;
  expenses: number;
  budget: number;
  tx_count: number;
  budget_utilization_pct: number | null;
}

export interface InsightsTopExpense {
  id: number;
  name: string;
  amount: number;
  date: string;
  category_name: string;
  board_name: string;
  note: string;
}

export interface InsightsData {
  boards: Board[];
  mob_list: string[];
  target_mob: string;
  is_ongoing_mob?: boolean;
  current_day_of_cycle?: number | null;
  summary: InsightsSummary;
  mob_trends: InsightsMobTrend[];
  mob_bucket_series: MobBucketSeriesItem[];
  weekly_trends: InsightsWeeklyTrend[];
  daily_cumulative: InsightsDailyCumulative[];
  bucket_breakdown: InsightsBucketBreakdown[];
  category_breakdown: InsightsCategoryBreakdown[];
  top_expenses: InsightsTopExpense[];
}
