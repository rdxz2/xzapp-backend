import { useRef } from 'react';
import { createTransaction, deleteTransaction, updateTransaction } from '../../../api';
import type { BoardMobData, Transaction } from '../../../types';
import type { FeedbackApi } from '../../../hooks/useFeedback';
import { effectiveType, signedAmount, type RowValues, type TableRow } from './rows';

type SetBoardMobData = React.Dispatch<React.SetStateAction<BoardMobData | null>>;

// Applies a change to one transaction in the loaded month (moving it when its category changes)
const patchTransaction = (data: BoardMobData, txId: number, change: Partial<Transaction>): BoardMobData => {
  const current = data.categories.flatMap((c) => c.transactions).find((t) => t.id === txId);
  if (!current) return data;
  const updated = { ...current, ...change };
  return {
    ...data,
    categories: data.categories.map((category) => {
      const others = category.transactions.filter((t) => t.id !== txId);
      if (category.id !== updated.category) {
        return others.length === category.transactions.length ? category : { ...category, transactions: others };
      }
      return {
        ...category,
        transactions:
          current.category === category.id
            ? category.transactions.map((t) => (t.id === txId ? updated : t))
            : [...category.transactions, updated],
      };
    }),
  };
};

const removeTransaction = (data: BoardMobData, txId: number): BoardMobData => ({
  ...data,
  categories: data.categories.map((c) => ({ ...c, transactions: c.transactions.filter((t) => t.id !== txId) })),
});

/**
 * Transaction writes for the table view. Each change is applied to the loaded month at once (so the cell
 * shows the new value while saving), then the month is reloaded when no other write is pending, which also
 * reverts a change the server refused.
 */
export function useTransactionMutations(
  boardMobData: BoardMobData,
  setBoardMobData: SetBoardMobData,
  reload: () => Promise<void>,
  message: FeedbackApi,
) {
  const pendingRef = useRef(0);

  const run = async <T>(write: () => Promise<T>, errorText: string): Promise<T | null> => {
    pendingRef.current += 1;
    try {
      return await write();
    } catch (err: unknown) {
      console.error(err);
      message.error(errorText);
      return null;
    } finally {
      pendingRef.current -= 1;
      if (pendingRef.current === 0) await reload();
    }
  };

  /** Saves the changed fields of a row; `successText` shows a toast (the grid saves silently). */
  const updateRow = async (row: TableRow, change: Partial<RowValues>, successText?: string) => {
    const next = { ...row.values, ...change };
    const type = effectiveType(next, row.category);
    const amount = next.amount ?? row.values.amount ?? 0;
    const payload: Parameters<typeof updateTransaction>[1] = {};
    if (change.date !== undefined) payload.date = next.date;
    if (change.categoryId !== undefined && next.categoryId !== null) payload.category = next.categoryId;
    if (change.name !== undefined) payload.name = next.name;
    if (change.amount !== undefined || change.type !== undefined) {
      payload.amount = amount;
      payload.type = type;
    }
    if (change.is_paid !== undefined) payload.is_paid = next.is_paid;
    if (change.note !== undefined) payload.note = next.note;
    if (Object.keys(payload).length === 0) return true;

    setBoardMobData((data) =>
      data
        ? patchTransaction(data, row.key, {
            ...(payload.date !== undefined && { date: payload.date }),
            ...(payload.category !== undefined && { category: payload.category }),
            ...(payload.name !== undefined && { name: payload.name }),
            ...(payload.amount !== undefined && { amount: String(signedAmount(amount, type)) }),
            ...(payload.is_paid !== undefined && { is_paid: payload.is_paid }),
            ...(payload.note !== undefined && { note: payload.note }),
          })
        : data,
    );
    const saved = await run(() => updateTransaction(row.key, payload), 'Failed to update transaction');
    if (saved && successText) message.success(successText);
    return saved !== null;
  };

  /** Creates a complete draft in the MOB on screen; returns the new transaction's id (null on failure). */
  const createRow = async (values: RowValues): Promise<number | null> => {
    const category = boardMobData.categories.find((c) => c.id === values.categoryId);
    if (!category || values.amount === null) return null;
    const created = await run(
      () =>
        createTransaction({
          category: category.id,
          mob: boardMobData.mob_id,
          date: values.date,
          name: values.name.trim(),
          amount: values.amount as number,
          note: values.note.trim(),
          type: effectiveType(values, category),
          is_paid: values.is_paid,
        }),
      'Failed to add transaction',
    );
    if (created) message.success('Transaction added');
    return created?.id ?? null;
  };

  const deleteRow = async (row: TableRow) => {
    setBoardMobData((data) => (data ? removeTransaction(data, row.key) : data));
    const deleted = await run(async () => {
      await deleteTransaction(row.key);
      return true;
    }, 'Failed to delete transaction');
    if (deleted) message.success('Transaction deleted');
  };

  return { updateRow, createRow, deleteRow };
}

export type TransactionMutations = ReturnType<typeof useTransactionMutations>;
