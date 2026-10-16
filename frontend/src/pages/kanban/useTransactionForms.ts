import { useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { createTransaction, deleteTransaction, updateTransaction } from '../../api';
import type { Transaction } from '../../types';
import type { FeedbackApi } from '../../hooks/useFeedback';
import type { ActiveFormState, EditingTxState, FormBuffer } from './types';

const EMPTY_BUFFER: FormBuffer = { name: '', amount: null, note: '' };

// How long a newly created transaction stays highlighted (matches the blink in TransactionCard)
const HIGHLIGHT_DURATION_MS = 1000;

// Mirrors the backend: zero and positive amounts are income
const transactionType = (tx: Transaction): 'income' | 'expense' => (Number(tx.amount) < 0 ? 'expense' : 'income');

/**
 * Inline transaction add/edit card state plus transaction CRUD handlers.
 * Only one card is open at a time: opening the add form closes the editor and vice versa.
 * New transactions are created in `mobId` (the MOB on screen).
 */
export function useTransactionForms(reload: () => Promise<void>, message: FeedbackApi, mobId: number | null) {
  const [activeForm, setActiveForm] = useState<ActiveFormState | null>(null);
  const [editingTx, setEditingTx] = useState<EditingTxState | null>(null);
  const [formBuffer, setFormBuffer] = useState<FormBuffer>(EMPTY_BUFFER);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  // Newly created transaction: its row scrolls into view and blinks, then this resets
  const [highlightedTxId, setHighlightedTxId] = useState<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs mirror state so submit/Esc handlers always see the latest field values
  const activeFormRef = useRef(activeForm);
  const editingTxRef = useRef(editingTx);
  const activeCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeFormRef.current = activeForm;
  }, [activeForm]);

  useEffect(() => {
    editingTxRef.current = editingTx;
  }, [editingTx]);

  // Esc closes the open card (keeping the add-form draft), unless a modal/popconfirm is open
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!activeFormRef.current && !editingTxRef.current) return;
      if (document.querySelector('.ant-modal-root, .ant-popconfirm')) return;

      const form = activeFormRef.current;
      if (form) {
        setFormBuffer({ name: form.name, amount: form.amount, note: form.note });
        setActiveForm(null);
      } else {
        setEditingTx(null);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);

  const highlightTransaction = (txId: number) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedTxId(txId);
    highlightTimerRef.current = setTimeout(() => setHighlightedTxId(null), HIGHLIGHT_DURATION_MS);
  };

  // The income column defaults to income; spending columns default to expense
  const openAddForm = (categoryId: number, isIncomeCategory = false) => {
    setEditingTx(null);
    setActiveForm({
      categoryId,
      date: dayjs().format('YYYY-MM-DD'),
      type: isIncomeCategory ? 'income' : 'expense',
      name: formBuffer.name,
      amount: formBuffer.amount,
      is_paid: true,
      note: formBuffer.note,
    });
  };

  const cancelForm = () => setActiveForm(null);

  const submitForm = async () => {
    const form = activeFormRef.current;
    if (!form || mobId === null) return;
    const name = form.name.trim();
    if (!name || form.amount === null || form.amount <= 0) return;
    let createdId: number | null = null;
    try {
      setSubmittingForm(true);
      const created = await createTransaction({
        category: form.categoryId,
        mob: mobId,
        date: form.date,
        name,
        amount: form.amount,
        note: form.note.trim(),
        type: form.type,
        is_paid: form.is_paid,
      });
      createdId = created.id;
      message.success('Transaction added');
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to add transaction');
    } finally {
      setSubmittingForm(false);
    }
    // The card closes and the draft clears even when the request failed
    setActiveForm(null);
    setFormBuffer(EMPTY_BUFFER);
    // Set in the same render that removes the add card, so the scroll lands on the final layout
    if (createdId !== null) highlightTransaction(createdId);
  };

  const startEdit = (tx: Transaction, categoryId: number) => {
    setActiveForm(null);
    setEditingTx({
      id: tx.id,
      categoryId,
      date: tx.date,
      type: transactionType(tx),
      name: tx.name,
      amount: Math.abs(parseFloat(tx.amount)),
      is_paid: tx.is_paid !== false,
      note: tx.note || '',
    });
  };

  const cancelEdit = () => setEditingTx(null);

  const submitEdit = async () => {
    const edit = editingTxRef.current;
    if (!edit) return;
    const name = edit.name.trim();
    if (!name || edit.amount === null || edit.amount <= 0) return;
    try {
      setSubmittingEdit(true);
      await updateTransaction(edit.id, {
        date: edit.date,
        name,
        amount: edit.amount,
        is_paid: edit.is_paid,
        note: edit.note.trim(),
        type: edit.type,
      });
      message.success('Transaction updated');
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update transaction');
    } finally {
      setSubmittingEdit(false);
    }
    setEditingTx(null);
  };

  // Copy opens the add form prefilled from an existing transaction
  const copyTransaction = (categoryId: number, tx: Transaction) => {
    setActiveForm({
      categoryId,
      date: tx.date,
      type: transactionType(tx),
      name: tx.name,
      amount: Math.abs(parseFloat(tx.amount)),
      is_paid: tx.is_paid !== false,
      note: tx.note || '',
    });
    setEditingTx(null);
  };

  const changeActiveFormField = <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => {
    setActiveForm((prev) => {
      const next = prev ? { ...prev, [field]: value } : null;
      activeFormRef.current = next;
      return next;
    });
    if (field === 'name' || field === 'amount' || field === 'note') {
      setFormBuffer((prev) => ({ ...prev, [field]: value }));
    }
  };

  const changeEditingTxField = <K extends keyof EditingTxState>(field: K, value: EditingTxState[K]) => {
    setEditingTx((prev) => {
      const next = prev ? { ...prev, [field]: value } : null;
      editingTxRef.current = next;
      return next;
    });
  };

  const togglePaid = async (tx: Transaction) => {
    const currentPaid = tx.is_paid !== false;
    try {
      await updateTransaction(tx.id, { is_paid: !currentPaid });
      message.success(`Marked as ${!currentPaid ? 'Paid' : 'Unpaid'}`);
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update payment status');
    }
  };

  const removeTransaction = async (txId: number) => {
    try {
      await deleteTransaction(txId);
      message.success('Transaction deleted');
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete transaction');
    }
  };

  // Props shared by every CategoryColumn
  const columnProps = {
    activeForm,
    editingTx,
    activeCardRef,
    submittingForm,
    submittingEdit,
    highlightedTxId,
    onOpenAddForm: openAddForm,
    onStartEditTx: startEdit,
    onCopyTx: copyTransaction,
    onDeleteTx: removeTransaction,
    onTogglePaid: togglePaid,
    onActiveFormFieldChange: changeActiveFormField,
    onEditingTxFieldChange: changeEditingTxField,
    onSubmitForm: submitForm,
    onCancelForm: cancelForm,
    onSubmitEdit: submitEdit,
    onCancelEdit: cancelEdit,
  };

  return { columnProps };
}
