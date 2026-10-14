import React from 'react';
import { Card, Typography, Button, Tooltip, Progress, theme } from 'antd';
import { HolderOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { Category, Transaction } from '../../types';
import type { ActiveFormState, EditingTxState } from './types';
import { TransactionCard } from './TransactionCard';
import { TransactionAddCard } from './TransactionAddCard';
import { TransactionEditCard } from './TransactionEditCard';
import { HumanAmount } from '../../components/HumanAmount';
import { useStatusColor } from '../../utils/statusColor';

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
  const { token } = theme.useToken();
  const budgetNum = category.monthly_budget ? Number(category.monthly_budget) : 0;

  // Realized spent: only paid transactions
  const realizedSpent = Math.abs(
    (category.transactions || [])
      .filter((tx) => Number(tx.amount) < 0 && tx.is_paid)
      .reduce((acc, tx) => acc + Number(tx.amount), 0)
  );
  // Unrealized spent: all expense transactions
  const unrealizedSpent = Math.abs(
    (category.transactions || [])
      .filter((tx) => Number(tx.amount) < 0)
      .reduce((acc, tx) => acc + Number(tx.amount), 0)
  );

  const remainingRealized = budgetNum > 0 ? (budgetNum - realizedSpent) : -realizedSpent;
  const remainingUnrealized = budgetNum > 0 ? (budgetNum - unrealizedSpent) : -unrealizedSpent;
  const hasUnrealized = Math.abs(remainingRealized - remainingUnrealized) >= 0.01;
  const remainingPct = budgetNum > 0 ? Math.round((Math.max(0, remainingUnrealized) / budgetNum) * 100) : 0;

  const { getColor } = useStatusColor();
  const progressStrokeColor = getColor(remainingPct, { preset: 'category' });

  const isFormActive = activeForm && activeForm.categoryId === category.id;

  // Sort transactions by date asc, creation date asc, id asc
  const sortedTransactions = [...(category.transactions || [])].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    const createdDiff = (a.created_at || '').localeCompare(b.created_at || '');
    if (createdDiff !== 0) return createdDiff;
    return a.id - b.id;
  });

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
      classNames={{
        body: 'category-card-body',
      }}
      styles={{
        header: {
          padding: isMobile ? '8px 10px' : 12,
          minHeight: 'auto',
        },
        body: {
          overflowY: 'auto',
          padding: isMobile ? '8px 10px' : 12,
          flex: 1,
          scrollbarWidth: 'thin',
          scrollbarColor: `${token.colorTextPlaceholder} ${token.colorBgContainer}`,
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

          {budgetNum > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Remaining:{' '}
                  <HumanAmount
                    value={remainingRealized}
                    strong
                    style={{ fontSize: 11, color: progressStrokeColor }}
                  />
                  {hasUnrealized && (
                    <HumanAmount
                      value={remainingUnrealized}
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
                  <HumanAmount
                    value={budgetNum}
                    style={{ fontSize: 11 }}
                  />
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
      {/* Option A: Single Add Transaction button at the top */}
      {!isFormActive && (
        <Button
          type="dashed"
          icon={<PlusOutlined />}
          onClick={() => onOpenAddForm(category.id)}
          style={{
            width: '100%',
            marginBottom: isMobile ? 6 : 10,
            borderRadius: 6,
          }}
        >
          Add transaction
        </Button>
      )}

      {/* In-place creation form when "Add transaction" clicked */}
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

      {/* List of transaction cards ordered by date asc, creation date asc */}
      {sortedTransactions.map((tx) => {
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
    </Card>
  );
};
