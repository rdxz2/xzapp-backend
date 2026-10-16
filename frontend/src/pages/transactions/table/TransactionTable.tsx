import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Dropdown, Table, Typography, theme } from 'antd';
import type { MenuProps, TableColumnsType, TableProps } from 'antd';
import { CheckOutlined, CopyOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { BoardMobData, Category } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { useSettings } from '../../../hooks/useSettings';
import { formatTransactionAmount } from '../../../utils/formatters';
import { getExpenseShadeColor, getIncomeShadeColor } from '../../../utils/expenseShade';
import { useColumnHeight } from '../useColumnHeight';
import { CellEditor, type EditableCol, type Move } from './CellEditor';
import { PaidBadge } from './PaidBadge';
import { TotalsBar } from './TotalsBar';
import type { TransactionMutations } from './useTransactionMutations';
import {
  COLUMN_KEYS,
  EMPTY_FILTERS,
  computeTotals,
  defaultDraftDate,
  effectiveType,
  flattenRows,
  isDraftComplete,
  isSelectableCategory,
  orderRows,
  signedAmount,
  typeLabel,
  type ColKey,
  type FilterState,
  type RowKind,
  type RowValues,
  type SortField,
  type SortState,
  type TableRow,
} from './rows';

const { Text } = Typography;

type RowKey = number | 'draft';

interface GridRow {
  key: RowKey;
  values: RowValues;
  category: Category | null;
  row: TableRow | null;
}

interface Cell {
  row: RowKey;
  col: ColKey;
}

const COLUMN_TITLES: Record<ColKey, string> = {
  date: 'Date',
  category: 'Category',
  name: 'Name',
  type: 'Type',
  amount: 'Amount',
  is_paid: 'Paid',
  note: 'Note',
};

// Name takes the remaining width
const COLUMN_WIDTHS: Partial<Record<ColKey, number>> = {
  date: 130,
  category: 170,
  type: 120,
  amount: 160,
  is_paid: 80,
  note: 240,
};

const ARROW_MOVES: Record<string, Move> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

// Clicks in antd popups (portals) and modals do not count as outside the grid
const POPUP_SELECTOR =
  '.ant-picker-dropdown, .ant-select-dropdown, .ant-dropdown, .ant-popover, .ant-message, .ant-notification, .ant-modal-root';

// Header and pinned totals row, subtracted from the space left for the scrolling body
const TABLE_CHROME_HEIGHT = 39 + 41;

// How long a newly created row stays highlighted (same blink as the Kanban rows)
const HIGHLIGHT_DURATION_MS = 1000;

// Right-click menu of a row, provided to the custom body row below
const RowMenuContext = createContext<(key: number) => MenuProps | null>(() => null);

const ContextMenuRow: React.FC<React.HTMLAttributes<HTMLTableRowElement> & { 'data-row-key'?: string }> = (props) => {
  const getMenu = useContext(RowMenuContext);
  const key = props['data-row-key'];
  const menu = key && key !== 'draft' ? getMenu(Number(key)) : null;
  if (!menu) return <tr {...props} />;
  return (
    <Dropdown menu={menu} trigger={['contextMenu']}>
      <tr {...props} />
    </Dropdown>
  );
};

const TABLE_COMPONENTS = { body: { row: ContextMenuRow } };

interface TransactionTableProps {
  boardMobData: BoardMobData;
  mutations: TransactionMutations;
}

/**
 * Desktop table view: one spreadsheet-like grid of the month's transactions. Click a cell (or press Enter)
 * to edit it; each cell saves on its own. Arrow keys and Tab move the selection. Rows keep their place
 * while editing and are only re-sorted when a sort or filter changes (mount with a board/month `key`).
 */
export const TransactionTable: React.FC<TransactionTableProps> = ({ boardMobData, mutations }) => {
  const { token } = theme.useToken();
  const { settings } = useSettings();
  const { modal } = App.useApp();

  const categories = boardMobData.categories;
  const rows = useMemo(() => flattenRows(boardMobData), [boardMobData]);
  const rowsById = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const categoryOptions = useMemo(
    () =>
      categories
        .filter((c) => isSelectableCategory(c, boardMobData.mob))
        .map((c) => ({ label: c.name, value: c.id })),
    [categories, boardMobData.mob],
  );

  // Sort, filters and the row order they produced. Rows created later (not `known`) are listed on top.
  const [sort, setSort] = useState<SortState>(null);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [order, setOrder] = useState(() => ({
    ids: orderRows(rows, null, EMPTY_FILTERS, categories),
    known: new Set(rows.map((r) => r.key)),
  }));

  const visibleRows = useMemo(() => {
    const created = rows
      .filter((r) => !order.known.has(r.key))
      .sort((a, b) => b.tx.created_at.localeCompare(a.tx.created_at));
    const kept = order.ids.map((id) => rowsById.get(id)).filter((r): r is TableRow => !!r);
    return [...created, ...kept];
  }, [rows, rowsById, order]);

  // New row typed into the grid; created once complete and the selection leaves it
  const [draft, setDraftState] = useState<RowValues | null>(null);
  const draftRef = useRef<RowValues | null>(null);
  const setDraft = (next: RowValues | null) => {
    draftRef.current = next;
    setDraftState(next);
  };

  const gridRows: GridRow[] = [
    ...(draft
      ? [{ key: 'draft' as const, values: draft, category: categories.find((c) => c.id === draft.categoryId) ?? null, row: null }]
      : []),
    ...visibleRows.map((row) => ({ key: row.key, values: row.values, category: row.category, row })),
  ];

  const [active, setActive] = useState<Cell | null>(null);
  const [editing, setEditing] = useState(false);
  const activeRef = useRef<Cell | null>(null);

  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const tableHeight = useColumnHeight(gridRef, false, gridRows.length);

  const highlight = (id: number) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedId(id);
    highlightTimerRef.current = setTimeout(() => setHighlightedId(null), HIGHLIGHT_DURATION_MS);
  };

  const saveDraft = async () => {
    const values = draftRef.current;
    if (!values || !isDraftComplete(values)) return;
    setDraft(null);
    const id = await mutations.createRow(values);
    // Keep what was typed when creating failed
    if (id === null) {
      if (!draftRef.current) setDraft(values);
      return;
    }
    highlight(id);
  };

  const select = (next: Cell | null, edit = false) => {
    const prev = activeRef.current;
    activeRef.current = next;
    setActive(next);
    setEditing(edit && next !== null && next.col !== 'is_paid');
    if (prev?.row === 'draft' && next?.row !== 'draft') void saveDraft();
  };

  const moveFrom = (cell: Cell, move: Move): Cell => {
    const keys = gridRows.map((r) => r.key);
    let r = keys.indexOf(cell.row);
    let c = COLUMN_KEYS.indexOf(cell.col);
    if (r < 0) return cell;
    const lastCol = COLUMN_KEYS.length - 1;
    if (move === 'up') r = Math.max(0, r - 1);
    else if (move === 'down') r = Math.min(keys.length - 1, r + 1);
    else if (move === 'right') {
      if (c < lastCol) c += 1;
      else if (r < keys.length - 1) [r, c] = [r + 1, 0];
    } else if (move === 'left') {
      if (c > 0) c -= 1;
      else if (r > 0) [r, c] = [r - 1, lastCol];
    }
    return { row: keys[r], col: COLUMN_KEYS[c] };
  };

  const applyChange = (key: RowKey, change: Partial<RowValues>) => {
    if (key === 'draft') {
      if (draftRef.current) setDraft({ ...draftRef.current, ...change });
      return;
    }
    const row = rowsById.get(key);
    if (row) void mutations.updateRow(row, change);
  };

  const togglePaid = (key: RowKey) => {
    const values = key === 'draft' ? draftRef.current : rowsById.get(key)?.values;
    if (values) applyChange(key, { is_paid: !values.is_paid });
  };

  // Tab keeps editing along the row; Enter (and Tab onto the next row or the Paid cell) only moves the selection
  const finishEdit = (cell: Cell, change: Partial<RowValues> | null, move: Move) => {
    if (change) applyChange(cell.row, change);
    if (!move) {
      setEditing(false);
      return;
    }
    const next = moveFrom(cell, move);
    const sameCell = next.row === cell.row && next.col === cell.col;
    select(next, (move === 'left' || move === 'right') && next.row === cell.row && !sameCell);
  };

  const discardDraft = () => {
    setDraft(null);
    if (activeRef.current?.row === 'draft') select(null);
  };

  const openDraft = (initial?: RowValues) => {
    if (!initial && draftRef.current) {
      select({ row: 'draft', col: 'category' }, true);
      return;
    }
    // Copying while a complete draft is open saves that draft first
    if (draftRef.current) void saveDraft();
    setDraft(
      initial ?? {
        date: defaultDraftDate(boardMobData.period),
        categoryId: null,
        name: '',
        type: null,
        amount: null,
        is_paid: true,
        note: '',
      },
    );
    select({ row: 'draft', col: initial ? 'name' : 'category' }, true);
  };

  const deleteRow = (row: TableRow) => {
    const cell = activeRef.current;
    if (cell?.row === row.key) {
      const below = moveFrom(cell, 'down');
      const next = below.row !== cell.row ? below : moveFrom(cell, 'up');
      select(next.row !== cell.row ? next : null);
    }
    return mutations.deleteRow(row);
  };

  // Delete key: clears a note, discards the draft, or deletes the row after a confirmation
  const deleteAtCell = (cell: Cell) => {
    if (cell.col === 'note') {
      applyChange(cell.row, { note: '' });
      return;
    }
    if (cell.row === 'draft') {
      discardDraft();
      return;
    }
    const row = rowsById.get(cell.row);
    if (!row) return;
    modal.confirm({
      title: 'Delete this transaction?',
      content: `"${row.tx.name}" will be deleted.`,
      okText: 'Delete',
      okButtonProps: { danger: true },
      onOk: () => deleteRow(row),
      afterClose: () => gridRef.current?.focus({ preventScroll: true }),
    });
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const cell = activeRef.current;
    // Keys from portals rendered by the table (filter dropdowns, row menu) bubble here too
    if (!cell || editing || !e.currentTarget.contains(e.target as Node)) return;
    const arrow = ARROW_MOVES[e.key];
    if (arrow) {
      e.preventDefault();
      select(moveFrom(cell, arrow));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      select(moveFrom(cell, e.shiftKey ? 'left' : 'right'));
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      if (cell.col === 'is_paid') togglePaid(cell.row);
      else setEditing(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (cell.row === 'draft') discardDraft();
      else select(null);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      deleteAtCell(cell);
    }
  };

  // The selected cell keeps keyboard focus on the grid and stays scrolled into view
  useEffect(() => {
    if (!active || editing) return;
    const grid = gridRef.current;
    if (!grid) return;
    if (document.activeElement !== grid) grid.focus({ preventScroll: true });
    grid
      .querySelector(`[data-cell="${active.row}:${active.col}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, editing]);

  // A click outside the grid ends editing (an open text editor saves through its blur) and clears the selection
  const selectRef = useRef(select);
  useEffect(() => {
    selectRef.current = select;
  });
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!activeRef.current) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (gridRef.current?.contains(target) || target.closest(POPUP_SELECTOR)) return;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      selectRef.current(null);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, []);

  // Scroll a just-created row into view and blink its cells
  const blinkedIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (highlightedId === null || blinkedIdRef.current === highlightedId) return;
    const tr = gridRef.current?.querySelector<HTMLElement>(`tr[data-row-key="${highlightedId}"]`);
    if (!tr) return;
    blinkedIdRef.current = highlightedId;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    tr.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    tr.querySelectorAll('td').forEach((td) =>
      td.animate(
        [{ backgroundColor: token.colorBgContainer }, { backgroundColor: token.colorPrimaryBg }, { backgroundColor: token.colorBgContainer }],
        { duration: 500, iterations: reduceMotion ? 1 : 2, easing: 'ease-in-out' },
      ),
    );
  }, [highlightedId, visibleRows, token.colorBgContainer, token.colorPrimaryBg]);

  const getRowMenu = (key: number): MenuProps | null => {
    const row = rowsById.get(key);
    if (!row) return null;
    return {
      items: [
        {
          key: 'toggle-paid',
          icon: <CheckOutlined />,
          label: row.values.is_paid ? 'Mark as Unpaid' : 'Mark as Paid',
          onClick: () => togglePaid(row.key),
        },
        { key: 'copy', icon: <CopyOutlined />, label: 'Copy', onClick: () => openDraft({ ...row.values }) },
        { type: 'divider' },
        { key: 'delete', icon: <DeleteOutlined />, danger: true, label: 'Delete', onClick: () => void deleteRow(row) },
      ],
      // Menu clicks bubble through the React tree (despite the portal) to the cells below
      onClick: ({ domEvent }) => domEvent.stopPropagation(),
    };
  };

  const placeholder = (text: string) => <span style={{ color: token.colorTextPlaceholder }}>{text}</span>;

  const renderDisplay = (gridRow: GridRow, col: ColKey): React.ReactNode => {
    const { values, category } = gridRow;
    const type = effectiveType(values, category);
    switch (col) {
      case 'date':
        return values.date;
      case 'category':
        return category ? category.name : placeholder('Category');
      case 'name':
        return values.name ? <Text strong>{values.name}</Text> : placeholder('Name');
      case 'type':
        return (
          <Text type={type === 'expense' ? 'danger' : 'success'}>{typeLabel(type, !!category?.is_income)}</Text>
        );
      case 'amount': {
        if (values.amount === null) return placeholder('Amount');
        const amount = signedAmount(values.amount, type);
        return (
          <HumanAmount
            value={amount}
            fullText={formatTransactionAmount(amount)}
            prefix={amount < 0 ? undefined : '+'}
            alwaysFull
            strong
            tabIndex={-1}
            style={{
              color:
                amount < 0 ? getExpenseShadeColor(amount, settings, token) : getIncomeShadeColor(amount, settings, token),
            }}
          />
        );
      }
      case 'is_paid':
        return <PaidBadge paid={values.is_paid} />;
      case 'note':
        return <Text type="secondary">{values.note}</Text>;
    }
  };

  const columns: TableColumnsType<GridRow> = COLUMN_KEYS.map((col) => ({
    key: col,
    title: COLUMN_TITLES[col],
    width: COLUMN_WIDTHS[col],
    align: col === 'amount' ? 'right' : undefined,
    sorter: true,
    sortOrder: sort?.field === col ? sort.order : null,
    ...(col === 'category' && {
      filters: categories.map((c) => ({ text: c.name, value: c.id })),
      filteredValue: filters.category,
    }),
    ...(col === 'type' && {
      filters: [
        { text: 'Income', value: 'income' },
        { text: 'Deduction', value: 'deduction' },
        { text: 'Allocation', value: 'allocation' },
        { text: 'Expense', value: 'expense' },
      ],
      filteredValue: filters.type,
    }),
    ...(col === 'is_paid' && {
      filters: [
        { text: 'Paid', value: 'paid' },
        { text: 'Unpaid', value: 'unpaid' },
      ],
      filteredValue: filters.is_paid,
    }),
    render: (_: unknown, gridRow: GridRow) => {
      const isEditing = editing && active?.row === gridRow.key && active.col === col;
      if (!isEditing || col === 'is_paid') return renderDisplay(gridRow, col);
      const cell = { row: gridRow.key, col };
      return (
        <CellEditor
          col={col as EditableCol}
          values={gridRow.values}
          category={gridRow.category}
          categoryOptions={categoryOptions}
          onFinish={(change, move) => finishEdit(cell, change, move)}
        />
      );
    },
    onCell: (gridRow: GridRow) => {
      const isActive = active?.row === gridRow.key && active.col === col;
      const isEditing = isActive && editing;
      return {
        'data-cell': `${gridRow.key}:${col}`,
        onClick: (e: React.MouseEvent<HTMLElement>) => {
          // Ignore clicks bubbling from portals (select options, date panel) and from the open editor
          if (!e.currentTarget.contains(e.target as Node) || isEditing) return;
          const cell = { row: gridRow.key, col };
          if (col === 'is_paid') {
            select(cell);
            togglePaid(gridRow.key);
          } else {
            select(cell, true);
          }
        },
        style: {
          cursor: 'pointer',
          padding: isEditing ? '2px 4px' : undefined,
          background: gridRow.key === 'draft' ? token.colorFillQuaternary : undefined,
          boxShadow: isActive ? `inset 0 0 0 2px ${token.colorPrimary}` : undefined,
        },
      } as React.TdHTMLAttributes<HTMLTableCellElement>;
    },
  }));

  const handleTableChange: TableProps<GridRow>['onChange'] = (_pagination, tableFilters, sorter) => {
    const s = Array.isArray(sorter) ? sorter[0] : sorter;
    const nextSort: SortState = s?.order && s.columnKey ? { field: s.columnKey as SortField, order: s.order } : null;
    const nextFilters: FilterState = {
      category: (tableFilters.category ?? []) as number[],
      type: (tableFilters.type ?? []) as RowKind[],
      is_paid: (tableFilters.is_paid ?? []) as FilterState['is_paid'],
    };
    setSort(nextSort);
    setFilters(nextFilters);
    setOrder({ ids: orderRows(rows, nextSort, nextFilters, categories), known: new Set(rows.map((r) => r.key)) });
  };

  const totals = computeTotals(visibleRows);

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12, flexWrap: 'wrap' }}>
        <Button type="dashed" icon={<PlusOutlined />} onClick={() => openDraft()}>
          Add transaction
        </Button>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Click a cell or press Enter to edit · Enter / Tab saves · Esc cancels · arrows move · Delete removes · right-click
          for more
        </Text>
      </div>
      <div ref={gridRef} tabIndex={0} onKeyDown={handleGridKeyDown} style={{ outline: 'none' }}>
        <RowMenuContext.Provider value={getRowMenu}>
          <Table<GridRow>
            size="small"
            bordered
            rowKey={(r) => String(r.key)}
            columns={columns}
            dataSource={gridRows}
            components={TABLE_COMPONENTS}
            pagination={false}
            tableLayout="fixed"
            scroll={{ x: 1000, y: Math.max(tableHeight - TABLE_CHROME_HEIGHT, 200) }}
            showSorterTooltip={false}
            onChange={handleTableChange}
            locale={{ emptyText: 'No transactions this month' }}
            summary={() => (
              <Table.Summary fixed="bottom">
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={COLUMN_KEYS.length}>
                    <TotalsBar totals={totals} rowCount={visibleRows.length} />
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
        </RowMenuContext.Provider>
      </div>
    </>
  );
};
