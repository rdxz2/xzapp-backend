import { useEffect } from 'react';
import { Card, Typography, Button, Tooltip, Progress, Popover, Divider, theme } from 'antd';
import { HolderOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { Category, Transaction } from '../../types';
import type { ActiveFormState, EditingTxState } from './types';
import { TransactionCard } from './TransactionCard';
import { TransactionAddCard } from './TransactionAddCard';
import { TransactionEditCard } from './TransactionEditCard';
import { HumanAmount } from '../../components/HumanAmount';
import { useStatusColor } from '../../utils/statusColor';
import { formatCurrency } from '../../utils/formatters';
import { useAmountMode } from '../../hooks/useAmountMode';
import dayjs from 'dayjs';

const { Text } = Typography;

interface CategoryColumnProps {
  category: Category;
  columnHeight: number;
  isCatDragged: boolean;
  isCatDropTarget: boolean;
  isMobile?: boolean;
  activeForm: ActiveFormState | null;
  editingTx: EditingTxState | null;
  activeCardRef: React.RefObject<HTMLDivElement | null>;
  submittingForm: boolean;
  submittingEdit: boolean;
  onCategoryDragStart: (e: React.DragEvent, categoryId: number) => void;
  onCategoryDragEnd: () => void;
  onCategoryDragOver: (e: React.DragEvent, categoryId: number) => void;
  onCategoryDragLeave: (e: React.DragEvent, categoryId: number) => void;
  onCategoryDrop: (e: React.DragEvent, categoryId: number) => void;
  onOpenEditCategory: (category: Category) => void;
  onOpenAddForm: (categoryId: number) => void;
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
  isCatDropTarget,
  isMobile = false,
  activeForm,
  editingTx,
  activeCardRef,
  submittingForm,
  submittingEdit,
  onCategoryDragStart,
  onCategoryDragEnd,
  onCategoryDragOver,
  onCategoryDragLeave,
  onCategoryDrop,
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
}) => {
  const baseBudget = category.monthly_budget ? Number(category.monthly_budget) : 0;
  const carryover = category.starting_balance ? Number(category.starting_balance) : 0;
  // Income transactions (paid and unpaid) raise the quota of a budgeted category, as in the backend
  const extraIncome = (category.transactions || [])
    .filter((tx) => Number(tx.amount) > 0)
    .reduce((acc, tx) => acc + Number(tx.amount), 0);
  const plannedBudget = baseBudget + carryover;
  const totalBudget = plannedBudget > 0 ? plannedBudget + extraIncome : 0;
  const hasExtraIncome = totalBudget > 0 && extraIncome > 0;

  // Paid spent: only paid transactions
  const paidSpent = Math.abs(
    (category.transactions || [])
      .filter((tx) => Number(tx.amount) < 0 && tx.is_paid)
      .reduce((acc, tx) => acc + Number(tx.amount), 0)
  );
  // Unpaid spent: all expense transactions
  const unpaidSpent = Math.abs(
    (category.transactions || [])
      .filter((tx) => Number(tx.amount) < 0)
      .reduce((acc, tx) => acc + Number(tx.amount), 0)
  );

  const remainingPaid = totalBudget > 0 ? (totalBudget - paidSpent) : -paidSpent;
  const remainingUnpaid = totalBudget > 0 ? (totalBudget - unpaidSpent) : -unpaidSpent;
  const hasUnpaid = Math.abs(remainingPaid - remainingUnpaid) >= 0.01;
  const hasUnpaidSpent = Math.abs(unpaidSpent - paidSpent) >= 0.01;
  const remainingPct = totalBudget > 0 ? Math.round((Math.max(0, remainingUnpaid) / totalBudget) * 100) : 0;

  const { token } = theme.useToken();
  const { amountMode } = useAmountMode();
  const { getColor } = useStatusColor();
  const progressStrokeColor = getColor(remainingPct, { preset: 'category' });

  const isFormActive = activeForm && activeForm.categoryId === category.id;

  // The add card renders at the top of the list; bring it into view if the list was scrolled down
  useEffect(() => {
    if (isFormActive) {
      activeCardRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [isFormActive, activeCardRef]);

  // Budget breakdown popover content when carryover or extra income exists
  const budgetBreakdownContent = (
    <div style={{ minWidth: 230, padding: '2px 0' }}>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Budget Breakdown</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, fontSize: 12 }}>
        <Text type="secondary">Budget:</Text>
        <div style={{ textAlign: 'right' }}>
          <Text strong style={{ fontSize: 12 }}>
            <HumanAmount value={baseBudget} underline={false} copyable={false} />
          </Text>
          {amountMode === 'compact' && (
            <span style={{ fontSize: 11, color: token.colorTextTertiary, marginLeft: 4 }}>
              ({formatCurrency(baseBudget)})
            </span>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: hasExtraIncome ? 4 : 6, fontSize: 12 }}>
        <Text type="secondary">Carryover:</Text>
        <div style={{ textAlign: 'right' }}>
          <Text strong style={{ fontSize: 12, color: carryover > 0 ? token.colorSuccess : undefined }}>
            <HumanAmount value={carryover} prefix={carryover > 0 ? '+' : ''} underline={false} copyable={false} />
          </Text>
          {amountMode === 'compact' && (
            <span style={{ fontSize: 11, color: token.colorTextTertiary, marginLeft: 4 }}>
              ({formatCurrency(carryover)})
            </span>
          )}
        </div>
      </div>
      {hasExtraIncome && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, fontSize: 12 }}>
          <Text type="secondary">Extra income:</Text>
          <div style={{ textAlign: 'right' }}>
            <Text strong style={{ fontSize: 12, color: token.colorSuccess }}>
              <HumanAmount value={extraIncome} prefix="+" underline={false} copyable={false} />
            </Text>
            {amountMode === 'compact' && (
              <span style={{ fontSize: 11, color: token.colorTextTertiary, marginLeft: 4 }}>
                ({formatCurrency(extraIncome)})
              </span>
            )}
          </div>
        </div>
      )}
      <Divider style={{ margin: '6px 0' }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
        <Text strong>Total:</Text>
        <div style={{ textAlign: 'right' }}>
          <Text strong style={{ fontSize: 12, color: token.colorPrimary }}>
            <HumanAmount value={totalBudget} underline={false} copyable={false} />
          </Text>
          {amountMode === 'compact' && (
            <span style={{ fontSize: 11, color: token.colorTextSecondary, marginLeft: 4 }}>
              ({formatCurrency(totalBudget)})
            </span>
          )}
        </div>
      </div>
    </div>
  );

  const renderTotalBudget = () => {
    if (carryover > 0 || hasExtraIncome) {
      return (
        <Popover
          content={budgetBreakdownContent}
          trigger="hover"
          placement="bottomRight"
        >
          <span style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
            <HumanAmount
              value={totalBudget}
              style={{ fontSize: 11 }}
            />
          </span>
        </Popover>
      );
    }
    return (
      <HumanAmount
        value={totalBudget}
        style={{ fontSize: 11 }}
      />
    );
  };

  // Sort transactions by date asc, creation date asc, id asc
  const sortedTransactions = [...(category.transactions || [])].sort((a, b) => {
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
      onDragOver={(e) => onCategoryDragOver(e, category.id)}
      onDragLeave={(e) => onCategoryDragLeave(e, category.id)}
      onDrop={(e) => onCategoryDrop(e, category.id)}
      style={{
        width: isMobile ? '100%' : 420,
        minWidth: isMobile ? 0 : 420,
        maxWidth: isMobile ? '100%' : 420,
        display: 'flex',
        flexDirection: 'column',
        height: columnHeight,
        maxHeight: columnHeight,
        opacity: isCatDragged ? 0.35 : 1,
        outline: isCatDropTarget ? `2px dashed ${token.colorPrimary}` : 'none',
        outlineOffset: 2,
        transition: 'opacity 0.2s ease, outline 0.15s ease',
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
                  draggable
                  onDragStart={(e) => onCategoryDragStart(e, category.id)}
                  onDragEnd={onCategoryDragEnd}
                  style={{
                    cursor: 'grab',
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
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Tooltip title="Add transaction">
                <Button
                  type="dashed"
                  size="small"
                  icon={<PlusOutlined style={{ fontSize: 12 }} />}
                  disabled={!!isFormActive}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAddForm(category.id);
                  }}
                  style={{ height: 22, fontSize: 12 }}
                >
                  Add
                </Button>
              </Tooltip>
              <Tooltip title="Edit category">
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined style={{ fontSize: 12 }} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenEditCategory(category);
                  }}
                  style={{ width: 22, height: 22, padding: 0 }}
                />
              </Tooltip>
            </div>
          </div>

          {totalBudget > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Remaining:{' '}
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
                  {renderTotalBudget()}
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
                  {remainingPct}%
                </Text>
              </div>
              <Progress
                percent={Math.max(0, Math.min(100, remainingPct))}
                showInfo={false}
                size="small"
                strokeColor={progressStrokeColor}
                style={{ margin: 0 }}
              />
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
          Grand total:
        </Text>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <HumanAmount
            value={paidSpent}
            strong
            style={{ color: token.colorError, fontSize: 13 }}
          />
          {hasUnpaidSpent && (
            <HumanAmount
              value={unpaidSpent}
              prefix="("
              suffix=")"
              strong
              style={{ color: token.colorError, opacity: 0.5, marginLeft: 4, fontSize: 13 }}
            />
          )}
        </div>
      </Card>
    </Card>
  );
};
