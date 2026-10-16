import { useState } from 'react';
import type { Category } from '../../types';

/**
 * HTML5 drag-and-drop for reordering category columns (desktop only).
 * Calls onReorder with the full new list of category ids after a drop.
 */
export function useCategoryDrag(categories: Category[], onReorder: (categoryIds: number[]) => Promise<void>) {
  const [draggedCatId, setDraggedCatId] = useState<number | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<number | null>(null);

  const onCategoryDragStart = (e: React.DragEvent, categoryId: number) => {
    e.dataTransfer.setData('text/category-id', String(categoryId));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedCatId(categoryId);
  };

  const onCategoryDragEnd = () => {
    setDraggedCatId(null);
    setDragOverCatId(null);
  };

  const onCategoryDragOver = (e: React.DragEvent, targetCatId: number) => {
    if (!draggedCatId || draggedCatId === targetCatId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCatId !== targetCatId) {
      setDragOverCatId(targetCatId);
    }
  };

  const onCategoryDragLeave = (e: React.DragEvent, targetCatId: number) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverCatId === targetCatId) {
      setDragOverCatId(null);
    }
  };

  const onCategoryDrop = async (e: React.DragEvent, targetCatId: number) => {
    e.preventDefault();
    setDragOverCatId(null);
    const sourceCatIdStr = e.dataTransfer.getData('text/category-id');
    const sourceCatId = sourceCatIdStr ? Number(sourceCatIdStr) : draggedCatId;
    if (!sourceCatId || sourceCatId === targetCatId) return;

    const fromIndex = categories.findIndex((c) => c.id === sourceCatId);
    const toIndex = categories.findIndex((c) => c.id === targetCatId);
    if (fromIndex !== -1 && toIndex !== -1) {
      const reordered = [...categories];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);
      await onReorder(reordered.map((c) => c.id));
    }
    setDraggedCatId(null);
  };

  return {
    draggedCatId,
    dragOverCatId,
    dragHandlers: {
      onCategoryDragStart,
      onCategoryDragEnd,
      onCategoryDragOver,
      onCategoryDragLeave,
      onCategoryDrop,
    },
  };
}
