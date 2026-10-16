// Inline "Add transaction" form state
export interface ActiveFormState {
  categoryId: number;
  date: string;
  type: 'income' | 'expense';
  name: string;
  amount: number | null;
  is_paid: boolean;
  note: string;
}

// Inline edit state for an existing transaction
export interface EditingTxState extends ActiveFormState {
  id: number;
}

// Draft retained between closing and reopening the add form
export interface FormBuffer {
  name: string;
  amount: number | null;
  note: string;
}
