import React, { useState, useRef, useEffect } from 'react';
import {
  Layout,
  Card,
  Typography,
  Select,
  Button,
  Modal,
  Spin,
  DatePicker,
  Space,
  Tooltip,
  Dropdown,
  theme as antdTheme,
  Grid,
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  LeftOutlined,
  RightOutlined,
  UploadOutlined,
  DownloadOutlined,
  EllipsisOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Board, BoardMobData, Category, Transaction } from '../types';
import {
  getBoardMobData,
  createBoard,
  updateBoard,
  deleteBoard,
  updateMobIncome,
  createCategory,
  updateCategory,
  deleteCategory,
  importBoardCsv,
  exportBoardCsv,
  reorderCategories,
  createTransaction,
  updateTransaction,
  deleteTransaction,
} from '../api';
import { StatsBanner } from './kanban/StatsBanner';
import { CategoryColumn } from './kanban/CategoryColumn';
import { EditCategoryModal } from './kanban/EditCategoryModal';
import { CreateCategoryModal } from './kanban/CreateCategoryModal';
import { CreateBoardModal } from './kanban/CreateBoardModal';
import { EditBoardModal } from './kanban/EditBoardModal';
import { useColumnHeight } from './kanban/useColumnHeight';
import { useFeedback } from '../hooks/useFeedback';
import type {
  ActiveFormState,
  EditingTxState,
} from './kanban/types';

const { Content } = Layout;
const { Text } = Typography;
const { useBreakpoint } = Grid;

export interface KanbanProps {
  boards: Board[];
  selectedBoardId: number | null;
  setSelectedBoardId: (id: number | null) => void;
  selectedMob: string;
  setSelectedMob: (mob: string | ((prev: string) => string)) => void;
  onBoardsChange: () => Promise<void>;
  isDarkMode: boolean;
}

export const Kanban: React.FC<KanbanProps> = ({
  boards,
  selectedBoardId,
  setSelectedBoardId,
  selectedMob,
  setSelectedMob,
  onBoardsChange,
  isDarkMode,
}) => {
  const message = useFeedback();
  const { token } = antdTheme.useToken();
  const screens = useBreakpoint();
  const isMobile = screens.md === false;

  const [boardMobData, setBoardMobData] = useState<BoardMobData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const currentBoard = boards.find((b) => b.id === selectedBoardId);

  // Form buffer across '+' button clicks
  const [formBuffer, setFormBuffer] = useState<{
    name: string;
    amount: number | null;
    note: string;
  }>({ name: '', amount: null, note: '' });

  // Modals & form states
  const [isCreateBoardModalOpen, setIsCreateBoardModalOpen] = useState(false);
  const [createBoardSubmitting, setCreateBoardSubmitting] = useState(false);
  const [isEditBoardModalOpen, setIsEditBoardModalOpen] = useState(false);
  const [editBoardSubmitting, setEditBoardSubmitting] = useState(false);
  const [deleteBoardLoading, setDeleteBoardLoading] = useState(false);
  const [isCreateCatModalOpen, setIsCreateCatModalOpen] = useState(false);
  const [createCategorySubmitting, setCreateCategorySubmitting] = useState(false);
  const [missingMobPrompt, setMissingMobPrompt] = useState<{
    mob: string;
    boardId: number;
    period: { start_date: string; end_date: string };
  } | null>(null);
  const [creatingMissingMob, setCreatingMissingMob] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Kanban board interactive state
  const [activeForm, setActiveForm] = useState<ActiveFormState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [editingTx, setEditingTx] = useState<EditingTxState | null>(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const activeCardRef = useRef<HTMLDivElement | null>(null);
  const activeFormRef = useRef(activeForm);
  const editingTxRef = useRef(editingTx);

  useEffect(() => {
    activeFormRef.current = activeForm;
  }, [activeForm]);

  useEffect(() => {
    editingTxRef.current = editingTx;
  }, [editingTx]);

  // Esc key to cancel inline form/editing card
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!activeFormRef.current && !editingTxRef.current) return;

        // If a modal or popconfirm is open, let Ant Design handle it
        const hasOpenModal = document.querySelector('.ant-modal-root, .ant-popconfirm');
        if (hasOpenModal) return;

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

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Edit category modal state
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCategorySubmitting, setEditCategorySubmitting] = useState(false);
  const [deleteCategorySubmitting, setDeleteCategorySubmitting] = useState(false);

  // Drag and drop state for categories
  const [draggedCatId, setDraggedCatId] = useState<number | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<number | null>(null);

  const boardRef = useRef<HTMLDivElement | null>(null);
  const categories = boardMobData?.categories || [];
  const columnHeight = useColumnHeight(boardRef, [categories, isMobile]);

  // Mobile single column view state
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);

  const activeCatId =
    selectedCategoryId !== null && categories.some((c) => c.id === selectedCategoryId)
      ? selectedCategoryId
      : categories.length > 0
      ? categories[0].id
      : null;

  const currentCatIndex = categories.findIndex((c) => c.id === activeCatId);
  const activeCategory = categories.find((c) => c.id === activeCatId) || categories[0];

  const handlePrevCategory = () => {
    if (currentCatIndex > 0) {
      setSelectedCategoryId(categories[currentCatIndex - 1].id);
    }
  };

  const handleNextCategory = () => {
    if (currentCatIndex < categories.length - 1) {
      setSelectedCategoryId(categories[currentCatIndex + 1].id);
    }
  };

  // Touch gesture support for mobile category swiping
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
    touchEndX.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const distance = touchStartX.current - touchEndX.current;
    const minSwipeDistance = 50;
    if (distance > minSwipeDistance) {
      handleNextCategory();
    } else if (distance < -minSwipeDistance) {
      handlePrevCategory();
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  const activeTabRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (isMobile && activeTabRef.current) {
      activeTabRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeCatId, isMobile]);

  const totalMobIncome = boardMobData
    ? (boardMobData.stats.defined_income !== undefined
        ? Number(boardMobData.stats.defined_income)
        : Number(boardMobData.stats.total_income))
    : 0;
  const totalAllocatedBudget = categories.reduce((sum, cat) => {
    return sum + (cat.monthly_budget ? Number(cat.monthly_budget) : 0);
  }, 0);
  const unallocatedIncome = totalMobIncome - totalAllocatedBudget;

  // Load Board MOB Data
  const loadMobData = async (forceAutoCreate?: boolean) => {
    if (!selectedBoardId) return;
    try {
      setLoading(true);
      const data = await getBoardMobData(selectedBoardId, selectedMob, forceAutoCreate);
      if (data.exists === false) {
        setBoardMobData(null);
        setMissingMobPrompt({
          mob: data.mob,
          boardId: selectedBoardId,
          period: data.period,
        });
        return;
      }
      setMissingMobPrompt(null);
      setBoardMobData(data);
      if (data.is_new_mob) {
        message.info(`Month ${data.mob} initialized!`);
      }
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to load board month data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedBoardId) {
      loadMobData();
    } else {
      setBoardMobData(null);
      setLoading(false);
    }
  }, [selectedBoardId, selectedMob]);

  const handleConfirmCreateMissingMob = async () => {
    if (!missingMobPrompt) return;
    try {
      setCreatingMissingMob(true);
      await loadMobData(true);
      setMissingMobPrompt(null);
    } finally {
      setCreatingMissingMob(false);
    }
  };

  const handlePrevMob = () => {
    setSelectedMob((prev) => dayjs(prev, 'YYYY-MM').subtract(1, 'month').format('YYYY-MM'));
  };

  const handleNextMob = () => {
    setSelectedMob((prev) => dayjs(prev, 'YYYY-MM').add(1, 'month').format('YYYY-MM'));
  };

  // Board CRUD handlers
  const handleCreateBoard = async (values: {
    name: string;
    income?: number;
    monthly_budget?: number;
  }) => {
    try {
      setCreateBoardSubmitting(true);
      const newBoard = await createBoard({
        name: values.name,
        income: values.income || 0,
        monthly_budget: values.monthly_budget || 0,
      });
      message.success(`Board "${newBoard.name}" created!`);
      setIsCreateBoardModalOpen(false);
      await onBoardsChange();
      setSelectedBoardId(newBoard.id);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to create board');
    } finally {
      setCreateBoardSubmitting(false);
    }
  };

  const handleOpenEditBoard = () => {
    setIsEditBoardModalOpen(true);
  };

  const handleEditBoard = async (values: {
    name: string;
    income?: number;
    monthly_budget?: number;
  }) => {
    if (!selectedBoardId) return;
    try {
      setEditBoardSubmitting(true);
      const updated = await updateBoard(selectedBoardId, {
        name: values.name,
        income: values.income ?? 0,
        monthly_budget: values.monthly_budget ?? 0,
      });
      message.success(`Board "${updated.name}" updated!`);
      setIsEditBoardModalOpen(false);
      await onBoardsChange();
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update board');
    } finally {
      setEditBoardSubmitting(false);
    }
  };

  const handleDeleteBoard = async () => {
    if (!selectedBoardId) return;
    const boardToDelete = boards.find((b) => b.id === selectedBoardId);
    try {
      setDeleteBoardLoading(true);
      await deleteBoard(selectedBoardId);
      message.success(`Board "${boardToDelete?.name || ''}" deleted!`);
      setIsEditBoardModalOpen(false);

      const remainingBoards = boards.filter((b) => b.id !== selectedBoardId);
      await onBoardsChange();
      if (remainingBoards.length > 0) {
        setSelectedBoardId(remainingBoards[0].id);
      } else {
        setSelectedBoardId(null);
        setBoardMobData(null);
        setIsCreateBoardModalOpen(true);
      }
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete board');
    } finally {
      setDeleteBoardLoading(false);
    }
  };

  const handleUpdateMobIncome = async (newIncome: number) => {
    if (!boardMobData) return;
    try {
      await updateMobIncome(boardMobData.mob_id, newIncome);
      message.success('Month total income updated');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      const anyErr = err as { response?: { data?: { income?: string | string[]; non_field_errors?: string[] } } };
      const incErr = anyErr.response?.data?.income;
      if (incErr) {
        message.error(Array.isArray(incErr) ? incErr[0] : incErr);
      } else {
        message.error('Failed to update month income');
      }
    }
  };

  const handleCreateCategory = async (values: {
    name: string;
    monthly_budget: number;
    starting_balance?: number;
  }) => {
    if (!boardMobData) return;
    try {
      setCreateCategorySubmitting(true);
      await createCategory({
        mob: boardMobData.mob_id,
        name: values.name,
        monthly_budget: values.monthly_budget,
        starting_balance: values.starting_balance,
      });
      message.success(`Category "${values.name}" created!`);
      setIsCreateCatModalOpen(false);
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      const anyErr = err as {
        response?: {
          data?: {
            monthly_budget?: string | string[];
            starting_balance?: string | string[];
            non_field_errors?: string[];
          };
        };
      };
      const budgetErr = anyErr.response?.data?.monthly_budget;
      const startErr = anyErr.response?.data?.starting_balance;
      if (budgetErr) {
        message.error(Array.isArray(budgetErr) ? budgetErr[0] : budgetErr);
      } else if (startErr) {
        message.error(Array.isArray(startErr) ? startErr[0] : startErr);
      } else {
        message.error('Failed to create category');
      }
    } finally {
      setCreateCategorySubmitting(false);
    }
  };

  const handleAddTransaction = async (
    categoryId: number,
    date: string,
    name: string,
    amount: number,
    note: string,
    type?: 'income' | 'expense',
    is_paid?: boolean
  ) => {
    try {
      await createTransaction({
        category: categoryId,
        date,
        name,
        amount,
        note,
        type,
        is_paid: is_paid ?? true,
      });
      message.success('Transaction added');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to add transaction');
    }
  };

  const handleEditTransaction = async (
    txId: number,
    data: {
      name: string;
      amount: number;
      is_paid?: boolean;
      note?: string;
      type?: 'income' | 'expense';
    }
  ) => {
    try {
      await updateTransaction(txId, data);
      message.success('Transaction updated');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update transaction');
    }
  };

  const handleTogglePaid = async (tx: Transaction) => {
    try {
      const currentPaid = tx.is_paid !== false;
      await updateTransaction(tx.id, {
        is_paid: !currentPaid,
      });
      message.success(`Marked as ${!currentPaid ? 'Paid' : 'Unpaid'}`);
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update payment status');
    }
  };

  const handleDeleteCategory = async (catId: number) => {
    try {
      await deleteCategory(catId);
      if (boardMobData) {
        setBoardMobData({
          ...boardMobData,
          categories: boardMobData.categories.filter((c) => c.id !== catId),
        });
      }
      message.success('Category deleted');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete category');
      throw err;
    }
  };

  const handleUpdateCategory = async (
    catId: number,
    data: { name: string; monthly_budget?: number; starting_balance?: number }
  ) => {
    try {
      await updateCategory(catId, data);
      message.success('Category updated');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      const anyErr = err as {
        response?: {
          data?: {
            monthly_budget?: string | string[];
            starting_balance?: string | string[];
            non_field_errors?: string[];
          };
        };
      };
      const budgetErr = anyErr.response?.data?.monthly_budget;
      const startErr = anyErr.response?.data?.starting_balance;
      if (budgetErr) {
        message.error(Array.isArray(budgetErr) ? budgetErr[0] : budgetErr);
      } else if (startErr) {
        message.error(Array.isArray(startErr) ? startErr[0] : startErr);
      } else {
        message.error('Failed to update category');
      }
      await loadMobData();
    }
  };

  const downloadSampleCsv = () => {
    const sampleContent =
      'mob_date,trx_date,category,name,amount,note\n' +
      '2026-10,2026-10-01,Groceries,Supermarket,-150000,Weekly groceries\n' +
      '2026-10,2026-10-02,Salary,Monthly Paycheck,10000000,October Salary\n' +
      '2026-10,2026-10-03,Groceries,Refund,20000,Returned damaged item\n' +
      '2026-10,2026-10-04,Utilities,Electric Bill,-350000,PLN electricity\n';
    const blob = new Blob([sampleContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'sample_transactions.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    message.success('Downloaded sample CSV template');
  };

  const handleExportBoardCsv = async () => {
    if (!selectedBoardId) {
      message.warning('Please select a board before exporting');
      return;
    }
    setExportLoading(true);
    const hide = message.loading('Exporting transactions...', 0);
    try {
      const blob = await exportBoardCsv(selectedBoardId);
      const currentBoard = boards.find((b) => b.id === selectedBoardId);
      const boardSlug = (currentBoard?.name || 'board')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_');
      const filename = `${boardSlug}_transactions.csv`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      message.success('Transactions exported successfully');
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to export transactions');
    } finally {
      hide();
      setExportLoading(false);
    }
  };

  const handleImportBoardCsv = async (file: File) => {
    if (!selectedBoardId) {
      message.warning('Please select a board before importing');
      return;
    }
    setImportLoading(true);
    try {
      const res = await importBoardCsv(selectedBoardId, file);
      message.success(res.message || `Successfully imported ${res.count} transactions!`);
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      const anyErr = err as { response?: { data?: { error?: string; details?: string[] } } };
      const errorMsg = anyErr.response?.data?.error || 'Failed to import CSV';
      const details = anyErr.response?.data?.details;
      if (details && details.length > 0) {
        message.error(`${errorMsg}: ${details.slice(0, 3).join('; ')}`);
      } else {
        message.error(errorMsg);
      }
    } finally {
      setImportLoading(false);
    }
  };

  const handleReorderCategories = async (categoryIds: number[]) => {
    if (boardMobData) {
      const catMap = new Map(boardMobData.categories.map((c) => [c.id, c]));
      const reordered = categoryIds
        .map((id) => catMap.get(id))
        .filter((c): c is typeof boardMobData.categories[0] => !!c);
      setBoardMobData({
        ...boardMobData,
        categories: reordered,
      });
    }

    try {
      await reorderCategories(categoryIds);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to save category order');
      await loadMobData();
    }
  };

  const handleDeleteTransaction = async (txId: number) => {
    try {
      await deleteTransaction(txId);
      message.success('Transaction deleted');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete transaction');
    }
  };

  // Kanban interactive actions
  const handleOpenEditCategory = (cat: Category) => {
    setEditingCategory(cat);
  };

  const handleSaveCategoryModal = async (values: {
    name: string;
    monthly_budget?: number;
    starting_balance?: number;
  }) => {
    if (!editingCategory) return;
    const trimmedName = values.name.trim();
    if (!trimmedName) return;
    try {
      setEditCategorySubmitting(true);
      await handleUpdateCategory(editingCategory.id, {
        name: trimmedName,
        monthly_budget: values.monthly_budget,
        starting_balance: values.starting_balance,
      });
      setEditingCategory(null);
    } finally {
      setEditCategorySubmitting(false);
    }
  };

  const handleDeleteCategoryModal = async () => {
    if (!editingCategory) return;
    try {
      setDeleteCategorySubmitting(true);
      await handleDeleteCategory(editingCategory.id);
      setEditingCategory(null);
    } finally {
      setDeleteCategorySubmitting(false);
    }
  };

  const handleOpenAddForm = (categoryId: number) => {
    setEditingTx(null);
    setActiveForm({
      categoryId,
      date: dayjs().format('YYYY-MM-DD'),
      type: 'expense',
      name: formBuffer.name,
      amount: formBuffer.amount,
      is_paid: true,
      note: formBuffer.note,
    });
  };

  const handleCancelForm = () => {
    setActiveForm(null);
  };

  const handleSubmitForm = async () => {
    const curForm = activeFormRef.current;
    if (!curForm) return;
    const trimmedName = curForm.name.trim();
    if (!trimmedName || curForm.amount === null || curForm.amount <= 0) {
      return;
    }
    try {
      setSubmitting(true);
      await handleAddTransaction(
        curForm.categoryId,
        curForm.date,
        trimmedName,
        curForm.amount,
        curForm.note.trim(),
        curForm.type,
        curForm.is_paid
      );
      setActiveForm(null);
      setFormBuffer({ name: '', amount: null, note: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (tx: Transaction, categoryId: number) => {
    setActiveForm(null);
    setEditingTx({
      id: tx.id,
      categoryId,
      date: tx.date,
      type: 'expense',
      name: tx.name,
      amount: Math.abs(parseFloat(tx.amount)),
      is_paid: tx.is_paid !== false,
      note: tx.note || '',
    });
  };

  const handleSubmitEdit = async () => {
    const curEdit = editingTxRef.current;
    if (!curEdit) return;
    const trimmedName = curEdit.name.trim();
    if (!trimmedName || curEdit.amount === null || curEdit.amount <= 0) {
      return;
    }
    try {
      setSubmittingEdit(true);
      await handleEditTransaction(curEdit.id, {
        name: trimmedName,
        amount: curEdit.amount,
        is_paid: curEdit.is_paid,
        note: curEdit.note.trim(),
        type: curEdit.type,
      });
      setEditingTx(null);
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleCopyTransaction = (categoryId: number, tx: Transaction) => {
    setActiveForm({
      categoryId,
      date: tx.date,
      type: 'expense',
      name: tx.name,
      amount: Math.abs(parseFloat(tx.amount)),
      is_paid: tx.is_paid !== false,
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

    const currentCats = boardMobData?.categories || [];
    const fromIndex = currentCats.findIndex((c) => c.id === sourceCatId);
    const toIndex = currentCats.findIndex((c) => c.id === targetCatId);

    if (fromIndex !== -1 && toIndex !== -1) {
      const newCats = [...currentCats];
      const [moved] = newCats.splice(fromIndex, 1);
      newCats.splice(toIndex, 0, moved);
      const reorderedIds = newCats.map((c) => c.id);
      await handleReorderCategories(reorderedIds);
    }

    setDraggedCatId(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Main Kanban Content Area */}
      <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
        {/* Navigation & Controls Section */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) {
              await handleImportBoardCsv(file);
              e.target.value = '';
            }
          }}
        />

        <Card
          size="small"
          style={{ marginBottom: isMobile ? 8 : 16 }}
          styles={{
            body: {
              padding: isMobile ? '6px 10px' : '12px 16px',
            },
          }}
        >
          {isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
              {/* Mobile Row 1: Board Selector + Add + Edit + More (Import/Export) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                <Select
                  size="small"
                  style={{ flex: 1, minWidth: 0 }}
                  value={selectedBoardId}
                  onChange={(val) => setSelectedBoardId(val)}
                  placeholder="Select board"
                  options={boards.map((b) => ({
                    label: b.name,
                    value: b.id,
                  }))}
                />
                <Tooltip title="Create new board">
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => setIsCreateBoardModalOpen(true)}
                  />
                </Tooltip>
                <Tooltip title="Edit board settings">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    disabled={!selectedBoardId}
                    onClick={handleOpenEditBoard}
                  />
                </Tooltip>
                <Dropdown
                  menu={{
                    items: [
                      {
                        key: 'import-csv',
                        icon: <UploadOutlined />,
                        label: 'Import CSV',
                        disabled: !selectedBoardId || importLoading,
                        onClick: () => fileInputRef.current?.click(),
                      },
                      {
                        key: 'download-sample',
                        icon: <DownloadOutlined />,
                        label: 'Download Sample CSV',
                        onClick: downloadSampleCsv,
                      },
                      {
                        key: 'export-transactions',
                        icon: <DownloadOutlined />,
                        label: 'Export All Transactions',
                        disabled: !selectedBoardId || exportLoading,
                        onClick: handleExportBoardCsv,
                      },
                    ],
                  }}
                  placement="bottomRight"
                >
                  <Button size="small" icon={<EllipsisOutlined />} aria-label="More options" />
                </Dropdown>
              </div>

              {/* Mobile Row 2: MOB Navigator */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                <Button
                  size="small"
                  icon={<LeftOutlined />}
                  onClick={handlePrevMob}
                  aria-label="Previous Month"
                />
                <DatePicker
                  size="small"
                  picker="month"
                  value={dayjs(selectedMob, 'YYYY-MM')}
                  onChange={(date) => {
                    if (date) {
                      setSelectedMob(date.format('YYYY-MM'));
                    }
                  }}
                  format="YYYY MMM"
                  allowClear={false}
                  style={{ flex: 1, minWidth: 0, textAlign: 'center' }}
                />
                <Button
                  size="small"
                  icon={<RightOutlined />}
                  onClick={handleNextMob}
                  aria-label="Next Month"
                />
                <Button
                  size="small"
                  disabled={selectedMob === dayjs().format('YYYY-MM')}
                  onClick={() => setSelectedMob(dayjs().format('YYYY-MM'))}
                >
                  Current
                </Button>
              </div>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 16,
                width: '100%',
              }}
            >
              {/* Left Controls: Board Selector & MOB Navigator */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <Space size={8} align="center">
                  <Text strong style={{ fontSize: 13 }}>
                    Board:
                  </Text>
                  <Select
                    style={{ minWidth: 160 }}
                    value={selectedBoardId}
                    onChange={(val) => setSelectedBoardId(val)}
                    placeholder="Select board"
                    options={boards.map((b) => ({
                      label: b.name,
                      value: b.id,
                    }))}
                  />
                  <Tooltip title="Create new board">
                    <Button
                      icon={<PlusOutlined />}
                      onClick={() => setIsCreateBoardModalOpen(true)}
                    />
                  </Tooltip>
                  <Tooltip title="Edit board settings">
                    <Button
                      icon={<EditOutlined />}
                      disabled={!selectedBoardId}
                      onClick={handleOpenEditBoard}
                    />
                  </Tooltip>
                </Space>

                <div
                  style={{
                    width: 1,
                    height: 24,
                    background: isDarkMode ? '#303030' : '#e8e8e8',
                  }}
                />

                <Space size={6} align="center">
                  <Text strong style={{ fontSize: 13 }}>
                    MOB:
                  </Text>
                  <Button
                    size="middle"
                    icon={<LeftOutlined />}
                    onClick={handlePrevMob}
                    aria-label="Previous Month"
                  />
                  <DatePicker
                    picker="month"
                    value={dayjs(selectedMob, 'YYYY-MM')}
                    onChange={(date) => {
                      if (date) {
                        setSelectedMob(date.format('YYYY-MM'));
                      }
                    }}
                    format="YYYY MMM"
                    allowClear={false}
                    style={{ width: 130, textAlign: 'center' }}
                  />
                  <Button
                    size="middle"
                    icon={<RightOutlined />}
                    onClick={handleNextMob}
                    aria-label="Next Month"
                  />
                  <Button
                    size="middle"
                    disabled={selectedMob === dayjs().format('YYYY-MM')}
                    onClick={() => setSelectedMob(dayjs().format('YYYY-MM'))}
                  >
                    Current
                  </Button>
                </Space>
              </div>

              {/* Right Controls: Import/Export */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <Space.Compact>
                  <Button
                    icon={<UploadOutlined />}
                    loading={importLoading}
                    disabled={!selectedBoardId}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Import
                  </Button>
                  <Dropdown
                    menu={{
                      items: [
                        {
                          key: 'download-sample',
                          icon: <DownloadOutlined />,
                          label: 'Download Sample CSV',
                          onClick: downloadSampleCsv,
                        },
                        {
                          key: 'export-transactions',
                          icon: <DownloadOutlined />,
                          label: 'Export All Transactions',
                          disabled: !selectedBoardId || exportLoading,
                          onClick: handleExportBoardCsv,
                        },
                      ],
                    }}
                    placement="bottomRight"
                  >
                    <Button icon={<EllipsisOutlined />} aria-label="More import options" />
                  </Dropdown>
                </Space.Compact>
              </div>
            </div>
          )}
        </Card>
        {loading && !boardMobData ? (
          <div style={{ textAlign: 'center', padding: 50 }}>
            <Spin size="large" />
          </div>
        ) : boardMobData ? (
          <>
            <StatsBanner
              stats={boardMobData.stats}
              categories={boardMobData.categories}
              onUpdateMobIncome={handleUpdateMobIncome}
            />

            {isMobile ? (
              categories.length === 0 ? (
                <Button
                  type="dashed"
                  style={{
                    width: '100%',
                    height: 160,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  onClick={() => setIsCreateCatModalOpen(true)}
                  icon={<PlusOutlined />}
                >
                  Add Category
                </Button>
              ) : activeCategory ? (
                <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
                  {/* Mobile Category Switcher Tab / Pill Bar */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      marginBottom: 8,
                      width: '100%',
                      position: 'sticky',
                      top: 0,
                      zIndex: 5,
                      background: token.colorBgLayout,
                      padding: '4px 0',
                    }}
                  >
                    <Button
                      size="small"
                      icon={<LeftOutlined />}
                      disabled={currentCatIndex <= 0}
                      onClick={handlePrevCategory}
                      aria-label="Previous Category"
                    />
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflowX: 'auto',
                        whiteSpace: 'nowrap',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '2px 0',
                        scrollbarWidth: 'none',
                      }}
                    >
                      {categories.map((cat) => {
                        const isSelected = cat.id === activeCatId;
                        return (
                          <Button
                            key={cat.id}
                            ref={isSelected ? (el) => { activeTabRef.current = el; } : undefined}
                            size="small"
                            type={isSelected ? 'primary' : 'default'}
                            onClick={() => setSelectedCategoryId(cat.id)}
                            style={{
                              borderRadius: 16,
                              fontWeight: isSelected ? 600 : 400,
                              fontSize: 12,
                              flexShrink: 0,
                            }}
                          >
                            {cat.name}
                          </Button>
                        );
                      })}
                      <Button
                        size="small"
                        type="dashed"
                        icon={<PlusOutlined />}
                        onClick={() => setIsCreateCatModalOpen(true)}
                        style={{
                          borderRadius: 16,
                          fontSize: 12,
                          flexShrink: 0,
                        }}
                      >
                        Add
                      </Button>
                    </div>
                    <Button
                      size="small"
                      icon={<RightOutlined />}
                      disabled={currentCatIndex >= categories.length - 1}
                      onClick={handleNextCategory}
                      aria-label="Next Category"
                    />
                  </div>

                  {/* Single Mobile Column with Touch Swipe Navigation */}
                  <div
                    ref={boardRef}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    style={{ width: '100%' }}
                  >
                    <CategoryColumn
                      key={activeCategory.id}
                      category={activeCategory}
                      columnHeight={columnHeight}
                      isCatDragged={false}
                      isCatDropTarget={false}
                      isMobile={true}
                      activeForm={activeForm}
                      editingTx={editingTx}
                      activeCardRef={activeCardRef}
                      submittingForm={submitting}
                      submittingEdit={submittingEdit}
                      onCategoryDragStart={handleCategoryDragStart}
                      onCategoryDragEnd={handleCategoryDragEnd}
                      onCategoryDragOver={handleCategoryDragOver}
                      onCategoryDragLeave={handleCategoryDragLeave}
                      onCategoryDrop={handleCategoryDrop}
                      onOpenEditCategory={handleOpenEditCategory}
                      onOpenAddForm={handleOpenAddForm}
                      onStartEditTx={handleStartEdit}
                      onCopyTx={handleCopyTransaction}
                      onDeleteTx={handleDeleteTransaction}
                      onTogglePaid={handleTogglePaid}
                      onActiveFormFieldChange={handleActiveFormFieldChange}
                      onEditingTxFieldChange={handleEditingTxFieldChange}
                      onSubmitForm={handleSubmitForm}
                      onCancelForm={handleCancelForm}
                      onSubmitEdit={handleSubmitEdit}
                      onCancelEdit={() => setEditingTx(null)}
                    />
                  </div>
                </div>
              ) : null
            ) : (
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
                {boardMobData.categories.map((category) => {
                  const isCatDragged = draggedCatId === category.id;
                  const isCatDropTarget = dragOverCatId === category.id;

                  return (
                    <CategoryColumn
                      key={category.id}
                      category={category}
                      columnHeight={columnHeight}
                      isCatDragged={isCatDragged}
                      isCatDropTarget={isCatDropTarget}
                      isMobile={false}
                      activeForm={activeForm}
                      editingTx={editingTx}
                      activeCardRef={activeCardRef}
                      submittingForm={submitting}
                      submittingEdit={submittingEdit}
                      onCategoryDragStart={handleCategoryDragStart}
                      onCategoryDragEnd={handleCategoryDragEnd}
                      onCategoryDragOver={handleCategoryDragOver}
                      onCategoryDragLeave={handleCategoryDragLeave}
                      onCategoryDrop={handleCategoryDrop}
                      onOpenEditCategory={handleOpenEditCategory}
                      onOpenAddForm={handleOpenAddForm}
                      onStartEditTx={handleStartEdit}
                      onCopyTx={handleCopyTransaction}
                      onDeleteTx={handleDeleteTransaction}
                      onTogglePaid={handleTogglePaid}
                      onActiveFormFieldChange={handleActiveFormFieldChange}
                      onEditingTxFieldChange={handleEditingTxFieldChange}
                      onSubmitForm={handleSubmitForm}
                      onCancelForm={handleCancelForm}
                      onSubmitEdit={handleSubmitEdit}
                      onCancelEdit={() => setEditingTx(null)}
                    />
                  );
                })}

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
                  onClick={() => setIsCreateCatModalOpen(true)}
                  icon={<PlusOutlined />}
                >
                  Add Category
                </Button>
              </div>
            )}
          </>
        ) : (
          <div style={{ textAlign: 'center', padding: 50 }}>
            <Text type="secondary">No board selected. Please create or select a board.</Text>
          </div>
        )}
      </Content>

      {/* Modal: Edit Category */}
      <EditCategoryModal
        open={!!editingCategory}
        initialData={editingCategory}
        confirmLoading={editCategorySubmitting}
        deleteLoading={deleteCategorySubmitting}
        unallocatedIncome={unallocatedIncome}
        onCancel={() => {
          if (editCategorySubmitting || deleteCategorySubmitting) return;
          setEditingCategory(null);
        }}
        onFinish={handleSaveCategoryModal}
        onDelete={handleDeleteCategoryModal}
      />

      {/* Modal: Create Board */}
      <CreateBoardModal
        open={isCreateBoardModalOpen}
        confirmLoading={createBoardSubmitting}
        onCancel={() => {
          if (createBoardSubmitting) return;
          setIsCreateBoardModalOpen(false);
        }}
        onFinish={handleCreateBoard}
      />

      {/* Modal: Edit Board */}
      <EditBoardModal
        open={isEditBoardModalOpen}
        initialData={currentBoard}
        confirmLoading={editBoardSubmitting}
        deleteLoading={deleteBoardLoading}
        onCancel={() => {
          if (editBoardSubmitting || deleteBoardLoading) return;
          setIsEditBoardModalOpen(false);
        }}
        onFinish={handleEditBoard}
        onDelete={handleDeleteBoard}
      />

      {/* Modal: Create Category */}
      <CreateCategoryModal
        open={isCreateCatModalOpen}
        confirmLoading={createCategorySubmitting}
        unallocatedIncome={unallocatedIncome}
        onCancel={() => {
          if (createCategorySubmitting) return;
          setIsCreateCatModalOpen(false);
        }}
        onFinish={handleCreateCategory}
      />

      {/* Modal: Prompt to create missing MOB */}
      <Modal
        title={`Month ${missingMobPrompt?.mob} Not Found`}
        open={!!missingMobPrompt}
        onCancel={() => {
          if (creatingMissingMob) return;
          setMissingMobPrompt(null);
        }}
        maskClosable={!creatingMissingMob}
        closable={!creatingMissingMob}
        footer={[
          <Button
            key="cancel"
            disabled={creatingMissingMob}
            onClick={() => setMissingMobPrompt(null)}
          >
            No, Cancel
          </Button>,
          <Button
            key="create"
            type="primary"
            loading={creatingMissingMob}
            onClick={handleConfirmCreateMissingMob}
          >
            Yes, Create Month
          </Button>,
        ]}
      >
        <Space direction="vertical" size={12}>
          <Text>
            The Month-of-Book <Text strong>{missingMobPrompt?.mob}</Text> does not
            exist in this board yet.
          </Text>
          <Text type="secondary" style={{ fontSize: 13 }}>
            Would you like to initialize this month now? Categories will be copied from your most
            recent month.
          </Text>
        </Space>
      </Modal>
    </div>
  );
};

export default Kanban;
