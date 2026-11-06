import { useState, type ReactNode } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type DropAnimation,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis, restrictToWindowEdges } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import type { Task } from '../types';
import { TaskRow, type TaskRowHandlers } from './TaskRow';

const dropAnimation: DropAnimation = {
  duration: 220,
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
  sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.35' } } }),
};

interface Props extends TaskRowHandlers {
  tasks: Task[];
  /** Called with the new order of the given tasks (optimistic; the list re-renders immediately) */
  onReorder: (ids: number[]) => void;
  showLocation?: boolean;
  showDescription?: boolean;
  /** Content under a row that moves with it while dragging (e.g. a nested subtask list) */
  renderBelow?: (task: Task) => ReactNode;
}

type RowOptions = Pick<Props, 'showLocation' | 'showDescription' | 'renderBelow'>;

function SortableRow({ task, showLocation, showDescription, renderBelow, ...handlers }: { task: Task } & RowOptions & TaskRowHandlers) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }}
    >
      <TaskRow
        task={task}
        showLocation={showLocation}
        showDescription={showDescription}
        dragHandleProps={{ ...attributes, ...listeners }}
        {...handlers}
      />
      {renderBelow?.(task)}
    </div>
  );
}

/** Drag-to-reorder task list (handle on the left, smooth overlay + drop animation). */
export function SortableTaskList({ tasks, onReorder, showLocation, showDescription, renderBelow, ...handlers }: Props) {
  const [activeId, setActiveId] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const active = tasks.find((t) => t.id === activeId) ?? null;

  const handleStart = (event: DragStartEvent) => setActiveId(Number(event.active.id));
  const handleEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active: dragged, over } = event;
    if (!over || dragged.id === over.id) return;
    const from = tasks.findIndex((t) => t.id === dragged.id);
    const to = tasks.findIndex((t) => t.id === over.id);
    onReorder(arrayMove(tasks, from, to).map((t) => t.id));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragStart={handleStart}
      onDragEnd={handleEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        {tasks.map((task) => (
          <SortableRow
            key={task.id}
            task={task}
            showLocation={showLocation}
            showDescription={showDescription}
            renderBelow={renderBelow}
            {...handlers}
          />
        ))}
      </SortableContext>
      <DragOverlay dropAnimation={dropAnimation} modifiers={[restrictToVerticalAxis, restrictToWindowEdges]}>
        {active && (
          <TaskRow
            task={active}
            showLocation={showLocation}
            showDescription={showDescription}
            dragHandleProps={{}}
            overlay
            {...handlers}
          />
        )}
      </DragOverlay>
    </DndContext>
  );
}
