export interface Transaction {
  id: number;
  category: number;
  date: string;
  name: string;
  amount: string; // decimal string e.g. "2000000.00" or "-42500.00"
  is_paid?: boolean;
  note: string;
  type?: 'income' | 'expense';
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: number;
  mob?: number;
  name: string;
  order: number;
  monthly_budget?: string;
  starting_balance?: string;
  total: string;
  transactions: Transaction[];
}

export interface TemplateCategory {
  id: number;
  template: number;
  name: string;
  order: number;
  monthly_budget?: string;
  created_at?: string;
}

export interface Template {
  id: number;
  board: number;
  name: string;
  is_default: boolean;
  categories: TemplateCategory[];
  created_at?: string;
  updated_at?: string;
}

export interface Board {
  id: number;
  name: string;
  income?: string;
  monthly_budget?: string;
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

export interface BoardStats {
  starting_balance: string;
  defined_income?: string;
  total_income: string;
  total_expenses: string;
  net_change: string;
  ending_balance: string;
  remaining_percentage: number;
  expected_income?: string;
  expected_expenses?: string;
  expected_net_change?: string;
  expected_ending_balance?: string;
  expected_percentage?: number;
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
  income: string;
  is_new_mob?: boolean;
  period: MobPeriod;
  categories: Category[];
  stats: BoardStats;
}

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
