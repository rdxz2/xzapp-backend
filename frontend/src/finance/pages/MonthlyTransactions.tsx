import React, { useCallback, useState } from 'react';
import { ConfigProvider, Layout, Typography, Spin, Grid } from 'antd';
import type { Board, Category } from '../types';
import { createBoard, updateBoard, deleteBoard, createCategory, updateCategory, deleteCategory } from '../api';
import { EditCategoryModal, type CategoryFormValues } from './transactions/EditCategoryModal';
import { CreateCategoryModal } from './transactions/CreateCategoryModal';
import { CreateBoardModal } from './transactions/CreateBoardModal';
import { EditBoardModal } from './transactions/EditBoardModal';
import { MissingMobModal } from './transactions/MissingMobModal';
import { MonthReviewBanner } from './transactions/MonthReviewBanner';
import { MonthReviewModal } from './transactions/MonthReviewModal';
import { TransactionsToolbar } from './transactions/TransactionsToolbar';
import { useMobData } from './transactions/useMobData';
import { TableView } from './transactions/table/TableView';
import { useFeedback } from '../hooks/useFeedback';
import { firstFieldError } from '../utils/apiError';
import { currentMob, defaultMob } from '../utils/transactionsLocation';

const { Content } = Layout;
const { Text } = Typography;
const { useBreakpoint } = Grid;

// Trial: no bold anywhere on the page, including antd's own (table headers, modal, drawer and card titles)
const NO_BOLD_THEME = { token: { fontWeightStrong: 400 } };

type BoardFormValues = { name: string };

export interface MonthlyTransactionsProps {
  boards: Board[];
  selectedBoardId: number | null;
  setSelectedBoardId: (id: number | null) => void;
  selectedMob: string;
  setSelectedMob: (mob: string | ((prev: string) => string)) => void;
  /** Changes the month without adding a browser history entry (redirect away from a month that was not created). */
  replaceSelectedMob: (mob: string) => void;
  onBoardsChange: () => Promise<void>;
  /** Month whose review was asked for elsewhere (needs-attention page); opened once that month is on screen */
  reviewRequest: { boardId: number; mob: string } | null;
  onReviewRequestHandled: () => void;
  /** A month was reviewed or its planned rows settled (refreshes the needs-attention count) */
  onAttentionChanged: () => void;
}

/** Monthly Transactions page: toolbar and the selected month's transactions table. */
export const MonthlyTransactions: React.FC<MonthlyTransactionsProps> = ({
  boards,
  selectedBoardId,
  setSelectedBoardId,
  selectedMob,
  setSelectedMob,
  replaceSelectedMob,
  onBoardsChange,
  reviewRequest,
  onReviewRequestHandled,
  onAttentionChanged,
}) => {
  const message = useFeedback();
  const isMobile = useBreakpoint().md === false;
  const currentBoard = boards.find((b) => b.id === selectedBoardId);

  const {
    boardMobData,
    setBoardMobData,
    loading,
    reload,
    missingMobPrompt,
    missingMob,
    dismissMissingMobPrompt,
    creatingMissingMob,
    confirmCreateMissingMob,
  } = useMobData(selectedBoardId, selectedMob, message);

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

  // Stable, since the table is memoized
  const openCreateCategoryModal = useCallback(() => setIsCreateCatModalOpen(true), []);

  // Month-end review: opened from the banner, or asked for by the needs-attention page
  const [reviewOpen, setReviewOpen] = useState(false);
  const reviewRequested =
    !!reviewRequest &&
    boardMobData?.board.id === reviewRequest.boardId &&
    boardMobData.mob === reviewRequest.mob;
  const closeReview = () => {
    setReviewOpen(false);
    if (reviewRequest) onReviewRequestHandled();
  };
  const handleReviewChanged = async () => {
    await reload();
    onAttentionChanged();
  };

  // Board handlers
  const handleCreateBoard = async (values: BoardFormValues) => {
    try {
      setCreateBoardSubmitting(true);
      const newBoard = await createBoard({ name: values.name });
      message.success(`Board "${newBoard.name}" created!`);
      setIsCreateBoardModalOpen(false);
      await onBoardsChange();
      setSelectedBoardId(newBoard.id);
      // A new board starts at the current month, whichever month was open
      setSelectedMob(currentMob());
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
      const updated = await updateBoard(selectedBoardId, { name: values.name });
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

  // Category handlers
  const handleCreateCategory = async (values: CategoryFormValues) => {
    if (!boardMobData) return;
    const name = values.name.trim();
    try {
      setCreateCategorySubmitting(true);
      await createCategory({
        board: boardMobData.board.id,
        name,
        color: values.color,
        budget_mode: values.budget_mode ?? 'flow',
      });
      message.success(`Category "${name}" created!`);
      setIsCreateCatModalOpen(false);
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error(firstFieldError(err, ['name'], 'Failed to create category'));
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
      await updateCategory(editingCategory.id, { name, color: values.color, budget_mode: values.budget_mode });
      message.success('Category updated');
    } catch (err: unknown) {
      console.error(err);
      message.error(firstFieldError(err, ['name', 'budget_mode'], 'Failed to update category'));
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
      await deleteCategory(catId, boardMobData.mob);
      setBoardMobData({ ...boardMobData, categories: boardMobData.categories.filter((c) => c.id !== catId) });
      message.success('Category deleted');
      setEditingCategory(null);
      await reload();
    } catch (err: unknown) {
      console.error(err);
      message.error(firstFieldError(err, ['error'], 'Failed to delete category'));
    } finally {
      setDeleteCategorySubmitting(false);
    }
  };

  const renderBoard = () => {
    if (loading && !boardMobData) {
      return (
        <div style={{ textAlign: 'center', padding: 50 }}>
          <Spin size="large" />
        </div>
      );
    }
    if (!boardMobData && missingMob) {
      return (
        <div style={{ textAlign: 'center', padding: 50 }}>
          <Text type="secondary">This month hasn't been created yet.</Text>
        </div>
      );
    }
    if (!boardMobData) {
      return (
        <div style={{ textAlign: 'center', padding: 50 }}>
          <Text type="secondary">Select or create a board to start.</Text>
        </div>
      );
    }
    return (
      <>
        <MonthReviewBanner boardMobData={boardMobData} onOpen={() => setReviewOpen(true)} />
        <TableView
          key={`${boardMobData.board.id}:${boardMobData.mob}`}
          boardMobData={boardMobData}
          setBoardMobData={setBoardMobData}
          reload={reload}
          message={message}
          isMobile={isMobile}
          onAddCategory={openCreateCategoryModal}
          onEditCategory={setEditingCategory}
        />
        <MonthReviewModal
          open={reviewOpen || reviewRequested}
          boardMobData={boardMobData}
          message={message}
          onClose={closeReview}
          onChanged={handleReviewChanged}
        />
      </>
    );
  };

  return (
    <ConfigProvider theme={NO_BOLD_THEME}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
          <TransactionsToolbar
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
          mob={selectedMob}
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
          onCancel={() => {
            if (createCategorySubmitting) return;
            setIsCreateCatModalOpen(false);
          }}
          onFinish={handleCreateCategory}
        />

        <MissingMobModal
          mob={missingMobPrompt?.mob ?? null}
          creating={creatingMissingMob}
          onCancel={() => {
            // Go to the month shown when the URL names none: the board's last viewed month, else the current one
            const missing = missingMobPrompt?.mob;
            dismissMissingMobPrompt();
            const fallback = [defaultMob(selectedBoardId), currentMob()].find((mob) => mob !== missing);
            if (fallback) replaceSelectedMob(fallback);
          }}
          onConfirm={confirmCreateMissingMob}
        />
      </div>
    </ConfigProvider>
  );
};

export default MonthlyTransactions;
