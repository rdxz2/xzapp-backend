import React from 'react';
import { Card, Typography, Button, theme } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Transaction } from '../types';
import type { ActiveFormState, EditingTxState } from './types';
import { TransactionCard } from './TransactionCard';
import { TransactionEditCard } from './TransactionEditCard';
import { TransactionAddCard } from './TransactionAddCard';

const { Text } = Typography;

interface DateSectionProps {
  dateStr: string;
  categoryId: number;
  transactions: Transaction[];
  activeForm: ActiveFormState | null;
  editingTx: EditingTxState | null;
  draggedTxId?: number;
  dragOverTarget: string | null;
  activeCardRef: React.RefObject<HTMLDivElement | null>;
  submittingForm: boolean;
  submittingEdit: boolean;
  onDragOver: (e: React.DragEvent, categoryId: number, targetDate: string) => void;
  onDragLeave: (e: React.DragEvent, categoryId: number, targetDate: string) => void;
  onDrop: (e: React.DragEvent, categoryId: number, targetDate: string) => void;
  onTxDragStart: (e: React.DragEvent, tx: Transaction, categoryId: number) => void;
  onTxDragEnd: () => void;
  onOpenAddForm: (categoryId: number, dateStr: string) => void;
  onStartEditTx: (tx: Transaction, categoryId: number) => void;
  onCopyTx: (categoryId: number, tx: Transaction) => void;
  onDeleteTx: (txId: number) => void;
  onActiveFormFieldChange: <K extends keyof ActiveFormState>(field: K, value: ActiveFormState[K]) => void;
  onEditingTxFieldChange: <K extends keyof EditingTxState>(field: K, value: EditingTxState[K]) => void;
  onSubmitForm: () => void;
  onCancelForm: () => void;
  onSubmitEdit: () => void;
  onCancelEdit: () => void;
  isDraggingRef: React.RefObject<boolean>;
}

export const DateSection: React.FC<DateSectionProps> = ({
  dateStr,
  categoryId,
  transactions,
  activeForm,
  editingTx,
  draggedTxId,
  dragOverTarget,
  activeCardRef,
  submittingForm,
  submittingEdit,
  onDragOver,
  onDragLeave,
  onDrop,
  onTxDragStart,
  onTxDragEnd,
  onOpenAddForm,
  onStartEditTx,
  onCopyTx,
  onDeleteTx,
  onActiveFormFieldChange,
  onEditingTxFieldChange,
  onSubmitForm,
  onCancelForm,
  onSubmitEdit,
  onCancelEdit,
  isDraggingRef,
}) => {
  const { token } = theme.useToken();

  const isFormActive =
    activeForm &&
    activeForm.categoryId === categoryId &&
    activeForm.date === dateStr;

  const isDropTarget = dragOverTarget === `${categoryId}-${dateStr}`;

  return (
    <Card
      size="small"
      onDragOver={(e) => onDragOver(e, categoryId, dateStr)}
      onDragLeave={(e) => onDragLeave(e, categoryId, dateStr)}
      onDrop={(e) => onDrop(e, categoryId, dateStr)}
      style={{
        background: isDropTarget
          ? token.colorPrimaryBg
          : token.colorBgContainerDisabled,
        borderColor: isDropTarget
          ? token.colorPrimary
          : token.colorBorderSecondary,
        borderWidth: isDropTarget ? 2 : 1,
        borderStyle: isDropTarget ? 'dashed' : 'solid',
        transition: 'all 0.15s ease',
      }}
      styles={{
        body: { padding: '4px 6px' },
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: transactions.length > 0 || isFormActive ? 4 : 0,
        }}
      >
        <Text
          type={isDropTarget ? undefined : 'secondary'}
          style={{
            fontSize: 12,
            fontWeight: isDropTarget ? 600 : 'normal',
            color: isDropTarget ? token.colorPrimary : undefined,
          }}
        >
          {dayjs(dateStr).format('YYYY-MM-DD')}
        </Text>

        {!isFormActive && (
          <Button
            type="text"
            size="small"
            icon={<PlusOutlined />}
            onClick={() => onOpenAddForm(categoryId, dateStr)}
          />
        )}
      </div>

      {/* Existing transactions for this date */}
      {transactions.map((tx) => {
        const isBeingDragged = draggedTxId === tx.id;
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
            categoryId={categoryId}
            isBeingDragged={isBeingDragged}
            onDragStart={onTxDragStart}
            onDragEnd={onTxDragEnd}
            onClick={() => {
              if (isDraggingRef.current) return;
              onStartEditTx(tx, categoryId);
            }}
            onCopy={() => onCopyTx(categoryId, tx)}
            onDelete={() => onDeleteTx(tx.id)}
          />
        );
      })}

      {/* In-place Input Card when '+' clicked */}
      {isFormActive && (
        <TransactionAddCard
          cardRef={activeCardRef}
          activeForm={activeForm}
          submitting={submittingForm}
          onFieldChange={onActiveFormFieldChange}
          onSubmit={onSubmitForm}
          onCancel={onCancelForm}
        />
      )}
    </Card>
  );
};
