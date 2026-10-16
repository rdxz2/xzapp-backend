import React, { useRef, useState } from 'react';
import { Layout, Typography, Button, Spin, theme as antdTheme, Grid } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { Board, Category } from '../types';
import {
  createBoard,
  updateBoard,
  deleteBoard,
  updateMobIncome,
  createCategory,
  updateCategory,
  deleteCategory,
  reorderCategories,
} from '../api';
import { StatsBanner } from './kanban/StatsBanner';
import { CategoryColumn } from './kanban/CategoryColumn';
import { EditCategoryModal } from './kanban/EditCategoryModal';
import { CreateCategoryModal } from './kanban/CreateCategoryModal';
import { CreateBoardModal } from './kanban/CreateBoardModal';
import { EditBoardModal } from './kanban/EditBoardModal';
import { MissingMobModal } from './kanban/MissingMobModal';
import { KanbanToolbar } from './kanban/KanbanToolbar';
import { MobileCategoryView } from './kanban/MobileCategoryView';
import { useColumnHeight } from './kanban/useColumnHeight';
import { useMobData } from './kanban/useMobData';
import { useTransactionForms } from './kanban/useTransactionForms';
import { useCategoryDrag } from './kanban/useCategoryDrag';
import { useFeedback } from '../hooks/useFeedback';
import { firstFieldError } from '../utils/apiError';

const { Content } = Layout;
const { Text } = Typography;
const { useBreakpoint } = Grid;

type BoardFormValues = { name: string; income?: number; monthly_budget?: number };
type CategoryFormValues = { name: string; monthly_budget?: number; starting_balance?: number };

export interface KanbanProps {
  boards: Board[];
  selectedBoardId: number | null;
  setSelectedBoardId: (id: number | null) => void;
  selectedMob: string;
  setSelectedMob: (mob: string | ((prev: string) => string)) => void;
  onBoardsChange: () => Promise<void>;
}

export const Kanban: React.FC<KanbanProps> = ({
  boards,
  selectedBoardId,
  setSelectedBoardId,
  selectedMob,
  setSelectedMob,
  onBoardsChange,
}) => {
  const message = useFeedback();
  const { token } = antdTheme.useToken();
  const isMobile = useBreakpoint().md === false;
  const currentBoard = boards.find((b) => b.id === selectedBoardId);

  const {
    boardMobData,
    setBoardMobData,
    loading,
    reload,
    missingMobPrompt,
    dismissMissingMobPrompt,
    creatingMissingMob,
    confirmCreateMissingMob,
  } = useMobData(selectedBoardId, selectedMob, message);
  const categories = boardMobData?.categories || [];

  const { columnProps } = useTransactionForms(reload, message);

  const boardRef = useRef<HTMLDivElement | null>(null);
  const columnHeight = useColumnHeight(boardRef, isMobile, categories);

  // Modal states
  const [isCreateBoardModalOpen, setIsCreateBoardModalOpen] = useState(false);
  const [createBoardSubmitting, setCreateBoardSubmitting] = useState(false);
  const [isEditBoardModalOpen, setIsEditBoardModalOpen] = useState(false);
  const [editBoardSubmitting, setEditBoardSubmitting] = useState(false);
  const [deleteBoardLoading, setDeleteBoardLoading] = useState(false);
  const [isCreateCatModalOpen, setIsCreateCatModalOpen] = useState(false);
  const [createCategorySubmitting, setCreateCategorySubmitting] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCategorySubmitting, setEditCategorySubmitting] = useState(false);
  const [deleteCategorySubmitting, setDeleteCategorySubmitting] = useState(false);

  // Income not yet assigned to category budgets (shown in category modals)
  const totalMobIncome = boardMobData
    ? Number(boardMobData.stats.defined_income ?? boardMobData.stats.total_income)
    : 0;
  const totalAllocatedBudget = categories.reduce((sum, cat) => sum + (Number(cat.monthly_budget) || 0), 0);
  const unallocatedIncome = totalMobIncome - totalAllocatedBudget;

  // Board handlers
  const handleCreateBoard = async (values: BoardFormValues) => {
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

  const handleEditBoard = async (values: BoardFormValues) => {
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
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update board');
    } finally {
      setEditBoardSubmitting(false);
    }
  };

  const handleDeleteBoard = async () => {
    if (!selectedBoardId) return;
    try {
      setDeleteBoardLoading(true);
      await deleteBoard(selectedBoardId);
      message.success(`Board "${currentBoard?.name || ''}" deleted!`);
      setIsEditBoardModalOpen(false);

      const remainingBoards = boards.filter((b) => b.id !== selectedBoardId);
      await onBoardsChange();
      if (remainingBoards.length > 0) {
        setSelectedBoardId(remainingBoards[0].id);
      } else {
        setSelectedBoardId(null);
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
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error(firstFieldError(err, ['income'], 'Failed to update month income'));
    }
  };

  // Category handlers
  const handleCreateCategory = async (values: CategoryFormValues & { monthly_budget: number }) => {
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
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error(firstFieldError(err, ['monthly_budget', 'starting_balance'], 'Failed to create category'));
    } finally {
      setCreateCategorySubmitting(false);
    }
  };

  // Errors are reported and the modal still closes (data is reloaded either way)
  const handleSaveCategoryModal = async (values: CategoryFormValues) => {
    if (!editingCategory) return;
    const name = values.name.trim();
    if (!name) return;
    try {
      setEditCategorySubmitting(true);
      await updateCategory(editingCategory.id, {
        name,
        monthly_budget: values.monthly_budget,
        starting_balance: values.starting_balance,
      });
      message.success('Category updated');
    } catch (err: unknown) {
      console.error(err);
      message.error(firstFieldError(err, ['monthly_budget', 'starting_balance'], 'Failed to update category'));
    } finally {
      await reload();
      setEditingCategory(null);
      setEditCategorySubmitting(false);
    }
  };

  // On failure the modal stays open
  const handleDeleteCategoryModal = async () => {
    if (!editingCategory || !boardMobData) return;
    const catId = editingCategory.id;
    try {
      setDeleteCategorySubmitting(true);
      await deleteCategory(catId);
      setBoardMobData({ ...boardMobData, categories: boardMobData.categories.filter((c) => c.id !== catId) });
      message.success('Category deleted');
      setEditingCategory(null);
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete category');
    } finally {
      setDeleteCategorySubmitting(false);
    }
  };

  // Optimistic reorder; reload from server if saving fails
  const handleReorderCategories = async (categoryIds: number[]) => {
    if (boardMobData) {
      const catMap = new Map(boardMobData.categories.map((c) => [c.id, c]));
      const reordered = categoryIds.map((id) => catMap.get(id)).filter((c): c is Category => !!c);
      setBoardMobData({ ...boardMobData, categories: reordered });
    }
    try {
      await reorderCategories(categoryIds);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to save category order');
      await reload();
    }
  };

  const { draggedCatId, dragOverCatId, dragHandlers } = useCategoryDrag(categories, handleReorderCategories);

  const renderColumn = (category: Category, mobile: boolean) => (
    <CategoryColumn
      key={category.id}
      category={category}
      columnHeight={columnHeight}
      isMobile={mobile}
      isCatDragged={!mobile && draggedCatId === category.id}
      isCatDropTarget={!mobile && dragOverCatId === category.id}
      onOpenEditCategory={setEditingCategory}
      {...dragHandlers}
      {...columnProps}
    />
  );

  const openCreateCategory = () => setIsCreateCatModalOpen(true);

  const renderBoard = () => {
    if (loading && !boardMobData) {
      return (
        <div style={{ textAlign: 'center', padding: 50 }}>
          <Spin size="large" />
        </div>
      );
    }
    if (!boardMobData) {
      return (
        <div style={{ textAlign: 'center', padding: 50 }}>
          <Text type="secondary">No board selected. Please create or select a board.</Text>
        </div>
      );
    }
    return (
      <>
        <StatsBanner
          stats={boardMobData.stats}
          categories={boardMobData.categories}
          onUpdateMobIncome={handleUpdateMobIncome}
        />

        {isMobile ? (
          <MobileCategoryView
            categories={categories}
            boardRef={boardRef}
            onAddCategory={openCreateCategory}
            renderColumn={(cat) => renderColumn(cat, true)}
          />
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
            {categories.map((cat) => renderColumn(cat, false))}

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
              onClick={openCreateCategory}
              icon={<PlusOutlined />}
            >
              Add Category
            </Button>
          </div>
        )}
      </>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
        <KanbanToolbar
          boards={boards}
          selectedBoardId={selectedBoardId}
          setSelectedBoardId={setSelectedBoardId}
          selectedMob={selectedMob}
          setSelectedMob={setSelectedMob}
          isMobile={isMobile}
          message={message}
          onCreateBoard={() => setIsCreateBoardModalOpen(true)}
          onEditBoard={() => setIsEditBoardModalOpen(true)}
          onImported={reload}
        />
        {renderBoard()}
      </Content>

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

      <CreateBoardModal
        open={isCreateBoardModalOpen}
        confirmLoading={createBoardSubmitting}
        onCancel={() => {
          if (createBoardSubmitting) return;
          setIsCreateBoardModalOpen(false);
        }}
        onFinish={handleCreateBoard}
      />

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

      <MissingMobModal
        mob={missingMobPrompt?.mob ?? null}
        creating={creatingMissingMob}
        onCancel={dismissMissingMobPrompt}
        onConfirm={confirmCreateMissingMob}
      />
    </div>
  );
};

export default Kanban;
