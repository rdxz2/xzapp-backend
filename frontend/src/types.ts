export interface Transaction {
  id: number;
  category: number;
  date: string;
  name: string;
  amount: string; // decimal string e.g. "2000000.00" or "-42500.00"
  note: string;
  type?: 'income' | 'expense';
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: number;
  name: string;
  category_type: 'income' | 'expense';
  order: number;
  total: string;
  transactions: Transaction[];
}

export interface Board {
  id: number;
  name: string;
  reset_day: number;
  initial_starting_balance: string;
  categories?: Category[];
  created_at: string;
  updated_at: string;
}

export interface BoardStats {
  starting_balance: string;
  total_income: string;
  total_expenses: string;
  net_change: string;
  ending_balance: string;
  remaining_percentage: number;
}

export interface MobPeriod {
  start_date: string;
  end_date: string;
  dates: string[];
}

export interface BoardMobData {
  board: Board;
  mob: string;
  period: MobPeriod;
  categories: Category[];
  stats: BoardStats;
}
