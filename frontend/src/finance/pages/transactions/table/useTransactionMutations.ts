import { useRef } from 'react';
import { createTransaction, deleteTransaction, updateTransaction } from '../../../api';
import type { BoardMobData, Transaction } from '../../../types';
import type { FeedbackApi } from '../../../hooks/useFeedback';
import { firstFieldError } from '../../../utils/apiError';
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
      // e.g. an allocation refused by a flow category
      message.error(firstFieldError(err, ['amount', 'category'], errorText));
      return null;
    } finally {
      pendingRef.current -= 1;
      if (pendingRef.current === 0) await reload();
    }
  };

  // Fields of a row's change to send, and the optimistic patch of the loaded transaction (null when nothing changed)
  const buildUpdate = (row: TableRow, change: Partial<RowValues>) => {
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
    if (change.is_recurring !== undefined) payload.is_recurring = next.is_recurring;
    if (change.note !== undefined) payload.note = next.note;
    if (Object.keys(payload).length === 0) return null;
    const patch: Partial<Transaction> = {
      ...(payload.date !== undefined && { date: payload.date }),
      ...(payload.category !== undefined && { category: payload.category }),
      ...(payload.name !== undefined && { name: payload.name }),
      ...(payload.amount !== undefined && { amount: String(signedAmount(amount, type)) }),
      ...(payload.is_paid !== undefined && { is_paid: payload.is_paid }),
      ...(payload.is_recurring !== undefined && { is_recurring: payload.is_recurring }),
      ...(payload.note !== undefined && { note: payload.note }),
    };
    return { payload, patch };
  };

  /** Saves the changed fields of a row; `successText` shows a toast (the grid saves silently). */
  const updateRow = async (row: TableRow, change: Partial<RowValues>, successText?: string) => {
    const update = buildUpdate(row, change);
    if (!update) return true;
    setBoardMobData((data) => (data ? patchTransaction(data, row.key, update.patch) : data));
    const saved = await run(() => updateTransaction(row.key, update.payload), 'Failed to update transaction');
    if (saved && successText) message.success(successText);
    return saved !== null;
  };

  /** Applies the same change to several rows, silently; one error toast when any of them fails. */
  const updateRows = async (rows: TableRow[], change: Partial<RowValues>) => {
    const updates = rows.flatMap((row) => {
      const update = buildUpdate(row, change);
      return update ? [{ row, ...update }] : [];
    });
    if (updates.length === 0) return;
    setBoardMobData((data) => (data ? updates.reduce((d, u) => patchTransaction(d, u.row.key, u.patch), data) : data));
    await run(async () => {
      const results = await Promise.allSettled(updates.map((u) => updateTransaction(u.row.key, u.payload)));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed) throw failed.reason;
    }, 'Failed to update some transactions');
  };

  const createPayload = (values: RowValues) => {
    const category = boardMobData.categories.find((c) => c.id === values.categoryId);
    if (!category || values.amount === null) return null;
    return {
      category: category.id,
      mob: boardMobData.mob_id,
      date: values.date,
      name: values.name.trim(),
      amount: values.amount,
      note: values.note.trim(),
      type: effectiveType(values, category),
      is_paid: values.is_paid,
      is_recurring: values.is_recurring,
    };
  };

  /** Creates a complete draft in the MOB on screen; returns the new transaction's id (null on failure). */
  const createRow = async (values: RowValues): Promise<number | null> => {
    const payload = createPayload(values);
    if (!payload) return null;
    const created = await run(() => createTransaction(payload), 'Failed to add transaction');
    if (created) message.success('Transaction added');
    return created?.id ?? null;
  };

  /** Creates several complete rows in the MOB on screen; returns the ids of those created. */
  const createRows = async (valuesList: RowValues[]): Promise<number[]> => {
    const payloads = valuesList.map(createPayload).filter((p): p is NonNullable<typeof p> => !!p);
    if (payloads.length === 0) return [];
    const ids: number[] = [];
    await run(async () => {
      const results = await Promise.allSettled(payloads.map((p) => createTransaction(p)));
      ids.push(...results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.id] : [])));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed) throw failed.reason;
    }, 'Failed to add some transactions');
    if (ids.length > 0) message.success(`${ids.length} ${ids.length === 1 ? 'transaction' : 'transactions'} added`);
    return ids;
  };

  const deleteRow = async (row: TableRow) => {
    setBoardMobData((data) => (data ? removeTransaction(data, row.key) : data));
    const deleted = await run(async () => {
      await deleteTransaction(row.key);
      return true;
    }, 'Failed to delete transaction');
    if (deleted) message.success('Transaction deleted');
  };

  const deleteRows = async (rows: TableRow[]) => {
    if (rows.length === 0) return;
    setBoardMobData((data) => (data ? rows.reduce((d, row) => removeTransaction(d, row.key), data) : data));
    const deleted: number[] = [];
    await run(async () => {
      const results = await Promise.allSettled(rows.map((row) => deleteTransaction(row.key)));
      deleted.push(...rows.flatMap((row, i) => (results[i].status === 'fulfilled' ? [row.key] : [])));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed) throw failed.reason;
    }, 'Failed to delete some transactions');
    const count = deleted.length;
    if (count > 0) message.success(`${count} ${count === 1 ? 'transaction' : 'transactions'} deleted`);
  };

  return { updateRow, updateRows, createRow, createRows, deleteRow, deleteRows };
}

export type TransactionMutations = ReturnType<typeof useTransactionMutations>;
