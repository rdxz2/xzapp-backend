import { useState } from 'react';
import { App, Button, Card, Flex, Skeleton, Typography, theme } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import { errorMessage, getTasks, updateTask } from '../api';
import type { Task } from '../types';
import { useTaskActions } from '../hooks/useTaskActions';
import { useLoader } from '../hooks/useLoader';
import { TaskRow, type TaskRowHandlers } from '../components/TaskRow';
import { moveDeadlineToDay } from '../utils/deadline';
import { Section } from '../components/Section';

const DAYS_PER_PAGE = 14;
const DAY_KEY = 'YYYY-MM-DD';

// Prefer the day under the pointer, fall back to overlap (keyboard dragging)
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

function DraggableTask({ task, handlers }: { task: Task; handlers: TaskRowHandlers }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <div ref={setNodeRef}>
      <TaskRow task={task} showLocation dragHandleProps={{ ...attributes, ...listeners }} dragging={isDragging} {...handlers} />
    </div>
  );
}

function DayColumn({ day, tasks, handlers }: { day: Dayjs; tasks: Task[]; handlers: TaskRowHandlers }) {
  const { token } = theme.useToken();
  const { setNodeRef, isOver } = useDroppable({ id: day.format(DAY_KEY) });
  const isToday = day.isSame(dayjs(), 'day');
  const label = isToday ? 'Today' : day.isSame(dayjs().add(1, 'day'), 'day') ? 'Tomorrow' : day.format('dddd');
  return (
    <div
      ref={setNodeRef}
      style={{
        borderRadius: token.borderRadiusLG,
        padding: '4px 8px',
        margin: '0 -8px',
        background: isOver ? token.colorPrimaryBg : 'transparent',
        outline: isOver ? `1px dashed ${token.colorPrimary}` : 'none',
        transition: 'background 0.15s',
      }}
    >
      <Flex align="baseline" gap={8} style={{ padding: '8px 0 4px', borderBottom: `1px solid ${token.colorBorder}` }}>
        <Typography.Text strong style={{ color: isToday ? token.colorPrimary : undefined }}>
          {day.format('D MMM')}
        </Typography.Text>
        <Typography.Text type="secondary">· {label}</Typography.Text>
        {tasks.length > 0 && (
          <Typography.Text type="secondary" style={{ marginLeft: 'auto', fontSize: 12 }}>
            {tasks.length}
          </Typography.Text>
        )}
      </Flex>
      {tasks.length === 0 ? (
        <div style={{ height: 12 }} />
      ) : (
        tasks.map((t) => <DraggableTask key={t.id} task={t} handlers={handlers} />)
      )}
    </div>
  );
}

/** Open tasks grouped by day; drag a task onto another day to move its deadline (time kept). */
export function UpcomingPage() {
  const { message } = App.useApp();
  const [days, setDays] = useState(DAYS_PER_PAGE);
  const [activeId, setActiveId] = useState<number | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const { data: tasks, reload: load, setData: setTasks } = useLoader(
    () => getTasks({ completed: 'false', deadline_before: dayjs().startOf('day').add(days, 'day').toISOString() }),
    [days],
  );
  const { handlers, modals } = useTaskActions({ onChanged: load });

  const start = dayjs().startOf('day');
  const dayList = Array.from({ length: days }, (_, i) => start.add(i, 'day'));
  const byDay = new Map<string, Task[]>();
  const overdue: Task[] = [];
  for (const t of tasks ?? []) {
    const d = dayjs(t.deadline);
    if (d.isBefore(start)) overdue.push(t);
    else {
      const key = d.format(DAY_KEY);
      byDay.set(key, [...(byDay.get(key) ?? []), t]);
    }
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveId(null);
    if (!event.over || !tasks) return;
    const task = tasks.find((t) => t.id === event.active.id);
    const day = dayjs(String(event.over.id), DAY_KEY);
    if (!task || dayjs(task.deadline).isSame(day, 'day')) return;
    const deadline = moveDeadlineToDay(task.deadline, task.deadline_has_time, day);
    setTasks(tasks.map((t) => (t.id === task.id ? { ...t, deadline } : t)).sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? '')));
    try {
      await updateTask(task.id, { deadline });
      message.success(`Moved to ${day.format('ddd, D MMM')}`);
    } catch (err) {
      message.error(errorMessage(err, 'Could not move the task'));
    }
    load();
  };

  const active = tasks?.find((t) => t.id === activeId);

  return (
    <Flex vertical gap={8}>
      <Typography.Title level={2} style={{ margin: 0 }}>
        Upcoming
      </Typography.Title>
      <Typography.Text type="secondary">Drag a task by its handle onto another day to reschedule it.</Typography.Text>
      {tasks === null ? (
        <Card>
          <Skeleton active />
        </Card>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collision}
          onDragStart={(e) => setActiveId(Number(e.active.id))}
          onDragEnd={(e) => void handleDragEnd(e)}
          onDragCancel={() => setActiveId(null)}
        >
          {overdue.length > 0 && (
            <Section title="Overdue" count={overdue.length} danger>
              {overdue.map((t) => (
                <DraggableTask key={t.id} task={t} handlers={handlers} />
              ))}
            </Section>
          )}
          <Flex vertical gap={8}>
            {dayList.map((d) => (
              <DayColumn key={d.format(DAY_KEY)} day={d} tasks={byDay.get(d.format(DAY_KEY)) ?? []} handlers={handlers} />
            ))}
          </Flex>
          <DragOverlay dropAnimation={null}>
            {active && <TaskRow task={active} showLocation dragHandleProps={{}} overlay {...handlers} />}
          </DragOverlay>
        </DndContext>
      )}
      <Button onClick={() => setDays((d) => d + DAYS_PER_PAGE)} style={{ alignSelf: 'center', marginTop: 8 }}>
        Show {DAYS_PER_PAGE} more days
      </Button>
      {modals}
    </Flex>
  );
}
