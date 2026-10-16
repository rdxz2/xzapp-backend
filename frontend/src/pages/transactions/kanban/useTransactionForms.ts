import { useCallback, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { createTransaction, deleteTransaction, updateTransaction } from '../../../api';
import type { Transaction } from '../../../types';
import type { FeedbackApi } from '../../../hooks/useFeedback';
import type { ActiveFormState, EditingTxState, FormBuffer } from '../types';

const EMPTY_BUFFER: FormBuffer = { name: '', amount: null, note: '' };

// How long a newly created transaction stays highlighted (matches the blink in TransactionCard)
const HIGHLIGHT_DURATION_MS = 1000;

// Mirrors the backend: zero and positive amounts are income
// Open modals/popconfirms own Esc and outside clicks
const MODAL_SELECTOR = '.ant-modal-root, .ant-popconfirm';
// Antd popups render outside the card (portals), so clicks in them do not count as outside
const POPUP_SELECTOR = '.ant-picker-dropdown, .ant-select-dropdown, .ant-dropdown, .ant-popover, .ant-message, .ant-notification';
// The first click outside an open date picker only closes the picker
const OPEN_PICKER_SELECTOR = '.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)';

// Marks the history entry pushed while a card is open
const CARD_HISTORY_KEY = 'transactionCard';
const isCardHistoryEntry = () => !!(window.history.state as Record<string, unknown> | null)?.[CARD_HISTORY_KEY];

const transactionType = (tx: Transaction): 'income' | 'expense' => (Number(tx.amount) < 0 ? 'expense' : 'income');

/**
 * Inline transaction add/edit card state plus transaction CRUD handlers.
 * Only one card is open at a time: opening the add form closes the editor and vice versa.
 * New transactions are created in `mobId` (the MOB on screen).
 */
export function useTransactionForms(reload: () => Promise<void>, message: FeedbackApi, mobId: number | null) {
  // `activeForm` / `editingTx` are the values a card opens with; the card keeps its own draft while typing
  // and mirrors it into the refs below, so keystrokes re-render only the card, not the whole board.
  const [activeForm, setActiveFormState] = useState<ActiveFormState | null>(null);
  const [editingTx, setEditingTxState] = useState<EditingTxState | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  // Newly created transaction: its row scrolls into view and blinks, then this resets
  const [highlightedTxId, setHighlightedTxId] = useState<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Live field values of the open card, read by the submit/Esc handlers
  const activeFormRef = useRef<ActiveFormState | null>(null);
  const editingTxRef = useRef<EditingTxState | null>(null);
  // Draft retained between closing and reopening the add form
  const formBufferRef = useRef<FormBuffer>(EMPTY_BUFFER);
  const activeCardRef = useRef<HTMLDivElement | null>(null);

  const setActiveForm = (form: ActiveFormState | null) => {
    activeFormRef.current = form;
    setActiveFormState(form);
  };

  const setEditingTx = (edit: EditingTxState | null) => {
    editingTxRef.current = edit;
    setEditingTxState(edit);
  };

  // Closes the open card, keeping the add-form draft (Esc, click outside, back button)
  const closeOpenCard = useCallback(() => {
    activeFormRef.current = null;
    editingTxRef.current = null;
    setActiveFormState(null);
    setEditingTxState(null);
  }, []);

  // Esc and a click outside the open card close it, unless a modal/popconfirm is open
  useEffect(() => {
    const isCardOpen = () => !!activeFormRef.current || !!editingTxRef.current;
    const isModalOpen = () => !!document.querySelector(MODAL_SELECTOR);
    const isOutsideCard = (target: EventTarget | null) =>
      target instanceof Node && !activeCardRef.current?.contains(target);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isCardOpen() || isModalOpen()) return;
      closeOpenCard();
    };

    // Decided on pointerdown (before antd closes a popup or React opens another card) and acted on at click,
    // so a scroll or swipe on mobile, which fires no click, keeps the card open
    let outsidePress = false;
    const handlePointerDown = (event: PointerEvent) => {
      outsidePress =
        isCardOpen() &&
        isOutsideCard(event.target) &&
        !(event.target instanceof Element && event.target.closest(POPUP_SELECTOR)) &&
        !document.querySelector(OPEN_PICKER_SELECTOR) &&
        !isModalOpen();
    };
    // Capture phase: closes before React handles the click, so clicking another row or Add opens that card
    const handleClick = (event: MouseEvent) => {
      if (!outsidePress) return;
      outsidePress = false;
      if (isCardOpen() && isOutsideCard(event.target)) closeOpenCard();
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('click', handleClick, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('click', handleClick, true);
    };
  }, [closeOpenCard]);

  // While a card is open an extra history entry (same URL) sits on top, so the browser or phone back button
  // closes the card instead of leaving the month. Closing the card any other way removes that entry again.
  const isCardOpen = activeForm !== null || editingTx !== null;
  const historyBackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!isCardOpen) return;
    // A card reopened right after closing (or a StrictMode remount) keeps the existing entry
    if (historyBackTimerRef.current) {
      clearTimeout(historyBackTimerRef.current);
      historyBackTimerRef.current = null;
    }
    if (!isCardHistoryEntry()) window.history.pushState({ [CARD_HISTORY_KEY]: true }, '');

    const handlePopState = () => {
      if (!isCardHistoryEntry()) closeOpenCard();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      historyBackTimerRef.current = setTimeout(() => {
        historyBackTimerRef.current = null;
        // Skipped when back already popped the entry, or another entry (month change) was pushed on top
        if (isCardHistoryEntry()) window.history.back();
      }, 0);
    };
  }, [isCardOpen, closeOpenCard]);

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
    const formBuffer = formBufferRef.current;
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
    formBufferRef.current = EMPTY_BUFFER;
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

  // Called by the open card on every edit: refs only, no re-render
  const changeActiveFormField = <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => {
    if (!activeFormRef.current) return;
    activeFormRef.current = { ...activeFormRef.current, [field]: value };
    if (field === 'name' || field === 'amount' || field === 'note') {
      formBufferRef.current = { ...formBufferRef.current, [field]: value };
    }
  };

  const changeEditingTxField = <K extends keyof EditingTxState>(field: K, value: EditingTxState[K]) => {
    if (!editingTxRef.current) return;
    editingTxRef.current = { ...editingTxRef.current, [field]: value };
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
