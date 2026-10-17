import React, { useRef, useState } from 'react';
import { Button, Card, Collapse, Divider, Popover, Progress, Tooltip, Typography, theme } from 'antd';
import { EditOutlined, MenuFoldOutlined, MenuUnfoldOutlined, PlusOutlined } from '@ant-design/icons';
import type { Category } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { useStatusColor } from '../../../utils/statusColor';
import { CategoryLabel } from './CategoryLabel';
import { differs, summarizeCategory, type CategorySummary } from './categorySummary';
import type { PaidAndAll } from './rows';
import { useTableHeight } from './useTableHeight';

const { Text } = Typography;

/** Desktop width of the expanded panel */
export const CATEGORY_PANEL_WIDTH = 280;

// Per-device memory of the collapsed desktop panel; storage can be unavailable, so access is guarded
const COLLAPSED_KEY = 'transactions.categoryPanelCollapsed';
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
        { label: 'Unallocated', value: summary.remaining.all, total: true },
      ]
    : [
        { label: 'Carry-over', value: summary.carryover },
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
  boardAllocated: number;
  onEditCategory: (category: Category) => void;
}

/**
 * One category: name and edit button; Remaining (spending) or Unallocated (income) with its share of the funds
 * and a progress bar; Spent (or Income) and the funds (or pool) with a breakdown on hover.
 */
const CategoryRow: React.FC<CategoryRowProps> = ({ category, boardAllocated, onEditCategory }) => {
  const { token } = theme.useToken();
  const { getColor } = useStatusColor();
  const summary = summarizeCategory(category, boardAllocated);
  const isIncome = category.is_income;

  // Spending: colored by the remaining share of funds. Income (as in the stats banner): secondary text, red
  // only when over-allocated, and a bar splitting the pool into allocated (green) and unallocated (grey).
  const color = isIncome
    ? summary.remaining.all > -0.01
      ? token.colorTextSecondary
      : token.colorError
    : getColor(summary.remainingPct.all, { preset: 'category' });

  return (
    <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Text strong ellipsis style={{ flex: 1, minWidth: 0 }} title={category.name}>
          <CategoryLabel name={category.name} isIncome={isIncome} />
        </Text>
        <Button
          type="text"
          size="small"
          icon={<EditOutlined />}
          aria-label={`Edit category ${category.name}`}
          onClick={() => onEditCategory(category)}
          style={{ width: 22, height: 22 }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {isIncome ? 'Unallocated' : 'Remaining'}: <PaidAll value={summary.remaining} color={color} strong />
        </Text>
        <Text style={{ fontSize: 12, fontWeight: 600, color, flexShrink: 0 }}>
          {summary.remainingPct.paid}%
          {differs(summary.remainingPct) && <span style={{ opacity: 0.5 }}> ({summary.remainingPct.all}%)</span>}
        </Text>
      </div>
      {isIncome ? (
        <Progress
          percent={summary.allocatedPct + Math.min(100 - summary.allocatedPct, summary.remainingPct.all)}
          success={{ percent: summary.allocatedPct, strokeColor: token.colorSuccess }}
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
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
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
    </div>
  );
};

interface CategoryOverviewProps {
  /** Categories shown in this MOB, in board order */
  categories: Category[];
  /** This MOB's allocations across all spending categories (`stats.allocated`) */
  boardAllocated: number;
  isMobile: boolean;
  onAddCategory: () => void;
  onEditCategory: (category: Category) => void;
}

/**
 * Every category shown in the month (with or without rows) and its balance. Desktop: a panel left of the grid,
 * as tall as the grid, collapsible to a button (remembered per device). Mobile: a collapsed section above the list.
 */
export const CategoryOverview: React.FC<CategoryOverviewProps> = ({
  categories,
  boardAllocated,
  isMobile,
  onAddCategory,
  onEditCategory,
}) => {
  const { token } = theme.useToken();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const height = useTableHeight(panelRef, collapsed);

  const toggleCollapsed = (next: boolean) => {
    setCollapsed(next);
    writeCollapsed(next);
  };

  const list = categories.map((category, i) => (
    <div key={category.id} style={{ borderTop: i === 0 ? undefined : `1px solid ${token.colorBorderSecondary}` }}>
      <CategoryRow category={category} boardAllocated={boardAllocated} onEditCategory={onEditCategory} />
    </div>
  ));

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
      <div ref={panelRef} style={{ flexShrink: 0 }}>
        <Tooltip title="Show categories" placement="right">
          <Button icon={<MenuUnfoldOutlined />} aria-label="Show categories" onClick={() => toggleCollapsed(false)} />
        </Tooltip>
      </div>
    );
  }

  return (
    <div ref={panelRef} style={{ width: CATEGORY_PANEL_WIDTH, flexShrink: 0 }}>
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
