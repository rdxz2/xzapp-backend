import React, { useMemo, useRef, useState } from 'react';
import { Button, Card, Divider, Dropdown, Empty, Select, Typography, theme } from 'antd';
import type { MenuProps } from 'antd';
import { CheckOutlined, CopyOutlined, DeleteOutlined, EditOutlined, FolderAddOutlined, PlusOutlined, SyncOutlined } from '@ant-design/icons';
import type { BoardMobData, Category } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { useSettings } from '../../../hooks/useSettings';
import { formatTransactionAmount } from '../../../utils/formatters';
import { getExpenseShadeColor, getIncomeShadeColor } from '../../../utils/expenseShade';
import { CategoryLabel } from './CategoryLabel';
import { PaidBadge } from './PaidBadge';
import { RecurringIcon } from './RecurringIcon';
import { TotalsBar } from './TotalsBar';
import { TransactionDrawer } from './TransactionDrawer';
import type { TransactionMutations } from './useTransactionMutations';
import {
  compareLedger,
  computeTotals,
  copyValues,
  defaultDraftDate,
  flattenRows,
  isSelectableCategory,
  toDraftBuffer,
  type DraftBuffer,
  type RowValues,
  type TableRow,
} from './rows';

const { Text } = Typography;

type DrawerState = { row: TableRow | null; initial: RowValues } | null;

interface MobileTransactionListProps {
  boardMobData: BoardMobData;
  mutations: TransactionMutations;
  /** Category filter, shared with the category overview; the list's own filter picks one category */
  categoryFilter: number[];
  onCategoryFilterChange: (categoryIds: number[]) => void;
  onAddCategory: () => void;
  onEditCategory: (category: Category) => void;
}

/**
 * Mobile table view: compact list in ledger order (date, name, amount, paid) with a category filter and totals.
 * The filter's dropdown ends with "Add category" (and "Edit category" while one is selected).
 * Tapping a row opens the edit drawer; long press opens the row menu (Mark as paid/unpaid, Copy, Delete).
 * New rows start in the filtered category when exactly one is filtered.
 */
export const MobileTransactionList: React.FC<MobileTransactionListProps> = ({
  boardMobData,
  mutations,
  categoryFilter,
  onCategoryFilterChange,
  onAddCategory,
  onEditCategory,
}) => {
  const { token } = theme.useToken();
  const { settings } = useSettings();
  const categories = boardMobData.categories;
  const [filterOpen, setFilterOpen] = useState(false);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [saving, setSaving] = useState(false);
  // Typed values of a new-row drawer closed without saving, prefilled into the next one until a row is created
  const draftBufferRef = useRef<DraftBuffer | null>(null);

  const rows = useMemo(
    () =>
      flattenRows(boardMobData)
        .filter((r) => categoryFilter.length === 0 || categoryFilter.includes(r.category.id))
        .sort(compareLedger),
    [boardMobData, categoryFilter],
  );
  const filteredCategory = categoryFilter.length === 1 ? categories.find((c) => c.id === categoryFilter[0]) : undefined;
  const categoryOptions = categories
    .filter((c) => isSelectableCategory(c, boardMobData.mob))
    .map((c) => ({ label: c.name, value: c.id }));

  // Exactly one filtered category open for new rows: new rows start in it
  const draftCategoryId =
    filteredCategory && categoryOptions.some((o) => o.value === filteredCategory.id) ? filteredCategory.id : null;

  const openNew = (initial?: RowValues) =>
    setDrawer({
      row: null,
      initial: initial ?? {
        date: defaultDraftDate(boardMobData.period),
        categoryId: draftCategoryId,
        name: '',
        type: null,
        amount: null,
        is_paid: true,
        is_recurring: false,
        note: '',
        ...draftBufferRef.current,
      },
    });

  // Only changed fields are sent; a failed save closes the drawer too (the month reloads either way)
  const handleSave = async (values: RowValues) => {
    const cleaned = { ...values, name: values.name.trim(), note: values.note.trim() };
    setSaving(true);
    if (drawer?.row) {
      const original = drawer.row.values;
      const change = Object.fromEntries(
        (Object.keys(cleaned) as (keyof RowValues)[])
          .filter((field) => cleaned[field] !== original[field])
          .map((field) => [field, cleaned[field]]),
      ) as Partial<RowValues>;
      await mutations.updateRow(drawer.row, change, 'Transaction updated');
    } else {
      const id = await mutations.createRow(cleaned);
      if (id !== null) draftBufferRef.current = null;
    }
    setSaving(false);
    setDrawer(null);
  };

  const rowMenu = (row: TableRow): MenuProps => ({
    items: [
      {
        key: 'toggle-paid',
        icon: <CheckOutlined />,
        label: row.values.is_paid ? 'Mark as unpaid' : 'Mark as paid',
        onClick: () => void mutations.updateRow(row, { is_paid: !row.values.is_paid }),
      },
      {
        key: 'toggle-recurring',
        icon: <SyncOutlined />,
        label: row.values.is_recurring ? 'Stop recurring' : 'Make recurring',
        onClick: () => void mutations.updateRow(row, { is_recurring: !row.values.is_recurring }),
      },
      { key: 'copy', icon: <CopyOutlined />, label: 'Copy', onClick: () => openNew(copyValues(row.values)) },
      { type: 'divider' },
      { key: 'delete', icon: <DeleteOutlined />, danger: true, label: 'Delete', onClick: () => void mutations.deleteRow(row) },
    ],
    onClick: ({ domEvent }) => domEvent.stopPropagation(),
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <Select<number>
          style={{ flex: 1, minWidth: 0 }}
          allowClear
          placeholder="All categories"
          value={filteredCategory?.id}
          onChange={(id) => onCategoryFilterChange(id === undefined ? [] : [id])}
          options={categories.map((c) => ({ label: c.name, value: c.id, category: c }))}
          optionRender={(option) => <CategoryLabel category={option.data.category} />}
          labelRender={(option) =>
            filteredCategory && option.value === filteredCategory.id ? (
              <CategoryLabel category={filteredCategory} />
            ) : (
              option.label
            )
          }
          open={filterOpen}
          onOpenChange={setFilterOpen}
          popupRender={(menu) => (
            <>
              {menu}
              <Divider style={{ margin: '4px 0' }} />
              <Button
                type="text"
                block
                icon={<FolderAddOutlined />}
                onClick={() => {
                  setFilterOpen(false);
                  onAddCategory();
                }}
              >
                Add category
              </Button>
              {filteredCategory && (
                <Button
                  type="text"
                  block
                  icon={<EditOutlined />}
                  onClick={() => {
                    setFilterOpen(false);
                    onEditCategory(filteredCategory);
                  }}
                >
                  Edit category "{filteredCategory.name}"
                </Button>
              )}
            </>
          )}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => openNew()}>
          Add
        </Button>
      </div>

      <Card size="small" styles={{ body: { padding: 0 } }}>
        {rows.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No transactions" style={{ padding: 16 }} />
        ) : (
          rows.map((row, i) => {
            const amount = Number(row.tx.amount);
            return (
              <Dropdown key={row.key} menu={rowMenu(row)} trigger={['contextMenu']}>
                <div
                  onClick={() => setDrawer({ row, initial: row.values })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    cursor: 'pointer',
                    borderTop: i === 0 ? undefined : `1px solid ${token.colorBorderSecondary}`,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text type="secondary" style={{ fontSize: 11, display: 'block' }}>
                      {row.tx.date} · <CategoryLabel category={row.category} />
                    </Text>
                    <Text strong style={{ fontSize: 13, display: 'block', wordBreak: 'break-word' }}>
                      {row.tx.name}
                      {row.values.is_recurring && <RecurringIcon />}
                    </Text>
                    {row.tx.note && (
                      <Text type="secondary" style={{ fontSize: 11, display: 'block', wordBreak: 'break-word' }}>
                        {row.tx.note}
                      </Text>
                    )}
                  </div>
                  <HumanAmount
                    value={row.tx.amount}
                    fullText={formatTransactionAmount(row.tx.amount)}
                    prefix={amount < 0 ? undefined : '+'}
                    alwaysFull
                    strong
                    style={{
                      fontSize: 13,
                      flexShrink: 0,
                      color:
                        amount < 0 ? getExpenseShadeColor(amount, settings, token) : getIncomeShadeColor(amount, settings, token),
                    }}
                  />
                  <PaidBadge
                    paid={row.values.is_paid}
                    onToggle={() => void mutations.updateRow(row, { is_paid: !row.values.is_paid })}
                  />
                </div>
              </Dropdown>
            );
          })
        )}
      </Card>

      <Card size="small">
        <TotalsBar totals={computeTotals(rows)} rowCount={rows.length} stats={boardMobData.stats} />
      </Card>

      <TransactionDrawer
        initial={drawer?.initial ?? null}
        isNew={!drawer?.row}
        categories={categories}
        categoryOptions={categoryOptions}
        saving={saving}
        onSave={handleSave}
        onDelete={
          drawer?.row
            ? () => {
                const row = drawer.row;
                setDrawer(null);
                if (row) void mutations.deleteRow(row);
              }
            : undefined
        }
        onClose={() => setDrawer(null)}
        onChange={
          drawer && !drawer.row
            ? (values) => {
                draftBufferRef.current = toDraftBuffer(values);
              }
            : undefined
        }
      />
    </div>
  );
};
