import type { Category } from '../types';

export interface ActiveFormState {
  categoryId: number;
  date: string;
  type: 'income' | 'expense';
  name: string;
  amount: number | null;
  note: string;
}

export interface EditingTxState {
  id: number;
  categoryId: number;
  date: string;
  type: 'income' | 'expense';
  name: string;
  amount: number | null;
  note: string;
}

export interface KanbanBoardProps {
  categories: Category[];
  dates: string[];
  onAddTransaction: (
    catId: number,
    date: string,
    name: string,
    amount: number,
    note: string,
    type?: 'income' | 'expense'
  ) => Promise<void>;
  onEditTransaction: (
    txId: number,
    data: {
      name: string;
      amount: number;
      note?: string;
      type?: 'income' | 'expense';
    }
  ) => Promise<void>;
  onMoveTransaction: (txId: number, targetDate: string) => Promise<void>;
  onDeleteTransaction: (txId: number) => Promise<void>;
  onDeleteCategory: (catId: number) => Promise<void>;
  onUpdateCategory?: (
    catId: number,
    data: { name: string; category_type?: 'income' | 'expense' }
  ) => Promise<void>;
  onReorderCategories?: (categoryIds: number[]) => Promise<void>;
  onAddCategoryClick: () => void;
  // Retained form buffer passed across date changes
  formBuffer: { name: string; amount: number | null; note: string };
  setFormBuffer: React.Dispatch<React.SetStateAction<{ name: string; amount: number | null; note: string }>>;
}

export interface DraggedTxData {
  id: number;
  sourceDate: string;
  categoryId: number;
}
