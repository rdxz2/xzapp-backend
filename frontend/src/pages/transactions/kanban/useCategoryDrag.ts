import { useState } from 'react';
import { KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import type { Category } from '../../../types';

/**
 * dnd-kit sortable reorder of category columns (desktop only).
 * Calls onReorder with the full new list of category ids after a drop.
 */
export function useCategoryDrag(categories: Category[], onReorder: (categoryIds: number[]) => Promise<void>) {
  const [draggedCatId, setDraggedCatId] = useState<number | null>(null);

  // A small move threshold keeps plain clicks on the handle from starting a drag
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = (e: DragStartEvent) => {
    setDraggedCatId(Number(e.active.id));
  };

  const onDragCancel = () => {
    setDraggedCatId(null);
  };

  const onDragEnd = async (e: DragEndEvent) => {
    setDraggedCatId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;

    const fromIndex = categories.findIndex((c) => c.id === Number(active.id));
    const toIndex = categories.findIndex((c) => c.id === Number(over.id));
    if (fromIndex !== -1 && toIndex !== -1) {
      await onReorder(arrayMove(categories, fromIndex, toIndex).map((c) => c.id));
    }
  };

  return {
    draggedCatId,
    dndContextProps: { sensors, onDragStart, onDragCancel, onDragEnd },
  };
}
