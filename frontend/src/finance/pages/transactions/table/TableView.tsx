import React, { useMemo, useState } from 'react';
import type { BoardMobData, Category } from '../../../types';
import { reorderCategories } from '../../../api';
import { getLastCategoryId, rememberCategory } from '../../../utils/transactionsLocation';
import type { FeedbackApi } from '../../../hooks/useFeedback';
import { CategoryPane } from './CategoryPane';
import { MobileTransactionList } from './MobileTransactionList';
import { TransactionTable } from './TransactionTable';
import { useTransactionMutations } from './useTransactionMutations';
import { useNameSuggestions } from './useNameSuggestions';

interface TableViewProps {
  boardMobData: BoardMobData;
  setBoardMobData: React.Dispatch<React.SetStateAction<BoardMobData | null>>;
  reload: () => Promise<void>;
  message: FeedbackApi;
  isMobile: boolean;
  onAddCategory: () => void;
  onEditCategory: (category: Category) => void;
}

/**
 * Table of a month with the Category Pane: the pane left of the spreadsheet grid on desktop; on mobile a
 * collapsed pane above a compact list with an edit drawer. The category filter is shared: clicking a category
 * in the pane filters the table to it. Mount with a board/month `key` so the filter resets; on mobile it starts
 * from the category last filtered to on this board (remembered per device). Memoized (pass stable callbacks) so
 * switching months does not re-render the outgoing month while the next one loads.
 */
export const TableView = React.memo<TableViewProps>(function TableView({
  boardMobData,
  setBoardMobData,
  reload,
  message,
  isMobile,
  onAddCategory,
  onEditCategory,
}) {
  const mutations = useTransactionMutations(boardMobData, setBoardMobData, reload, message);
  const boardId = boardMobData.board.id;
  const { suggestions, remember } = useNameSuggestions(boardId);
  const [selectedFilter, setSelectedFilter] = useState<number[]>(() => {
    const last = isMobile ? getLastCategoryId(boardId) : null;
    return last === null ? [] : [last];
  });
  const setCategoryFilter = (next: number[]) => {
    setSelectedFilter(next);
    if (isMobile) rememberCategory(boardId, next.length === 1 ? next[0] : null);
  };
  // Ids of categories no longer shown (deleted) are dropped; the same array is kept otherwise, since a new one
  // re-orders the grid
  const categories = boardMobData.categories;
  const categoryFilter = useMemo(() => {
    const shown = selectedFilter.filter((id) => categories.some((c) => c.id === id));
    return shown.length === selectedFilter.length ? selectedFilter : shown;
  }, [selectedFilter, categories]);

  // Clicking the only filtered category clears the filter; Ctrl/Cmd-click toggles one category in the filter
  const selectCategory = (categoryId: number, additive: boolean) => {
    if (additive) {
      setCategoryFilter(
        categoryFilter.includes(categoryId)
          ? categoryFilter.filter((id) => id !== categoryId)
          : [...categoryFilter, categoryId],
      );
      return;
    }
    setCategoryFilter(categoryFilter.length === 1 && categoryFilter[0] === categoryId ? [] : [categoryId]);
  };

  // Optimistic reorder; reload from the server if saving fails
  const handleReorder = async (categoryIds: number[]) => {
    setBoardMobData((data) => {
      if (!data) return data;
      const byId = new Map(data.categories.map((c) => [c.id, c]));
      return { ...data, categories: categoryIds.map((id) => byId.get(id)).filter((c): c is Category => !!c) };
    });
    try {
      await reorderCategories(categoryIds);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to save category order');
      await reload();
    }
  };

  const pane = (
    <CategoryPane
      categories={categories}
      isMobile={isMobile}
      selectedIds={categoryFilter}
      onSelectCategory={selectCategory}
      onReorder={(ids) => void handleReorder(ids)}
      onAddCategory={onAddCategory}
      onEditCategory={onEditCategory}
    />
  );
  if (isMobile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {pane}
        <MobileTransactionList
          boardMobData={boardMobData}
          mutations={mutations}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={setCategoryFilter}
          onAddCategory={onAddCategory}
          onEditCategory={onEditCategory}
          suggestions={suggestions}
          onRowCreated={remember}
        />
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      {pane}
      <div style={{ flex: 1, minWidth: 0 }}>
        <TransactionTable
          boardMobData={boardMobData}
          mutations={mutations}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={setCategoryFilter}
          suggestions={suggestions}
          onRowCreated={remember}
        />
      </div>
    </div>
  );
});
