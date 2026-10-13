import React, { useState, useRef, useEffect } from 'react';
import { Button, Form, theme } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { Category, Transaction } from './types';
import type {
  ActiveFormState,
  EditingTxState,
  KanbanBoardProps,
  DraggedTxData,
} from './kanban/types';
import { CategoryColumn } from './kanban/CategoryColumn';
import { EditCategoryModal } from './kanban/EditCategoryModal';
import { useColumnHeight } from './kanban/useColumnHeight';

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  categories,
  dates,
  onAddTransaction,
  onEditTransaction,
  onMoveTransaction,
  onDeleteTransaction,
  onDeleteCategory,
  onUpdateCategory,
  onReorderCategories,
  onAddCategoryClick,
  formBuffer,
  setFormBuffer,
}) => {
  const { token } = theme.useToken();
  const [activeForm, setActiveForm] = useState<ActiveFormState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Edit transaction state
  const [editingTx, setEditingTx] = useState<EditingTxState | null>(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const isDraggingRef = useRef(false);
  const activeCardRef = useRef<HTMLDivElement | null>(null);
  const activeFormRef = useRef(activeForm);
  const editingTxRef = useRef(editingTx);

  useEffect(() => {
    activeFormRef.current = activeForm;
  }, [activeForm]);

  useEffect(() => {
    editingTxRef.current = editingTx;
  }, [editingTx]);

  // Editing category modal state
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCategorySubmitting, setEditCategorySubmitting] = useState(false);
  const [editCatForm] = Form.useForm();

  const handleOpenEditCategory = (cat: Category) => {
    setEditingCategory(cat);
    editCatForm.setFieldsValue({
      name: cat.name,
      category_type: cat.category_type,
    });
  };

  const handleSaveCategoryModal = async (values: {
    name: string;
    category_type: 'income' | 'expense';
  }) => {
    if (!editingCategory) return;
    const trimmedName = values.name.trim();
    if (!trimmedName) return;
    try {
      setEditCategorySubmitting(true);
      if (onUpdateCategory) {
        await onUpdateCategory(editingCategory.id, {
          name: trimmedName,
          category_type: values.category_type,
        });
      }
      setEditingCategory(null);
      editCatForm.resetFields();
    } finally {
      setEditCategorySubmitting(false);
    }
  };

  // Dynamic category column height calculation
  const boardRef = useRef<HTMLDivElement | null>(null);
  const columnHeight = useColumnHeight(boardRef, [categories, dates]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!activeFormRef.current && !editingTxRef.current) return;

      const target = event.target as Node;
      if (activeCardRef.current && !activeCardRef.current.contains(target)) {
        const isPortal = (target as Element).closest?.(
          '.ant-message, .ant-tooltip, .ant-popover, .ant-modal, .ant-dropdown'
        );
        if (isPortal) return;

        if (activeFormRef.current) {
          const form = activeFormRef.current;
          setFormBuffer({
            name: form.name,
            amount: form.amount,
            note: form.note,
          });
          setActiveForm(null);
        } else if (editingTxRef.current) {
          setEditingTx(null);
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [setFormBuffer]);

  // Transaction Drag & Drop state
  const [draggedTx, setDraggedTx] = useState<DraggedTxData | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const handleDragStart = (e: React.DragEvent, tx: Transaction, categoryId: number) => {
    isDraggingRef.current = true;
    e.dataTransfer.setData('text/plain', JSON.stringify({ txId: tx.id, sourceDate: tx.date, categoryId }));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedTx({ id: tx.id, sourceDate: tx.date, categoryId });
  };

  const handleDragEnd = () => {
    setDraggedTx(null);
    setDragOverTarget(null);
    setTimeout(() => {
      isDraggingRef.current = false;
    }, 100);
  };

  const handleDragOver = (e: React.DragEvent, categoryId: number, targetDate: string) => {
    if (!draggedTx) return;
    if (draggedTx.categoryId !== categoryId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const key = `${categoryId}-${targetDate}`;
    if (dragOverTarget !== key) {
      setDragOverTarget(key);
    }
  };

  const handleDragLeave = (e: React.DragEvent, categoryId: number, targetDate: string) => {
    const key = `${categoryId}-${targetDate}`;
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverTarget === key) {
      setDragOverTarget(null);
    }
  };

  const handleDrop = async (e: React.DragEvent, categoryId: number, targetDate: string) => {
    e.preventDefault();
    setDragOverTarget(null);
    try {
      const dataStr = e.dataTransfer.getData('text/plain');
      const data = dataStr ? JSON.parse(dataStr) : draggedTx;
      if (!data) return;
      const { txId, sourceDate, categoryId: srcCatId } = data;
      if (srcCatId === categoryId && sourceDate !== targetDate) {
        await onMoveTransaction(txId, targetDate);
      }
    } catch (err) {
      console.error('Failed to parse drag data:', err);
    } finally {
      setDraggedTx(null);
    }
  };

  // Category Drag and Drop state
  const [draggedCatId, setDraggedCatId] = useState<number | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<number | null>(null);

  const handleCategoryDragStart = (e: React.DragEvent, categoryId: number) => {
    e.dataTransfer.setData('text/category-id', String(categoryId));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedCatId(categoryId);
  };

  const handleCategoryDragEnd = () => {
    setDraggedCatId(null);
    setDragOverCatId(null);
  };

  const handleCategoryDragOver = (e: React.DragEvent, targetCatId: number) => {
    if (!draggedCatId || draggedCatId === targetCatId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCatId !== targetCatId) {
      setDragOverCatId(targetCatId);
    }
  };

  const handleCategoryDragLeave = (e: React.DragEvent, targetCatId: number) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverCatId === targetCatId) {
      setDragOverCatId(null);
    }
  };

  const handleCategoryDrop = async (e: React.DragEvent, targetCatId: number) => {
    e.preventDefault();
    setDragOverCatId(null);
    const sourceCatIdStr = e.dataTransfer.getData('text/category-id');
    const sourceCatId = sourceCatIdStr ? Number(sourceCatIdStr) : draggedCatId;
    if (!sourceCatId || sourceCatId === targetCatId) return;

    if (onReorderCategories) {
      const currentIds = categories.map((c) => c.id);
      const fromIdx = currentIds.indexOf(sourceCatId);
      const toIdx = currentIds.indexOf(targetCatId);
      if (fromIdx !== -1 && toIdx !== -1) {
        const nextIds = [...currentIds];
        const [moved] = nextIds.splice(fromIdx, 1);
        nextIds.splice(toIdx, 0, moved);
        await onReorderCategories(nextIds);
      }
    }
    setDraggedCatId(null);
  };

  const handleOpenAddForm = (categoryId: number, date: string) => {
    const cat = categories.find((c) => c.id === categoryId);
    const defaultType = cat?.category_type || 'expense';
    setActiveForm({
      categoryId,
      date,
      type: defaultType,
      name: formBuffer.name,
      amount: formBuffer.amount,
      note: formBuffer.note,
    });
    setEditingTx(null);
  };

  const handleCancelForm = () => {
    if (activeForm) {
      setFormBuffer({
        name: activeForm.name,
        amount: activeForm.amount,
        note: activeForm.note,
      });
    }
    setActiveForm(null);
  };

  const handleSubmitForm = async () => {
    const form = activeFormRef.current || activeForm;
    if (!form || !form.name || !form.amount || submitting) return;
    setSubmitting(true);
    try {
      const rawAmount = Math.abs(form.amount);
      const finalAmount = form.type === 'expense' ? -rawAmount : rawAmount;
      await onAddTransaction(
        form.categoryId,
        form.date,
        form.name,
        finalAmount,
        form.note,
        form.type
      );
      setFormBuffer({ name: '', amount: null, note: '' });
      setActiveForm(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (tx: Transaction, categoryId: number) => {
    const numAmount = Number(tx.amount);
    const absAmount = Math.abs(numAmount);
    const txType: 'income' | 'expense' =
      tx.type ||
      (numAmount < 0
        ? 'expense'
        : numAmount > 0
        ? 'income'
        : categories.find((c) => c.id === categoryId)?.category_type || 'expense');

    setEditingTx({
      id: tx.id,
      categoryId,
      date: tx.date,
      type: txType,
      name: tx.name,
      amount: absAmount,
      note: tx.note || '',
    });
    setActiveForm(null);
  };

  const handleSubmitEdit = async () => {
    const tx = editingTxRef.current || editingTx;
    if (!tx || !tx.name || !tx.amount || submittingEdit) return;
    setSubmittingEdit(true);
    try {
      const rawAmount = Math.abs(tx.amount);
      const finalAmount = tx.type === 'expense' ? -rawAmount : rawAmount;
      await onEditTransaction(tx.id, {
        name: tx.name,
        amount: finalAmount,
        note: tx.note,
        type: tx.type,
      });
      setEditingTx(null);
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleCopyTransaction = (categoryId: number, tx: Transaction) => {
    const numAmount = Number(tx.amount);
    const absAmount = Math.abs(numAmount);
    const defaultType =
      numAmount < 0
        ? 'expense'
        : numAmount > 0
        ? 'income'
        : categories.find((c) => c.id === categoryId)?.category_type || 'expense';

    setFormBuffer({
      name: tx.name,
      amount: absAmount,
      note: tx.note || '',
    });
    setActiveForm({
      categoryId,
      date: tx.date,
      type: defaultType,
      name: tx.name,
      amount: absAmount,
      note: tx.note || '',
    });
    setEditingTx(null);
  };

  const handleActiveFormFieldChange = <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => {
    setActiveForm((prev) => {
      const next = prev ? { ...prev, [field]: value } : null;
      activeFormRef.current = next;
      return next;
    });
    if (field === 'name' || field === 'amount' || field === 'note') {
      setFormBuffer((prev) => ({ ...prev, [field]: value }));
    }
  };

  const handleEditingTxFieldChange = <K extends keyof EditingTxState>(field: K, value: EditingTxState[K]) => {
    setEditingTx((prev) => {
      const next = prev ? { ...prev, [field]: value } : null;
      editingTxRef.current = next;
      return next;
    });
  };

  return (
    <div
      ref={boardRef}
      style={{
        display: 'flex',
        gap: 16,
        overflowX: 'auto',
        paddingBottom: 12,
        alignItems: 'flex-start',
        scrollbarWidth: 'thin',
        scrollbarColor: `${token.colorTextPlaceholder} transparent`,
      }}
    >
      {categories.map((category) => {
        // Group transactions by date
        const txByDate: { [dateStr: string]: Transaction[] } = {};
        category.transactions.forEach((tx) => {
          if (!txByDate[tx.date]) {
            txByDate[tx.date] = [];
          }
          txByDate[tx.date].push(tx);
        });

        const isCatDragged = draggedCatId === category.id;
        const isCatDropTarget = dragOverCatId === category.id;

        return (
          <CategoryColumn
            key={category.id}
            category={category}
            dates={dates}
            txByDate={txByDate}
            columnHeight={columnHeight}
            isCatDragged={isCatDragged}
            isCatDropTarget={isCatDropTarget}
            activeForm={activeForm}
            editingTx={editingTx}
            draggedTxId={draggedTx?.id}
            dragOverTarget={dragOverTarget}
            activeCardRef={activeCardRef}
            submittingForm={submitting}
            submittingEdit={submittingEdit}
            isDraggingRef={isDraggingRef}
            onCategoryDragStart={handleCategoryDragStart}
            onCategoryDragEnd={handleCategoryDragEnd}
            onCategoryDragOver={handleCategoryDragOver}
            onCategoryDragLeave={handleCategoryDragLeave}
            onCategoryDrop={handleCategoryDrop}
            onOpenEditCategory={handleOpenEditCategory}
            onDeleteCategory={onDeleteCategory}
            onTxDragOver={handleDragOver}
            onTxDragLeave={handleDragLeave}
            onTxDrop={handleDrop}
            onTxDragStart={handleDragStart}
            onTxDragEnd={handleDragEnd}
            onOpenAddForm={handleOpenAddForm}
            onStartEditTx={handleStartEdit}
            onCopyTx={handleCopyTransaction}
            onDeleteTx={onDeleteTransaction}
            onActiveFormFieldChange={handleActiveFormFieldChange}
            onEditingTxFieldChange={handleEditingTxFieldChange}
            onSubmitForm={handleSubmitForm}
            onCancelForm={handleCancelForm}
            onSubmitEdit={handleSubmitEdit}
            onCancelEdit={() => setEditingTx(null)}
          />
        );
      })}

      {/* Add Category Card / Button on the most right side */}
      <Button
        type="dashed"
        style={{
          width: 420,
          minWidth: 420,
          height: columnHeight,
          maxHeight: columnHeight,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        onClick={onAddCategoryClick}
        icon={<PlusOutlined />}
      >
        Add Category
      </Button>

      {/* Modal: Edit Category */}
      <EditCategoryModal
        open={!!editingCategory}
        editingCategory={editingCategory}
        form={editCatForm}
        confirmLoading={editCategorySubmitting}
        onOk={() => editCatForm.submit()}
        onCancel={() => {
          setEditingCategory(null);
          editCatForm.resetFields();
        }}
        onFinish={handleSaveCategoryModal}
      />
    </div>
  );
};
export type { KanbanBoardProps };
