import axios from 'axios';
import type { Board, BoardMobData, Category, Transaction } from './types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
});

export const getBoards = async (): Promise<Board[]> => {
  const res = await api.get('/boards/');
  return res.data;
};

export const createBoard = async (data: {
  name: string;
  reset_day: number;
  initial_starting_balance?: string | number;
}): Promise<Board> => {
  const res = await api.post('/boards/', data);
  return res.data;
};

export const updateBoard = async (
  id: number,
  data: Partial<{
    name: string;
    reset_day: number;
    initial_starting_balance: string | number;
  }>
): Promise<Board> => {
  const res = await api.patch(`/boards/${id}/`, data);
  return res.data;
};

export const deleteBoard = async (id: number): Promise<void> => {
  await api.delete(`/boards/${id}/`);
};

export const getBoardMobData = async (boardId: number, mob: string): Promise<BoardMobData> => {
  const res = await api.get(`/boards/${boardId}/mob_data/`, {
    params: { mob },
  });
  return res.data;
};

export const createCategory = async (data: {
  board: number;
  name: string;
  category_type: 'income' | 'expense';
  order?: number;
}): Promise<Category> => {
  const res = await api.post('/categories/', data);
  return res.data;
};

export const updateCategory = async (
  id: number,
  data: Partial<{
    name: string;
    category_type: 'income' | 'expense';
    order: number;
  }>
): Promise<Category> => {
  const res = await api.patch(`/categories/${id}/`, data);
  return res.data;
};

export const deleteCategory = async (id: number): Promise<void> => {
  await api.delete(`/categories/${id}/`);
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
  date: string;
  name: string;
  amount: number | string;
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
