import React, { useRef, useState } from 'react';
import { Button, Card, Collapse, Divider, Popover, Progress, Tooltip, Typography, theme } from 'antd';
import { EditOutlined, HolderOutlined, MenuFoldOutlined, MenuUnfoldOutlined, PlusOutlined } from '@ant-design/icons';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import type { Category } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { useStatusColor } from '../../../utils/statusColor';
import { BudgetModeBadge } from './BudgetModeBadge';
import { CategoryLabel } from './CategoryLabel';
import {
  differs,
  isFlow,
  summarizeCategory,
  summarizePoolOutflow,
  type CategorySummary,
  type PoolOutflow,
} from './categorySummary';
import type { PaidAndAll } from './rows';
import { useTableHeight } from './useTableHeight';

const { Text } = Typography;

/** Desktop width of the expanded pane */
export const CATEGORY_PANE_WIDTH = 280;

// Per-device memory of the collapsed desktop pane; storage can be unavailable, so access is guarded
const COLLAPSED_KEY = 'transactions.categoryPaneCollapsed';
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};
const writeCollapsed = (collapsed: boolean) => {
  try {
    localStorage.setItem(COLLAPSED_KEY, String(collapsed));
  } catch (err) {
    console.error(err);
  }
};

/** `<Paid> (<All>)`, the bracketed part only when unpaid rows make them differ */
const PaidAll: React.FC<{ value: PaidAndAll; color?: string; strong?: boolean }> = ({ value, color, strong }) => (
  <>
    <HumanAmount value={value.paid} strong={strong} style={{ color, fontSize: 'inherit' }} />
    {differs(value) && (
      <HumanAmount
        value={value.all}
        prefix=" ("
        suffix=")"
        strong={strong}
        style={{ color, opacity: 0.5, fontSize: 'inherit' }}
      />
    )}
  </>
);

/** Where the funds (or the income pool) come from and where they went, all rows */
const Breakdown: React.FC<{ category: Category; summary: CategorySummary }> = ({ category, summary }) => {
  const { token } = theme.useToken();
  const rows: { label: string; value: number; total?: boolean }[] = category.is_income
    ? [
        { label: 'Carry-over', value: summary.carryover },
        { label: 'Income', value: summary.income.all },
        { label: 'Pool', value: summary.funds, total: true },
        { label: 'Allocated', value: -summary.allocated },
        { label: 'Flow spending', value: -summary.flowSpent.all },
        { label: 'Unallocated', value: summary.remaining.all, total: true },
      ]
    : [
        {
          label: category.budget_mode === 'budgeted' ? 'Carry-over (resets monthly)' : 'Carry-over',
          value: summary.carryover,
        },
        { label: 'Allocated', value: summary.allocated },
        { label: 'Funds', value: summary.funds, total: true },
        { label: 'Spent', value: -summary.spent.all },
        { label: 'Remaining', value: summary.remaining.all, total: true },
      ];
  return (
    <div style={{ minWidth: 220, fontSize: 12 }}>
      {rows.map((row) => (
        <React.Fragment key={row.label}>
          {row.total && <Divider style={{ margin: '4px 0' }} />}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 2 }}>
            <Text type={row.total ? undefined : 'secondary'} strong={row.total} style={{ fontSize: 12 }}>
              {row.label}
            </Text>
            <HumanAmount
              value={row.value}
              prefix={!row.total && row.value > 0 ? '+' : ''}
              strong
              underline={false}
              copyable={false}
              style={{
                fontSize: 12,
                color: row.total
                  ? token.colorPrimary
                  : row.value < 0
                    ? token.colorError
                    : row.value > 0
                      ? token.colorSuccess
                      : undefined,
              }}
            />
          </div>
        </React.Fragment>
      ))}
    </div>
  );
};

interface CategoryRowProps {
  category: Category;
  pool: PoolOutflow;
  selected: boolean;
  /** Top border separating it from the row above */
  divided: boolean;
  onSelect: () => void;
  onEditCategory: (category: Category) => void;
}

/**
 * One category, sortable by its drag handle and selected by a click: name and edit button. Rollover: one line each for
 * Funds, Spent, Remaining and Remaining %, then the bar. Remaining (budgeted) or
 * Unallocated (income) with its share of the funds and a progress bar; Spent (or Income) and the funds (or pool) with
 * a breakdown on hover. A flow category has no funds: it shows what it spent from the pool.
 */
const CategoryRow: React.FC<CategoryRowProps> = ({
  category,
  pool,
  selected,
  divided,
  onSelect,
  onEditCategory,
}) => {
  const { token } = theme.useToken();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: category.id,
  });
  const { getColor } = useStatusColor();
  const summary = summarizeCategory(category, pool);
  const isIncome = category.is_income;
  const flow = isFlow(category);

  // Rollover / budgeted: colored by the remaining share of funds. Income: secondary text, red only when the pool is over-spent,
  // and a bar splitting the pool into used (allocated or spent by flow categories, green) and unallocated (grey).
  const color = isIncome
    ? summary.remaining.all > -0.01
      ? token.colorTextSecondary
      : token.colorError
    : getColor(summary.remainingPct.all, { preset: 'category' });

  return (
    <div
      ref={setNodeRef}
      onClick={onSelect}
      aria-pressed={selected}
      style={{
        padding: '8px 12px 8px 4px',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        cursor: 'pointer',
        borderTop: divided ? `1px solid ${token.colorBorderSecondary}` : undefined,
        background: isDragging ? token.colorBgElevated : selected ? token.colorPrimaryBg : token.colorBgContainer,
        boxShadow: isDragging ? token.boxShadowSecondary : selected ? `inset 3px 0 0 ${token.colorPrimary}` : undefined,
        // Sortable position: neighbours slide aside while a row is dragged; the dragged row stays on top
        transform: CSS.Translate.toString(transform),
        transition,
        position: 'relative',
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Reorder ${category.name}`}
          style={{
            cursor: isDragging ? 'grabbing' : 'grab',
            touchAction: 'none',
            display: 'inline-flex',
            color: token.colorTextTertiary,
            padding: '2px 2px',
          }}
        >
          <HolderOutlined />
        </span>
        <Text strong ellipsis style={{ minWidth: 0 }} title={category.name}>
          <CategoryLabel category={category} showColor={false} />
        </Text>
        {!isIncome && <BudgetModeBadge mode={category.budget_mode} />}
        <span style={{ flex: 1 }} />
        <Button
          type="text"
          size="small"
          icon={<EditOutlined />}
          aria-label={`Edit category ${category.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onEditCategory(category);
          }}
          style={{ width: 22, height: 22 }}
        />
      </div>
      {flow ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, paddingLeft: 20 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Spent: <PaidAll value={summary.spent} color={token.colorError} strong />
          </Text>
        </div>
      ) : category.budget_mode === 'rollover' && !isIncome ? (
        <RolloverFigures category={category} summary={summary} color={color} />
      ) : (
        <FundedOrPoolFigures category={category} summary={summary} color={color} />
      )}
    </div>
  );
};

/** One `<label>: <value>` line of the rollover figures, value right-aligned */
const FigureLine: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
    <Text type="secondary" style={{ fontSize: 12 }}>
      {label}
    </Text>
    <span style={{ flexShrink: 0 }}>{children}</span>
  </div>
);

/** Rollover: Funds (breakdown on hover), Spent, Remaining, Remaining % and the bar, top to bottom */
const RolloverFigures: React.FC<{ category: Category; summary: CategorySummary; color: string }> = ({
  category,
  summary,
  color,
}) => {
  const { token } = theme.useToken();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 20 }}>
      <Popover content={<Breakdown category={category} summary={summary} />} placement="right">
        <div style={{ cursor: 'help' }}>
          <FigureLine label="Funds">
            <HumanAmount value={summary.funds} strong style={{ fontSize: 12 }} />
          </FigureLine>
        </div>
      </Popover>
      <FigureLine label="Spent">
        <PaidAll value={summary.spent} color={token.colorError} strong />
      </FigureLine>
      <FigureLine label="Remaining">
        <PaidAll value={summary.remaining} color={color} strong />
      </FigureLine>
      <FigureLine label="Remaining %">
        <Text style={{ fontSize: 12, fontWeight: 600, color }}>
          {summary.remainingPct.paid}%
          {differs(summary.remainingPct) && <span style={{ opacity: 0.5 }}> ({summary.remainingPct.all}%)</span>}
        </Text>
      </FigureLine>
      <Progress
        percent={Math.max(0, Math.min(100, summary.remainingPct.all))}
        showInfo={false}
        size="small"
        strokeColor={color}
        style={{ margin: 0 }}
      />
    </div>
  );
};

/** Remaining / Unallocated with its share, the bar, and Spent / Income with the funds (or pool) breakdown */
const FundedOrPoolFigures: React.FC<{ category: Category; summary: CategorySummary; color: string }> = ({
  category,
  summary,
  color,
}) => {
  const { token } = theme.useToken();
  const isIncome = category.is_income;
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, paddingLeft: 20 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {isIncome ? 'Unallocated' : 'Remaining'}: <PaidAll value={summary.remaining} color={color} strong />
        </Text>
        <Text style={{ fontSize: 12, fontWeight: 600, color, flexShrink: 0 }}>
          {summary.remainingPct.paid}%
          {differs(summary.remainingPct) && <span style={{ opacity: 0.5 }}> ({summary.remainingPct.all}%)</span>}
        </Text>
      </div>
      <div style={{ paddingLeft: 20 }}>
        {isIncome ? (
          <Progress
            percent={summary.usedPct + Math.min(100 - summary.usedPct, summary.remainingPct.all)}
            success={{ percent: summary.usedPct, strokeColor: token.colorSuccess }}
            showInfo={false}
            size="small"
            strokeColor={token.colorTextQuaternary}
            style={{ margin: 0 }}
          />
        ) : (
          <Progress
            percent={Math.max(0, Math.min(100, summary.remainingPct.all))}
            showInfo={false}
            size="small"
            strokeColor={color}
            style={{ margin: 0 }}
          />
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, paddingLeft: 20 }}>
        <Text type="secondary" style={{ fontSize: 11 }}>
          {isIncome ? 'Income' : 'Spent'}:{' '}
          <PaidAll value={isIncome ? summary.income : summary.spent} color={isIncome ? token.colorSuccess : token.colorError} />
        </Text>
        <Popover content={<Breakdown category={category} summary={summary} />} placement="right">
          <Text type="secondary" style={{ fontSize: 11, cursor: 'help', flexShrink: 0 }}>
            {isIncome ? 'Pool' : 'Funds'}: <HumanAmount value={summary.funds} style={{ fontSize: 11 }} />
          </Text>
        </Popover>
      </div>
    </>
  );
};

interface CategoryPaneProps {
  /** Categories shown in this MOB, in board order */
  categories: Category[];
  isMobile: boolean;
  /** Categories the table is filtered to; highlighted */
  selectedIds: number[];
  /** Click on a row: filter the table to it (or clear that filter) */
  onSelectCategory: (categoryId: number) => void;
  /** New board order of the shown categories after a drag */
  onReorder: (categoryIds: number[]) => void;
  onAddCategory: () => void;
  onEditCategory: (category: Category) => void;
}

/**
 * Every category shown in the month (with or without rows) and its balance; click a row to filter the table to
 * it, drag its handle to reorder. Desktop: a pane left of the grid,
 * as tall as the grid, collapsible to a button (remembered per device). Mobile: a collapsed section above the list.
 */
export const CategoryPane: React.FC<CategoryPaneProps> = ({
  categories,
  isMobile,
  selectedIds,
  onSelectCategory,
  onReorder,
  onAddCategory,
  onEditCategory,
}) => {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const pool = summarizePoolOutflow(categories);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const height = useTableHeight(paneRef, collapsed);

  const toggleCollapsed = (next: boolean) => {
    setCollapsed(next);
    writeCollapsed(next);
  };

  // A small move threshold keeps plain clicks on the handle from starting a drag
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = categories.findIndex((c) => c.id === Number(active.id));
    const to = categories.findIndex((c) => c.id === Number(over.id));
    if (from !== -1 && to !== -1) onReorder(arrayMove(categories, from, to).map((c) => c.id));
  };

  const list = (
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={handleDragEnd}>
      <SortableContext items={categories.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        {categories.map((category, i) => (
          <CategoryRow
            key={category.id}
            category={category}
            pool={pool}
            selected={selectedIds.includes(category.id)}
            divided={i > 0}
            onSelect={() => onSelectCategory(category.id)}
            onEditCategory={onEditCategory}
          />
        ))}
      </SortableContext>
    </DndContext>
  );

  if (isMobile) {
    return (
      <Collapse
        size="small"
        items={[
          {
            key: 'categories',
            label: `Categories (${categories.length})`,
            styles: { body: { padding: 0, maxHeight: '50vh', overflowY: 'auto' } },
            children: list,
          },
        ]}
      />
    );
  }

  if (collapsed) {
    return (
      <div ref={paneRef} style={{ flexShrink: 0 }}>
        <Tooltip title="Show categories" placement="right">
          <Button icon={<MenuUnfoldOutlined />} aria-label="Show categories" onClick={() => toggleCollapsed(false)} />
        </Tooltip>
      </div>
    );
  }

  return (
    <div ref={paneRef} style={{ width: CATEGORY_PANE_WIDTH, flexShrink: 0 }}>
      <Card
        size="small"
        title={`Categories (${categories.length})`}
        extra={
          <div style={{ display: 'flex', gap: 4 }}>
            <Tooltip title="Add category">
              <Button type="text" size="small" icon={<PlusOutlined />} aria-label="Add category" onClick={onAddCategory} />
            </Tooltip>
            <Tooltip title="Hide categories">
              <Button
                type="text"
                size="small"
                icon={<MenuFoldOutlined />}
                aria-label="Hide categories"
                onClick={() => toggleCollapsed(true)}
              />
            </Tooltip>
          </div>
        }
        style={{ height, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { padding: 0, flex: 1, minHeight: 0, overflowY: 'auto' } }}
      >
        {list}
      </Card>
    </div>
  );
};
