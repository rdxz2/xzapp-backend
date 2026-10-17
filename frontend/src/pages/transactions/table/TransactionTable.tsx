import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { App, Button, ConfigProvider, Dropdown, Popover, Table, Typography, theme } from 'antd';
import type { MenuProps, TableColumnsType, TableProps } from 'antd';
import {
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import type { BoardMobData, Category } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { useSettings } from '../../../hooks/useSettings';
import { formatTransactionAmount } from '../../../utils/formatters';
import { getExpenseShadeColor, getIncomeShadeColor } from '../../../utils/expenseShade';
import { useTableHeight } from './useTableHeight';
import { CategoryLabel } from './CategoryLabel';
import { CellEditor, type Move } from './CellEditor';
import { PaidBadge } from './PaidBadge';
import { RecurringIcon } from './RecurringIcon';
import { TotalsBar } from './TotalsBar';
import type { TransactionMutations } from './useTransactionMutations';
import {
  COLUMN_KEYS,
  EMPTY_FILTERS,
  computeTotals,
  copyValues,
  defaultDraftDate,
  effectiveType,
  flattenRows,
  isDraftComplete,
  isSelectableCategory,
  orderRows,
  signedAmount,
  toDraftBuffer,
  type ColKey,
  type DraftBuffer,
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
  amount: 'Amount',
  note: 'Note',
};

// Name takes the remaining width
const COLUMN_WIDTHS: Partial<Record<ColKey, number>> = {
  date: 130,
  category: 170,
  // Fits the amount and the paid badge
  amount: 210,
  note: 240,
};

const KIND_FILTER_VALUES: RowKind[] = ['income', 'deduction', 'allocation', 'expense'];

// Tree filter of the Amount column; only the leaf values are used (parent keys are ignored)
const AMOUNT_FILTERS = [
  {
    text: 'Type',
    value: 'type',
    children: [
      { text: 'Income', value: 'income' },
      { text: 'Deduction', value: 'deduction' },
      { text: 'Allocation', value: 'allocation' },
      { text: 'Expense', value: 'expense' },
    ],
  },
  {
    text: 'Status',
    value: 'status',
    children: [
      { text: 'Paid', value: 'paid' },
      { text: 'Unpaid', value: 'unpaid' },
    ],
  },
];

const ARROW_MOVES: Record<string, Move> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

// Clicks in antd popups (portals) and modals do not count as outside the grid
const POPUP_SELECTOR =
  '.ant-picker-dropdown, .ant-select-dropdown, .ant-dropdown, .ant-popover, .ant-message, .ant-notification, .ant-modal-root';

// Denser than antd's small table: less vertical cell padding, so more rows fit on screen
const TABLE_THEME = { components: { Table: { cellPaddingBlockSM: 4 } } };

// Header, pinned totals row and borders around the scrolling body, subtracted from the space left for the grid so
// it ends level with the category panel. Measured once rendered (the totals row wraps on narrow screens).
const DEFAULT_CHROME_HEIGHT = 31 + 33;

// Usage tips, listed by the help button next to "Add transaction"
const TABLE_TIPS = [
  'Click a cell or press Enter to edit it',
  'A negative amount is an expense (or a deduction in the income category)',
  'Enter or Tab saves, Esc cancels',
  'Arrow keys move the selection',
  'Space toggles paid',
  'Delete clears a note, or deletes the row after asking',
  'Ctrl/Cmd-click rows (or tick their boxes) to select several, Shift-click to select a range',
  'Right-click a row for more actions; on a selected row they apply to every selected row',
  'Make a row recurring (right-click) to copy it into next month as an unpaid row',
  'Esc clears the selection',
];

// Width of the row selection (checkbox) column
const SELECTION_COLUMN_WIDTH = 40;

// "transaction" / "3 transactions"
const countLabel = (count: number) => `${count} ${count === 1 ? 'transaction' : 'transactions'}`;

// How long a newly created row stays highlighted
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

/**
 * Selected cell and edit mode, kept outside React state so moving the selection does not re-render the
 * table: the outline is painted straight onto the cell and only the cell that starts or stops editing
 * re-renders (`GridCell` subscribes to it).
 */
interface Selection {
  active: Cell | null;
  editing: boolean;
}

const createSelectionStore = () => {
  let state: Selection = { active: null, editing: false };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (next: Selection) => {
      state = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

type SelectionStore = ReturnType<typeof createSelectionStore>;

interface GridContextValue {
  store: SelectionStore;
  getCategoryOptions: () => { label: string; value: number }[];
  finishEdit: (cell: Cell, change: Partial<RowValues> | null, move: Move) => void;
  /** Click on a row's paid badge: selects its amount cell and toggles paid */
  clickPaid: (key: RowKey) => void;
}

const GridContext = createContext<GridContextValue | null>(null);

const CellDisplay: React.FC<{ gridRow: GridRow; col: ColKey }> = ({ gridRow, col }) => {
  const grid = useContext(GridContext);
  const { token } = theme.useToken();
  const { settings } = useSettings();
  const { values, category } = gridRow;
  const type = effectiveType(values, category);
  const placeholder = (text: string) => <span style={{ color: token.colorTextPlaceholder }}>{text}</span>;
  switch (col) {
    case 'date':
      return values.date;
    case 'category':
      return category ? <CategoryLabel category={category} /> : placeholder('Category');
    case 'name':
      return values.name ? (
        <>
          <Text strong>{values.name}</Text>
          {values.is_recurring && <RecurringIcon />}
        </>
      ) : (
        placeholder('Name')
      );
    case 'amount': {
      const amount = values.amount === null ? null : signedAmount(values.amount, type);
      return (
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
          {amount === null ? (
            placeholder('Amount')
          ) : (
            <HumanAmount
              value={amount}
              fullText={formatTransactionAmount(amount)}
              prefix={amount < 0 ? undefined : '+'}
              alwaysFull
              strong
              tabIndex={-1}
              style={{
                color: amount < 0 ? getExpenseShadeColor(amount, settings, token) : getIncomeShadeColor(amount, settings, token),
              }}
            />
          )}
          <PaidBadge paid={values.is_paid} onToggle={grid ? () => grid.clickPaid(gridRow.key) : undefined} />
        </span>
      );
    }
    case 'note':
      return <Text type="secondary">{values.note}</Text>;
  }
};

const noSubscription = () => () => {};

/** Table cell content: re-renders on its own when it starts or stops editing. */
const GridCell: React.FC<{ gridRow: GridRow; col: ColKey }> = ({ gridRow, col }) => {
  const grid = useContext(GridContext);
  const isEditing = useSyncExternalStore(grid?.store.subscribe ?? noSubscription, () => {
    const state = grid?.store.get();
    return !!state?.editing && state.active?.row === gridRow.key && state.active.col === col;
  });
  if (!grid || !isEditing) return <CellDisplay gridRow={gridRow} col={col} />;
  return (
    <CellEditor
      col={col}
      values={gridRow.values}
      category={gridRow.category}
      categoryOptions={grid.getCategoryOptions()}
      onFinish={(change, move) => grid.finishEdit({ row: gridRow.key, col }, change, move)}
    />
  );
};

interface TransactionTableProps {
  boardMobData: BoardMobData;
  mutations: TransactionMutations;
  /** Category filter, shared with the category overview */
  categoryFilter: number[];
  onCategoryFilterChange: (categoryIds: number[]) => void;
}

/**
 * Desktop table view: one spreadsheet-like grid of the month's transactions. Click a cell (or press Enter)
 * to edit it; each cell saves on its own. Arrow keys and Tab move the selection. Rows keep their place
 * while editing and are only re-sorted when a sort or filter changes (mount with a board/month `key`). With exactly
 * one category filtered, new rows start in that category. Rows can be multi-selected (checkboxes, Ctrl/Cmd-click,
 * Shift-click); the right-click menu of a selected row applies to every selected row.
 */
export const TransactionTable: React.FC<TransactionTableProps> = ({
  boardMobData,
  mutations,
  categoryFilter,
  onCategoryFilterChange,
}) => {
  const { token } = theme.useToken();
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
  // The category filter comes from the parent; the type and paid filters are local.
  const [sort, setSort] = useState<SortState>(null);
  const [localFilters, setLocalFilters] = useState<FilterState>(EMPTY_FILTERS);
  const filters: FilterState = { ...localFilters, category: categoryFilter };
  const [order, setOrder] = useState(() => ({
    ids: orderRows(rows, null, filters, categories),
    known: new Set(rows.map((r) => r.key)),
  }));
  const reorder = (nextSort: SortState, nextFilters: FilterState) =>
    setOrder({ ids: orderRows(rows, nextSort, nextFilters, categories), known: new Set(rows.map((r) => r.key)) });

  // A category filter set from outside (the category overview) re-orders the rows like a header filter change
  const [orderedCategoryFilter, setOrderedCategoryFilter] = useState(categoryFilter);
  if (orderedCategoryFilter !== categoryFilter) {
    setOrderedCategoryFilter(categoryFilter);
    reorder(sort, filters);
  }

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
  // Typed values of a draft closed with Esc, prefilled into the next new row until one is created
  const draftBufferRef = useRef<DraftBuffer | null>(null);

  const gridRows: GridRow[] = [
    ...(draft
      ? [{ key: 'draft' as const, values: draft, category: categories.find((c) => c.id === draft.categoryId) ?? null, row: null }]
      : []),
    ...visibleRows.map((row) => ({ key: row.key, values: row.values, category: row.category, row })),
  ];

  const [store] = useState(createSelectionStore);

  // Multi-selected rows; only rows still listed count (deleted or filtered-out rows drop out)
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const selectionAnchorRef = useRef<number | null>(null);
  const selectedRows = useMemo(() => {
    const selected = new Set(selectedIds);
    return visibleRows.filter((r) => selected.has(r.key));
  }, [selectedIds, visibleRows]);
  const toggleRowSelected = (key: number) => {
    selectionAnchorRef.current = key;
    const keys = selectedRows.map((r) => r.key);
    setSelectedIds(keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
  };
  // Adds the rows from the last toggled row to this one
  const selectRangeTo = (key: number) => {
    const keys = visibleRows.map((r) => r.key);
    const anchor = selectionAnchorRef.current;
    const from = anchor === null ? -1 : keys.indexOf(anchor);
    const to = keys.indexOf(key);
    if (from < 0) {
      toggleRowSelected(key);
      return;
    }
    const range = keys.slice(Math.min(from, to), Math.max(from, to) + 1);
    setSelectedIds([...new Set([...selectedRows.map((r) => r.key), ...range])]);
  };
  const clearRowSelection = () => {
    selectionAnchorRef.current = null;
    setSelectedIds([]);
  };

  const [highlightedIds, setHighlightedIds] = useState<number[]>([]);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const tableHeight = useTableHeight(gridRef, gridRows.length);
  const [chromeHeight, setChromeHeight] = useState(DEFAULT_CHROME_HEIGHT);
  useLayoutEffect(() => {
    const table = gridRef.current?.querySelector<HTMLElement>('.ant-table');
    const body = table?.querySelector<HTMLElement>('.ant-table-body');
    if (!table || !body || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setChromeHeight(table.offsetHeight - body.offsetHeight));
    observer.observe(table);
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  const highlight = (ids: number[]) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedIds(ids);
    highlightTimerRef.current = setTimeout(() => setHighlightedIds([]), HIGHLIGHT_DURATION_MS);
  };

  const saveDraft = async () => {
    const values = draftRef.current;
    if (!values || !isDraftComplete(values)) return;
    setDraft(null);
    const id = await mutations.createRow(values);
    if (id !== null) draftBufferRef.current = null;
    // Keep what was typed when creating failed
    if (id === null) {
      if (!draftRef.current) setDraft(values);
      return;
    }
    highlight([id]);
  };

  const cellElement = (cell: Cell) =>
    gridRef.current?.querySelector<HTMLElement>(`[data-cell="${cell.row}:${cell.col}"]`) ?? null;

  // Outline of the selected cell, set on the element directly (React never sets boxShadow on cells)
  const paintedCellRef = useRef<HTMLElement | null>(null);
  const paintSelection = () => {
    const { active } = store.get();
    const element = active ? cellElement(active) : null;
    if (paintedCellRef.current && paintedCellRef.current !== element) paintedCellRef.current.style.boxShadow = '';
    if (element) element.style.boxShadow = `inset 0 0 0 2px ${token.colorPrimary}`;
    paintedCellRef.current = element;
  };

  // Outside edit mode the grid holds keyboard focus and the selected cell stays scrolled into view
  const setSelection = (next: Selection) => {
    store.set(next);
    paintSelection();
    if (next.active && !next.editing) {
      if (document.activeElement !== gridRef.current) gridRef.current?.focus({ preventScroll: true });
      cellElement(next.active)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const select = (next: Cell | null, edit = false) => {
    const prev = store.get().active;
    setSelection({ active: next, editing: edit && next !== null });
    if (prev?.row === 'draft' && next?.row !== 'draft') void saveDraft();
  };

  // Re-rendered rows (reload, sort, draft) may bring a new cell element
  useLayoutEffect(() => {
    paintSelection();
  });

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

  // Tab keeps editing along the row; Enter (and Tab onto the next row) only moves the selection
  const finishEdit = (cell: Cell, change: Partial<RowValues> | null, move: Move) => {
    if (change) applyChange(cell.row, change);
    if (!move) {
      setSelection({ ...store.get(), editing: false });
      return;
    }
    const next = moveFrom(cell, move);
    const sameCell = next.row === cell.row && next.col === cell.col;
    select(next, (move === 'left' || move === 'right') && next.row === cell.row && !sameCell);
  };

  // Esc keeps what was typed for the next new row; Delete drops it
  const discardDraft = (keepTyped: boolean) => {
    draftBufferRef.current = keepTyped && draftRef.current ? toDraftBuffer(draftRef.current) : null;
    setDraft(null);
    if (store.get().active?.row === 'draft') select(null);
  };

  const openDraft = (initial?: RowValues) => {
    if (!initial && draftRef.current) {
      select({ row: 'draft', col: draftRef.current.categoryId === null ? 'category' : 'name' }, true);
      return;
    }
    // Copying while a complete draft is open saves that draft first
    if (draftRef.current) void saveDraft();
    // With exactly one category filtered (and open for new rows), the draft starts in it
    const filtered = categoryFilter.length === 1 ? categoryFilter[0] : null;
    const categoryId = categoryOptions.some((o) => o.value === filtered) ? filtered : null;
    const next = initial ?? {
      date: defaultDraftDate(boardMobData.period),
      categoryId,
      name: '',
      type: null,
      amount: null,
      is_paid: true,
      is_recurring: false,
      note: '',
      ...draftBufferRef.current,
    };
    setDraft(next);
    select({ row: 'draft', col: next.categoryId === null ? 'category' : 'name' }, true);
  };

  const deleteRow = (row: TableRow) => {
    const cell = store.get().active;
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
      discardDraft(false);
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
    const { active: cell, editing } = store.get();
    // Keys from portals rendered by the table (filter dropdowns, row menu) bubble here too
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (e.key === 'Escape' && !editing && selectedRows.length > 0) clearRowSelection();
    // Keys on a focused row checkbox are its own
    if (!cell || editing || e.target instanceof HTMLInputElement) return;
    const arrow = ARROW_MOVES[e.key];
    if (arrow) {
      e.preventDefault();
      select(moveFrom(cell, arrow));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      select(moveFrom(cell, e.shiftKey ? 'left' : 'right'));
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      setSelection({ active: cell, editing: true });
    } else if (e.key === ' ') {
      e.preventDefault();
      togglePaid(cell.row);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (cell.row === 'draft') discardDraft(true);
      else select(null);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      deleteAtCell(cell);
    }
  };

  // A click outside the grid ends editing (an open text editor saves through its blur) and clears the selection
  const selectRef = useRef(select);
  useEffect(() => {
    selectRef.current = select;
  });
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!store.get().active) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (gridRef.current?.contains(target) || target.closest(POPUP_SELECTOR)) return;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      selectRef.current(null);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [store]);

  // Scroll just-created rows into view (the first one) and blink their cells
  const blinkedIdsRef = useRef<number[]>([]);
  useEffect(() => {
    if (highlightedIds.length === 0 || blinkedIdsRef.current === highlightedIds) return;
    const trs = highlightedIds
      .map((id) => gridRef.current?.querySelector<HTMLElement>(`tr[data-row-key="${id}"]`))
      .filter((tr): tr is HTMLElement => !!tr);
    if (trs.length === 0) return;
    blinkedIdsRef.current = highlightedIds;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    trs[0].scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    trs.forEach((tr) =>
      tr.querySelectorAll('td').forEach((td) =>
        td.animate(
          [{ backgroundColor: token.colorBgContainer }, { backgroundColor: token.colorPrimaryBg }, { backgroundColor: token.colorBgContainer }],
          { duration: 500, iterations: reduceMotion ? 1 : 2, easing: 'ease-in-out' },
        ),
      ),
    );
  }, [highlightedIds, visibleRows, token.colorBgContainer, token.colorPrimaryBg]);

  const copyRows = async (targets: TableRow[]) => {
    const ids = await mutations.createRows(targets.map((r) => copyValues(r.values)));
    if (ids.length > 0) highlight(ids);
  };

  const confirmDeleteRows = (targets: TableRow[]) =>
    modal.confirm({
      title: `Delete ${countLabel(targets.length)}?`,
      content: 'The selected transactions will be deleted.',
      okText: 'Delete',
      okButtonProps: { danger: true },
      onOk: () => {
        const ids = new Set(targets.map((r) => r.key));
        const cell = store.get().active;
        if (cell && typeof cell.row === 'number' && ids.has(cell.row)) select(null);
        setSelectedIds(selectedRows.filter((r) => !ids.has(r.key)).map((r) => r.key));
        return mutations.deleteRows(targets);
      },
      afterClose: () => gridRef.current?.focus({ preventScroll: true }),
    });

  // On a selected row the menu acts on every selected row, otherwise on that row alone
  const getRowMenu = (key: number): MenuProps | null => {
    const row = rowsById.get(key);
    if (!row) return null;
    const isSelected = selectedRows.some((r) => r.key === key);
    const targets = isSelected ? selectedRows : [row];
    if (targets.length === 1) {
      return {
        items: [
          {
            key: 'toggle-paid',
            icon: <CheckOutlined />,
            label: row.values.is_paid ? 'Mark as unpaid' : 'Mark as paid',
            onClick: () => togglePaid(row.key),
          },
          {
            key: 'toggle-recurring',
            icon: <SyncOutlined />,
            label: row.values.is_recurring ? 'Stop recurring' : 'Make recurring',
            onClick: () => void mutations.updateRow(row, { is_recurring: !row.values.is_recurring }),
          },
          { key: 'copy', icon: <CopyOutlined />, label: 'Copy', onClick: () => openDraft(copyValues(row.values)) },
          { type: 'divider' },
          { key: 'delete', icon: <DeleteOutlined />, danger: true, label: 'Delete', onClick: () => void deleteRow(row) },
        ],
        // Menu clicks bubble through the React tree (despite the portal) to the cells below
        onClick: ({ domEvent }) => domEvent.stopPropagation(),
      };
    }
    const count = countLabel(targets.length);
    const unpaid = targets.filter((r) => !r.values.is_paid);
    const paid = targets.filter((r) => r.values.is_paid);
    const oneOff = targets.filter((r) => !r.values.is_recurring);
    const recurring = targets.filter((r) => r.values.is_recurring);
    const items: MenuProps['items'] = [
      ...(unpaid.length > 0
        ? [
            {
              key: 'mark-paid',
              icon: <CheckOutlined />,
              label: `Mark ${count} as paid`,
              onClick: () => void mutations.updateRows(unpaid, { is_paid: true }),
            },
          ]
        : []),
      ...(paid.length > 0
        ? [
            {
              key: 'mark-unpaid',
              icon: <CheckOutlined />,
              label: `Mark ${count} as unpaid`,
              onClick: () => void mutations.updateRows(paid, { is_paid: false }),
            },
          ]
        : []),
      ...(oneOff.length > 0
        ? [
            {
              key: 'make-recurring',
              icon: <SyncOutlined />,
              label: `Make ${count} recurring`,
              onClick: () => void mutations.updateRows(oneOff, { is_recurring: true }),
            },
          ]
        : []),
      ...(recurring.length > 0
        ? [
            {
              key: 'stop-recurring',
              icon: <SyncOutlined />,
              label: `Stop ${count} recurring`,
              onClick: () => void mutations.updateRows(recurring, { is_recurring: false }),
            },
          ]
        : []),
      { key: 'copy', icon: <CopyOutlined />, label: `Copy ${count}`, onClick: () => void copyRows(targets) },
      { key: 'clear-selection', icon: <CloseOutlined />, label: 'Clear selection', onClick: clearRowSelection },
      { type: 'divider' },
      { key: 'delete', icon: <DeleteOutlined />, danger: true, label: `Delete ${count}`, onClick: () => confirmDeleteRows(targets) },
    ];
    return { items, onClick: ({ domEvent }) => domEvent.stopPropagation() };
  };

  const handleCellClick = (e: React.MouseEvent<HTMLElement>, cell: Cell) => {
    const { active, editing } = store.get();
    const isEditing = editing && active?.row === cell.row && active.col === cell.col;
    // Ignore clicks bubbling from portals (select options, date panel) and from the open editor
    if (!e.currentTarget.contains(e.target as Node) || isEditing) return;
    // Ctrl/Cmd-click toggles the row in the multi-selection, Shift-click selects a range; neither edits
    if (cell.row !== 'draft' && (e.metaKey || e.ctrlKey || e.shiftKey)) {
      if (e.shiftKey) selectRangeTo(cell.row);
      else toggleRowSelected(cell.row);
      select(cell);
      return;
    }
    select(cell, true);
  };

  const clickPaid = (key: RowKey) => {
    select({ row: key, col: 'amount' });
    togglePaid(key);
  };

  // Stable context for the cells; calls go to the latest render's handlers
  const latestRef = useRef({ finishEdit, clickPaid, categoryOptions });
  useLayoutEffect(() => {
    latestRef.current = { finishEdit, clickPaid, categoryOptions };
  });
  const gridContext = useMemo<GridContextValue>(
    () => ({
      store,
      getCategoryOptions: () => latestRef.current.categoryOptions,
      finishEdit: (cell, change, move) => latestRef.current.finishEdit(cell, change, move),
      clickPaid: (key) => latestRef.current.clickPaid(key),
    }),
    [store],
  );

  const columns: TableColumnsType<GridRow> = COLUMN_KEYS.map((col) => ({
    key: col,
    title: COLUMN_TITLES[col],
    width: COLUMN_WIDTHS[col],
    align: col === 'amount' ? 'right' : undefined,
    sorter: true,
    sortOrder: sort?.field === col ? sort.order : null,
    ...(col === 'category' && {
      filters: categories.map((c) => ({ text: <CategoryLabel category={c} />, value: c.id })),
      filteredValue: filters.category,
    }),
    // Amount filters both the type (from the sign) and paid status
    ...(col === 'amount' && {
      filters: AMOUNT_FILTERS,
      filterMode: 'tree' as const,
      filteredValue: [...filters.type, ...filters.is_paid],
    }),
    render: (_: unknown, gridRow: GridRow) => <GridCell gridRow={gridRow} col={col} />,
    onCell: (gridRow: GridRow) =>
      ({
        'data-cell': `${gridRow.key}:${col}`,
        onClick: (e: React.MouseEvent<HTMLElement>) => handleCellClick(e, { row: gridRow.key, col }),
        // Shift-click selects rows, not text
        onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
          if (e.shiftKey) e.preventDefault();
        },
        style: {
          cursor: 'pointer',
          background: gridRow.key === 'draft' ? token.colorFillQuaternary : undefined,
        },
      }) as React.TdHTMLAttributes<HTMLTableCellElement>,
  }));

  const handleTableChange: TableProps<GridRow>['onChange'] = (_pagination, tableFilters, sorter) => {
    const s = Array.isArray(sorter) ? sorter[0] : sorter;
    const nextSort: SortState = s?.order && s.columnKey ? { field: s.columnKey as SortField, order: s.order } : null;
    const amountFilters = (tableFilters.amount ?? []) as string[];
    const nextFilters: FilterState = {
      category: (tableFilters.category ?? []) as number[],
      type: amountFilters.filter((v): v is RowKind => (KIND_FILTER_VALUES as string[]).includes(v)),
      is_paid: amountFilters.filter((v): v is 'paid' | 'unpaid' => v === 'paid' || v === 'unpaid'),
    };
    setSort(nextSort);
    setLocalFilters(nextFilters);
    reorder(nextSort, nextFilters);
    // Already ordered with it: the parent's update must not re-order again
    setOrderedCategoryFilter(nextFilters.category);
    onCategoryFilterChange(nextFilters.category);
  };

  const totals = computeTotals(visibleRows);

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => openDraft()}>
          Add transaction
        </Button>
        <Popover
          trigger="click"
          placement="bottomLeft"
          title="How to use the table"
          content={
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              {TABLE_TIPS.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ol>
          }
        >
          <Button type="text" icon={<QuestionCircleOutlined />} aria-label="How to use the table" />
        </Popover>
      </div>
      <div ref={gridRef} tabIndex={0} onKeyDown={handleGridKeyDown} style={{ outline: 'none' }}>
        <GridContext.Provider value={gridContext}>
          <RowMenuContext.Provider value={getRowMenu}>
            <ConfigProvider theme={TABLE_THEME}>
              <Table<GridRow>
                size="small"
                bordered
                rowKey={(r) => String(r.key)}
                columns={columns}
                dataSource={gridRows}
                components={TABLE_COMPONENTS}
                rowSelection={{
                  columnWidth: SELECTION_COLUMN_WIDTH,
                  selectedRowKeys: selectedRows.map((r) => String(r.key)),
                  getCheckboxProps: (r) => ({ disabled: r.key === 'draft' }),
                  onChange: (keys) => {
                    const ids = keys.map(Number).filter((id) => !Number.isNaN(id));
                    const added = ids.find((id) => !selectedRows.some((r) => r.key === id));
                    if (added !== undefined) selectionAnchorRef.current = added;
                    setSelectedIds(ids);
                  },
                }}
                pagination={false}
                tableLayout="fixed"
                scroll={{ x: 900, y: Math.max(tableHeight - chromeHeight, 200) }}
                showSorterTooltip={false}
                onChange={handleTableChange}
                locale={{ emptyText: 'No transactions this month' }}
                summary={() => (
                  <Table.Summary fixed="bottom">
                    <Table.Summary.Row>
                      <Table.Summary.Cell index={0} colSpan={COLUMN_KEYS.length + 1}>
                        <TotalsBar totals={totals} rowCount={visibleRows.length} stats={boardMobData.stats} />
                      </Table.Summary.Cell>
                    </Table.Summary.Row>
                  </Table.Summary>
                )}
              />
            </ConfigProvider>
          </RowMenuContext.Provider>
        </GridContext.Provider>
      </div>
    </>
  );
};
