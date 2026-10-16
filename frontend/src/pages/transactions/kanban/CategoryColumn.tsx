import { useEffect } from 'react';
import { Card, Typography, Button, Tooltip, Progress, Popover, Divider, Tag, theme } from 'antd';
import { HolderOutlined, EditOutlined, PlusOutlined, LockOutlined } from '@ant-design/icons';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Category, Transaction } from '../../../types';
import type { ActiveFormState, EditingTxState } from '../types';
import { TransactionCard } from './TransactionCard';
import { TransactionAddCard } from './TransactionAddCard';
import { TransactionEditCard } from './TransactionEditCard';
import { HumanAmount } from '../../../components/HumanAmount';
import { useStatusColor } from '../../../utils/statusColor';
import { formatCurrency } from '../../../utils/formatters';
import { useAmountMode } from '../../../hooks/useAmountMode';
import dayjs from 'dayjs';

/** Desktop width of a category column; the board's Add Category button uses it too. */
export const CATEGORY_COLUMN_WIDTH = 420;

const { Text } = Typography;

interface CategoryColumnProps {
  category: Category;
  columnHeight: number;
  isCatDragged: boolean;
  isMobile?: boolean;
  activeForm: ActiveFormState | null;
  editingTx: EditingTxState | null;
  activeCardRef: React.RefObject<HTMLDivElement | null>;
  submittingForm: boolean;
  submittingEdit: boolean;
  /** Newly created transaction to scroll to and highlight */
  highlightedTxId: number | null;
  onOpenEditCategory: (category: Category) => void;
  onOpenAddForm: (categoryId: number, isIncomeCategory?: boolean) => void;
  /** This MOB's allocations across all spending categories (used by the income column) */
  allocatedTotal?: number;
  onStartEditTx: (tx: Transaction, categoryId: number) => void;
  onCopyTx: (categoryId: number, tx: Transaction) => void;
  onDeleteTx: (txId: number) => void;
  onTogglePaid?: (tx: Transaction) => void;
  onActiveFormFieldChange: <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => void;
  onEditingTxFieldChange: <K extends keyof EditingTxState>(field: K, value: EditingTxState[K]) => void;
  onSubmitForm: () => void;
  onCancelForm: () => void;
  onSubmitEdit: () => void;
  onCancelEdit: () => void;
}

export const CategoryColumn: React.FC<CategoryColumnProps> = ({
  category,
  columnHeight,
  isCatDragged,
  isMobile = false,
  activeForm,
  editingTx,
  activeCardRef,
  submittingForm,
  submittingEdit,
  highlightedTxId,
  onOpenEditCategory,
  onOpenAddForm,
  onStartEditTx,
  onCopyTx,
  onDeleteTx,
  onTogglePaid,
  onActiveFormFieldChange,
  onEditingTxFieldChange,
  onSubmitForm,
  onCancelForm,
  onSubmitEdit,
  onCancelEdit,
  allocatedTotal = 0,
}) => {
  const transactions = category.transactions || [];
  const sumAmounts = (predicate: (tx: Transaction) => boolean) =>
    transactions.filter(predicate).reduce((acc, tx) => acc + Number(tx.amount), 0);
  const isIncome = category.is_income;
  const carryover = Number(category.carryover) || 0;

  // Income column: the pool (carry-over + income) minus this month's allocations is "Unallocated".
  // Spending column: carry-over + allocations minus expenses is "Remaining". Paid figures are actual,
  // the bracketed ones include unpaid (planned) rows.
  const incomeAll = isIncome ? sumAmounts(() => true) : 0;
  const incomePaid = isIncome ? sumAmounts((tx) => tx.is_paid !== false) : 0;
  const allocated = isIncome ? allocatedTotal : sumAmounts((tx) => Number(tx.amount) > 0);
  const spentAll = isIncome ? 0 : Math.abs(sumAmounts((tx) => Number(tx.amount) < 0));
  const spentPaid = isIncome ? 0 : Math.abs(sumAmounts((tx) => Number(tx.amount) < 0 && tx.is_paid !== false));

  const funds = isIncome ? carryover + incomeAll : carryover + allocated;
  const remainingUnpaid = isIncome ? funds - allocated : funds - spentAll;
  const remainingPaid = isIncome ? carryover + incomePaid - allocated : funds - spentPaid;
  const showBalance = Math.abs(funds) >= 0.01 || Math.abs(remainingUnpaid) >= 0.01;
  const hasUnpaid = Math.abs(remainingPaid - remainingUnpaid) >= 0.01;
  const toPct = (value: number) => (funds > 0 ? Math.round((Math.max(0, value) / funds) * 100) : 0);
  const remainingPct = toPct(remainingUnpaid);
  const remainingPaidPct = toPct(remainingPaid);

  // Footer: income received (income column) or money spent (spending column)
  const footerPaid = isIncome ? incomePaid : spentPaid;
  const footerAll = isIncome ? incomeAll : spentAll;
  const hasUnpaidFooter = Math.abs(footerAll - footerPaid) >= 0.01;

  const { token } = theme.useToken();
  // Desktop column reorder (the DndContext lives in KanbanBoard.tsx); disabled on mobile
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: category.id,
    disabled: isMobile,
  });
  const { amountMode } = useAmountMode();
  const { getColor } = useStatusColor();
  // Income column (same convention as the stats banner): unallocated is secondary text, red only when
  // over-allocated, and the bar splits the pool into allocated (green) and unallocated (grey).
  // Spending column: colored by the remaining share of funds.
  const progressStrokeColor = isIncome
    ? (remainingUnpaid > -0.01 ? token.colorTextSecondary : token.colorError)
    : getColor(remainingPct, { preset: 'category' });
  const allocatedPct = isIncome && funds > 0
    ? Math.max(0, Math.min(100, Math.round((allocated / funds) * 100)))
    : 0;
  const unallocatedPct = Math.min(100 - allocatedPct, remainingPct);

  const isFormActive = activeForm && activeForm.categoryId === category.id;

  // The add card renders at the top of the list; bring it into view if the list was scrolled down
  useEffect(() => {
    if (isFormActive) {
      activeCardRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [isFormActive, activeCardRef]);

  const breakdownRows: { label: string; value: number }[] = isIncome
    ? [
        { label: 'Carry-over', value: carryover },
        { label: 'Income', value: incomeAll },
        { label: 'Allocated', value: -allocated },
      ]
    : [
        { label: 'Carry-over', value: carryover },
        { label: 'Allocated', value: allocated },
      ];

  const renderBreakdownAmount = (value: number, color?: string) => (
    <div style={{ textAlign: 'right' }}>
      <Text strong style={{ fontSize: 12, color }}>
        <HumanAmount value={value} prefix={value > 0 ? '+' : ''} underline={false} copyable={false} />
      </Text>
      {amountMode === 'compact' && (
        <span style={{ fontSize: 11, color: token.colorTextTertiary, marginLeft: 4 }}>
          ({formatCurrency(value)})
        </span>
      )}
    </div>
  );

  // Hover breakdown of where the column's funds come from (all rows, paid and unpaid)
  const breakdownContent = (
    <div style={{ minWidth: 230, padding: '2px 0' }}>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>{isIncome ? 'Income Pool' : 'Funds'}</div>
      {breakdownRows.map((row) => (
        <div
          key={row.label}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, fontSize: 12 }}
        >
          <Text type="secondary">{row.label}:</Text>
          {renderBreakdownAmount(row.value, row.value < 0 ? token.colorError : row.value > 0 ? token.colorSuccess : undefined)}
        </div>
      ))}
      <Divider style={{ margin: '6px 0' }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
        <Text strong>{isIncome ? 'Unallocated:' : 'Total funds:'}</Text>
        {renderBreakdownAmount(isIncome ? remainingUnpaid : funds, token.colorPrimary)}
      </div>
    </div>
  );

  // Sort transactions by date asc, creation date asc, id asc
  const sortedTransactions = [...transactions].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    const createdDiff = (a.created_at || '').localeCompare(b.created_at || '');
    if (createdDiff !== 0) return createdDiff;
    return a.id - b.id;
  });

  // Group the sorted transactions by date so each date header is shown once
  const transactionGroups: { date: string; transactions: Transaction[] }[] = [];
  for (const tx of sortedTransactions) {
    const lastGroup = transactionGroups[transactionGroups.length - 1];
    if (lastGroup && lastGroup.date === tx.date) {
      lastGroup.transactions.push(tx);
    } else {
      transactionGroups.push({ date: tx.date, transactions: [tx] });
    }
  }

  return (
    <Card
      ref={setNodeRef}
      style={{
        width: isMobile ? '100%' : CATEGORY_COLUMN_WIDTH,
        minWidth: isMobile ? 0 : CATEGORY_COLUMN_WIDTH,
        maxWidth: isMobile ? '100%' : CATEGORY_COLUMN_WIDTH,
        display: 'flex',
        flexDirection: 'column',
        height: columnHeight,
        maxHeight: columnHeight,
        // The default income column is marked with a success-colored top edge
        borderTop: isIncome ? `3px solid ${token.colorSuccess}` : undefined,
        // Sortable position: neighbours slide aside while a column is dragged
        transform: CSS.Translate.toString(transform),
        transition,
        // The dragged column is lifted above its neighbours
        position: 'relative',
        zIndex: isCatDragged ? 1 : undefined,
        boxShadow: isCatDragged ? token.boxShadowSecondary : undefined,
      }}
      styles={{
        header: {
          padding: isMobile ? '8px 10px' : 12,
          minHeight: 'auto',
        },
        body: {
          padding: isMobile ? '8px 10px' : 12,
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
        },
      }}
      title={
        <div style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: 6 }}>
          <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', flex: 1, marginRight: 8 }}>
              {!isMobile && (
                <span
                  ref={setActivatorNodeRef}
                  {...attributes}
                  {...listeners}
                  style={{
                    cursor: isCatDragged ? 'grabbing' : 'grab',
                    touchAction: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: token.colorTextSecondary,
                    height: 20,
                    width: 14,
                    flexShrink: 0,
                  }}
                >
                  <HolderOutlined style={{ fontSize: 13 }} />
                </span>
              )}
              <Tooltip title={category.name}>
                <Text
                  strong
                  ellipsis
                  style={{
                    fontSize: 15,
                    maxWidth: isMobile ? '100%' : 180,
                  }}
                >
                  {category.name}
                </Text>
              </Tooltip>
              {isIncome && (
                <Tooltip title="Your income goes here. It can't be deleted.">
                  <Tag icon={<LockOutlined />} color="success" style={{ marginInlineEnd: 0, flexShrink: 0 }}>
                    Default
                  </Tag>
                </Tooltip>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined style={{ fontSize: 12 }} />}
                disabled={!!isFormActive}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenAddForm(category.id, isIncome);
                }}
                style={{ height: 22, fontSize: 12 }}
              >
                Add
              </Button>
              <Button
                type="text"
                size="small"
                icon={<EditOutlined style={{ fontSize: 12 }} />}
                aria-label="Edit category"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenEditCategory(category);
                }}
                style={{ width: 22, height: 22, padding: 0 }}
              />
            </div>
          </div>

          {showBalance && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {isIncome ? 'Unallocated' : 'Remaining'}:{' '}
                  <HumanAmount
                    value={remainingPaid}
                    strong
                    style={{ fontSize: 11, color: progressStrokeColor }}
                  />
                  {hasUnpaid && (
                    <HumanAmount
                      value={remainingUnpaid}
                      prefix="("
                      suffix=")"
                      strong
                      style={{
                        color: progressStrokeColor,
                        opacity: 0.5,
                        marginLeft: 4,
                        fontSize: 11,
                      }}
                    />
                  )}
                  {' / '}
                  <Popover content={breakdownContent} trigger="hover" placement="bottomRight">
                    <span style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                      <HumanAmount value={funds} style={{ fontSize: 11 }} />
                    </span>
                  </Popover>
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: progressStrokeColor,
                    flexShrink: 0,
                    marginLeft: 6,
                  }}
                >
                  {remainingPaidPct}%
                  {hasUnpaid && <span style={{ opacity: 0.5, marginLeft: 4 }}>({remainingPct}%)</span>}
                </Text>
              </div>
              {isIncome ? (
                <Progress
                  percent={allocatedPct + unallocatedPct}
                  success={{ percent: allocatedPct, strokeColor: token.colorSuccess }}
                  showInfo={false}
                  size="small"
                  strokeColor={token.colorTextQuaternary}
                  style={{ margin: 0 }}
                />
              ) : (
                <Progress
                  percent={Math.max(0, Math.min(100, remainingPct))}
                  showInfo={false}
                  size="small"
                  strokeColor={progressStrokeColor}
                  style={{ margin: 0 }}
                />
              )}
            </div>
          )}
        </div>
      }
    >
      {/* Scrollable transaction list; the total footer below stays pinned */}
      <div
        className="category-card-body"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          scrollbarWidth: 'thin',
          scrollbarColor: `${token.colorTextPlaceholder} ${token.colorBgContainer}`,
        }}
      >
        {/* In-place creation form opened from the header "Add" button */}
        {isFormActive && (
          <div style={{ marginBottom: 10 }}>
            <TransactionAddCard
              cardRef={activeCardRef}
              activeForm={activeForm}
              isIncomeCategory={isIncome}
              submitting={submittingForm}
              onFieldChange={onActiveFormFieldChange}
              onSubmit={onSubmitForm}
              onCancel={onCancelForm}
            />
          </div>
        )}

        {/* One card per date (date on top), transactions listed as rows inside, ordered by date asc, creation date asc */}
        {transactionGroups.map((group) => (
          <Card
            key={group.date}
            size="small"
            style={{
              marginBottom: 8,
              background: token.colorBgContainer,
              border: `1px solid ${token.colorBorderSecondary}`,
            }}
            styles={{ body: { padding: '6px 8px' } }}
          >
            <Text
              type="secondary"
              style={{
                fontSize: 11,
                fontWeight: 600,
                display: 'block',
                marginBottom: 2,
                lineHeight: '14px',
              }}
            >
              {dayjs(group.date).format('YYYY-MM-DD')}
            </Text>
            {group.transactions.map((tx) => {
              const isEditingThisTx = editingTx?.id === tx.id;

              if (isEditingThisTx && editingTx) {
                return (
                  <TransactionEditCard
                    key={`edit-${tx.id}`}
                    cardRef={activeCardRef}
                    editingTx={editingTx}
                    isIncomeCategory={isIncome}
                    submitting={submittingEdit}
                    onFieldChange={onEditingTxFieldChange}
                    onSubmit={onSubmitEdit}
                    onCancel={onCancelEdit}
                  />
                );
              }

              return (
                <TransactionCard
                  key={tx.id}
                  tx={tx}
                  categoryId={category.id}
                  highlighted={highlightedTxId === tx.id}
                  onClick={() => onStartEditTx(tx, category.id)}
                  onCopy={() => onCopyTx(category.id, tx)}
                  onDelete={() => onDeleteTx(tx.id)}
                  onTogglePaid={onTogglePaid ? () => onTogglePaid(tx) : undefined}
                />
              );
            })}
          </Card>
        ))}

        {sortedTransactions.length === 0 && !isFormActive && (
          <div
            style={{
              textAlign: 'center',
              padding: '28px 8px',
              color: token.colorTextQuaternary,
              fontSize: 13,
            }}
          >
            No transactions yet
          </div>
        )}
      </div>

      {/* Grand Total Footer Card (pinned to the column bottom) */}
      <Card
        size="small"
        style={{
          marginTop: isMobile ? 6 : 10,
          flexShrink: 0,
          background: token.colorFillAlter,
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: 6,
        }}
        styles={{
          body: {
            padding: '6px 10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          },
        }}
      >
        <Text
          type="secondary"
          style={{
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          {isIncome ? 'Total income:' : 'Spent:'}
        </Text>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <HumanAmount
            value={footerPaid}
            strong
            style={{ color: isIncome ? token.colorSuccess : token.colorError, fontSize: 13 }}
          />
          {hasUnpaidFooter && (
            <HumanAmount
              value={footerAll}
              prefix="("
              suffix=")"
              strong
              style={{ color: isIncome ? token.colorSuccess : token.colorError, opacity: 0.5, marginLeft: 4, fontSize: 13 }}
            />
          )}
        </div>
      </Card>
    </Card>
  );
};
