import React, { useRef } from 'react';
import { Button, theme as antdTheme } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { DndContext, closestCenter } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers';
import type { BoardMobData, Category } from '../../../types';
import { reorderCategories } from '../../../api';
import type { FeedbackApi } from '../../../hooks/useFeedback';
import { CATEGORY_COLUMN_WIDTH, CategoryColumn } from './CategoryColumn';
import { MobileCategoryView } from './MobileCategoryView';
import { useColumnHeight } from '../useColumnHeight';
import { useTransactionForms } from './useTransactionForms';
import { useCategoryDrag } from './useCategoryDrag';

interface KanbanBoardProps {
  boardMobData: BoardMobData;
  setBoardMobData: (data: BoardMobData) => void;
  reload: () => Promise<void>;
  message: FeedbackApi;
  isMobile: boolean;
  onOpenEditCategory: (category: Category) => void;
  onAddCategory: () => void;
}

/** Kanban view of a month: one column per category (side by side on desktop, one at a time on mobile). */
export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  boardMobData,
  setBoardMobData,
  reload,
  message,
  isMobile,
  onOpenEditCategory,
  onAddCategory,
}) => {
  const { token } = antdTheme.useToken();
  const categories = boardMobData.categories;

  const { columnProps } = useTransactionForms(reload, message, boardMobData.mob_id);

  const boardRef = useRef<HTMLDivElement | null>(null);
  const columnHeight = useColumnHeight(boardRef, isMobile, categories);

  // Optimistic reorder; reload from server if saving fails
  const handleReorderCategories = async (categoryIds: number[]) => {
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const reordered = categoryIds.map((id) => catMap.get(id)).filter((c): c is Category => !!c);
    setBoardMobData({ ...boardMobData, categories: reordered });
    try {
      await reorderCategories(categoryIds);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to save category order');
      await reload();
    }
  };

  const { draggedCatId, dndContextProps } = useCategoryDrag(categories, handleReorderCategories);

  const renderColumn = (category: Category, mobile: boolean) => (
    <CategoryColumn
      key={category.id}
      category={category}
      columnHeight={columnHeight}
      isMobile={mobile}
      isCatDragged={!mobile && draggedCatId === category.id}
      onOpenEditCategory={onOpenEditCategory}
      allocatedTotal={Number(boardMobData.stats.allocated ?? 0)}
      {...columnProps}
    />
  );

  if (isMobile) {
    return (
      <MobileCategoryView
        key={boardMobData.board.id}
        boardId={boardMobData.board.id}
        categories={categories}
        boardRef={boardRef}
        onAddCategory={onAddCategory}
        renderColumn={(cat) => renderColumn(cat, true)}
      />
    );
  }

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
      <DndContext collisionDetection={closestCenter} modifiers={[restrictToHorizontalAxis]} {...dndContextProps}>
        <SortableContext items={categories.map((c) => c.id)} strategy={horizontalListSortingStrategy}>
          {categories.map((cat) => renderColumn(cat, false))}
        </SortableContext>
      </DndContext>

      <div style={{ width: CATEGORY_COLUMN_WIDTH, flexShrink: 0 }}>
        <Button type="dashed" block onClick={onAddCategory} icon={<PlusOutlined />}>
          Add Category
        </Button>
      </div>
    </div>
  );
};
