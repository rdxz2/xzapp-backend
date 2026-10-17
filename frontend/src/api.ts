import axios from 'axios';
import type {
  AttentionData,
  Board,
  BoardMobData,
  BudgetMode,
  Category,
  NameSuggestion,
  ResolveUnpaidAction,
  Transaction,
  UserSettings,
} from './types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
});

export const getBoards = async (): Promise<Board[]> => {
  const res = await api.get('/boards/');
  return res.data;
};

export const createBoard = async (data: { name: string }): Promise<Board> => {
  const res = await api.post('/boards/', data);
  return res.data;
};

export const updateBoard = async (
  id: number,
  data: Partial<{ name: string }>
): Promise<Board> => {
  const res = await api.patch(`/boards/${id}/`, data);
  return res.data;
};

export const deleteBoard = async (id: number): Promise<void> => {
  await api.delete(`/boards/${id}/`);
};

export const getBoardMobData = async (
  boardId: number,
  mob: string,
  autoCreate?: boolean
): Promise<BoardMobData> => {
  const res = await api.get(`/boards/${boardId}/mob_data/`, {
    params: { mob, auto_create: autoCreate ? 'true' : undefined },
  });
  return res.data;
};

export const createCategory = async (data: {
  board: number;
  name: string;
  color: string;
  budget_mode: BudgetMode;
}): Promise<Category> => {
  const res = await api.post('/categories/', data);
  return res.data;
};

export const updateCategory = async (
  id: number,
  data: Partial<{ name: string; order: number; color: string; budget_mode: BudgetMode }>
): Promise<Category> => {
  const res = await api.patch(`/categories/${id}/`, data);
  return res.data;
};

// Removes the category from `mob` onward (its rows from that MOB on are deleted); earlier months keep it
export const deleteCategory = async (id: number, mob: string): Promise<void> => {
  await api.delete(`/categories/${id}/`, { params: { mob } });
};

export const getInsights = async (params: {
  board_ids?: string;
  start_mob?: string;
  end_mob?: string;
  mob?: string;
}): Promise<import('./types').InsightsData> => {
  const res = await api.get('/boards/insights/', { params });
  return res.data;
};

export const reorderCategories = async (categoryIds: number[]): Promise<void> => {
  await api.post('/categories/reorder/', { category_ids: categoryIds });
};

export const importBoardCsv = async (
  boardId: number,
  file: File
): Promise<{ success: boolean; count: number; message: string }> => {
  const formData = new FormData();
  formData.append('file', file);
  const res = await api.post(`/boards/${boardId}/import_csv/`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return res.data;
};

export const exportBoardCsv = async (boardId: number): Promise<Blob> => {
  const res = await api.get(`/boards/${boardId}/export_csv/`, {
    responseType: 'blob',
  });
  return res.data;
};

export const importCategoryCsv = async (
  categoryId: number,
  file: File
): Promise<{ success: boolean; count: number; message: string }> => {
  const formData = new FormData();
  formData.append('file', file);
  const res = await api.post(`/categories/${categoryId}/import_csv/`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return res.data;
};

export const createTransaction = async (data: {
  category: number;
  mob: number;
  date: string;
  name: string;
  amount: number | string;
  is_paid?: boolean;
  is_recurring?: boolean;
  note?: string;
  type?: 'income' | 'expense';
}): Promise<Transaction> => {
  const res = await api.post('/transactions/', data);
  return res.data;
};

export const updateTransaction = async (
  id: number,
  data: Partial<{
    category: number;
    date: string;
    name: string;
    amount: number | string;
    is_paid: boolean;
    is_recurring: boolean;
    note: string;
    type: 'income' | 'expense';
  }>
): Promise<Transaction> => {
  const res = await api.patch(`/transactions/${id}/`, data);
  return res.data;
};

export const moveTransactionDate = async (id: number, newDate: string): Promise<Transaction> => {
  const res = await api.post(`/transactions/${id}/move_date/`, { date: newDate });
  return res.data;
};

export const deleteTransaction = async (id: number): Promise<void> => {
  await api.delete(`/transactions/${id}/`);
};

export const getNameSuggestions = async (boardId: number): Promise<NameSuggestion[]> => {
  const res = await api.get(`/boards/${boardId}/suggestions/`);
  return res.data;
};

export const getAttention = async (): Promise<AttentionData> => {
  const res = await api.get('/boards/attention/');
  return res.data;
};

// Month-end review: marks the MOB's planned rows paid, deletes them or moves them into the next month
export const resolveUnpaid = async (
  mobId: number,
  transactionIds: number[],
  action: ResolveUnpaidAction
): Promise<{ action: ResolveUnpaidAction; count: number; target_mob?: string }> => {
  const res = await api.post(`/mobs/${mobId}/resolve_unpaid/`, { transaction_ids: transactionIds, action });
  return res.data;
};

export const markMobReviewed = async (mobId: number, reviewed: boolean): Promise<{ reviewed_at: string | null }> => {
  const res = await api.post(`/mobs/${mobId}/mark_reviewed/`, { reviewed });
  return res.data;
};

export const getSettings = async (): Promise<UserSettings> => {
  const res = await api.get('/settings/');
  return res.data;
};

export const updateSettings = async (
  data: Partial<{
    expense_shade_min: string | number;
    expense_shade_max: string | number;
    income_shade_min: string | number;
    income_shade_max: string | number;
  }>
): Promise<UserSettings> => {
  const res = await api.patch('/settings/', data);
  return res.data;
};
