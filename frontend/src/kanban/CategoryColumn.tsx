import React from 'react';
import { Card, Space, Typography, Tag, Button, Popconfirm, Tooltip, theme } from 'antd';
import { HolderOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
import type { Category, Transaction } from '../types';
import type { ActiveFormState, EditingTxState } from './types';
import { DateSection } from './DateSection';
import { formatCurrency } from './formatters';

const { Text } = Typography;

interface CategoryColumnProps {
  category: Category;
  dates: string[];
  txByDate: { [dateStr: string]: Transaction[] };
  columnHeight: number;
  isCatDragged: boolean;
  isCatDropTarget: boolean;
  activeForm: ActiveFormState | null;
  editingTx: EditingTxState | null;
  draggedTxId?: number;
  dragOverTarget: string | null;
  activeCardRef: React.RefObject<HTMLDivElement | null>;
  submittingForm: boolean;
  submittingEdit: boolean;
  isDraggingRef: React.RefObject<boolean>;
  onCategoryDragStart: (e: React.DragEvent, categoryId: number) => void;
  onCategoryDragEnd: () => void;
  onCategoryDragOver: (e: React.DragEvent, categoryId: number) => void;
  onCategoryDragLeave: (e: React.DragEvent, categoryId: number) => void;
  onCategoryDrop: (e: React.DragEvent, categoryId: number) => void;
  onOpenEditCategory: (category: Category) => void;
  onDeleteCategory: (categoryId: number) => void;
  onTxDragOver: (e: React.DragEvent, categoryId: number, targetDate: string) => void;
  onTxDragLeave: (e: React.DragEvent, categoryId: number, targetDate: string) => void;
  onTxDrop: (e: React.DragEvent, categoryId: number, targetDate: string) => void;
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
}

export const CategoryColumn: React.FC<CategoryColumnProps> = ({
  category,
  dates,
  txByDate,
  columnHeight,
  isCatDragged,
  isCatDropTarget,
  activeForm,
  editingTx,
  draggedTxId,
  dragOverTarget,
  activeCardRef,
  submittingForm,
  submittingEdit,
  isDraggingRef,
  onCategoryDragStart,
  onCategoryDragEnd,
  onCategoryDragOver,
  onCategoryDragLeave,
  onCategoryDrop,
  onOpenEditCategory,
  onDeleteCategory,
  onTxDragOver,
  onTxDragLeave,
  onTxDrop,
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
}) => {
  const { token } = theme.useToken();
  const isIncome = category.category_type === 'income';

  return (
    <Card
      onDragOver={(e) => onCategoryDragOver(e, category.id)}
      onDragLeave={(e) => onCategoryDragLeave(e, category.id)}
      onDrop={(e) => onCategoryDrop(e, category.id)}
      style={{
        width: 420,
        minWidth: 420,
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
        body: {
          overflowY: 'auto',
          padding: 12,
          flex: 1,
          scrollbarWidth: 'thin',
          scrollbarColor: `${token.colorTextPlaceholder} ${token.colorBgContainer}`,
        },
      }}
      title={
        <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
          <Space size={6} style={{ overflow: 'hidden', flex: 1, marginRight: 8, alignItems: 'center' }}>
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
                height: 22,
                width: 14,
                lineHeight: 1,
              }}
            >
              <HolderOutlined style={{ fontSize: 13 }} />
            </span>
            <Tooltip title={category.name}>
              <Tag
                color={isIncome ? 'success' : 'error'}
                style={{
                  marginRight: 0,
                  maxWidth: 190,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  verticalAlign: 'middle',
                  fontWeight: 600,
                }}
              >
                {category.name}
              </Tag>
            </Tooltip>
          </Space>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <Text
              strong
              style={{
                color: isIncome ? token.colorSuccess : token.colorError,
              }}
            >
              {formatCurrency(category.total)}
            </Text>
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
            <Popconfirm
              title="Delete category?"
              description="All transactions in this category will also be deleted."
              onConfirm={() => onDeleteCategory(category.id)}
              okText="Yes"
              cancelText="No"
              placement="bottomRight"
            >
              <Tooltip title="Delete category">
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                  onClick={(e) => e.stopPropagation()}
                  style={{ width: 22, height: 22, padding: 0 }}
                />
              </Tooltip>
            </Popconfirm>
          </div>
        </div>
      }
    >
      {/* List of dates for this MOB period */}
      <Space vertical size={10} style={{ width: '100%' }}>
        {dates.map((dStr) => (
          <DateSection
            key={dStr}
            dateStr={dStr}
            categoryId={category.id}
            transactions={txByDate[dStr] || []}
            activeForm={activeForm}
            editingTx={editingTx}
            draggedTxId={draggedTxId}
            dragOverTarget={dragOverTarget}
            activeCardRef={activeCardRef}
            submittingForm={submittingForm}
            submittingEdit={submittingEdit}
            onDragOver={onTxDragOver}
            onDragLeave={onTxDragLeave}
            onDrop={onTxDrop}
            onTxDragStart={onTxDragStart}
            onTxDragEnd={onTxDragEnd}
            onOpenAddForm={onOpenAddForm}
            onStartEditTx={onStartEditTx}
            onCopyTx={onCopyTx}
            onDeleteTx={onDeleteTx}
            onActiveFormFieldChange={onActiveFormFieldChange}
            onEditingTxFieldChange={onEditingTxFieldChange}
            onSubmitForm={onSubmitForm}
            onCancelForm={onCancelForm}
            onSubmitEdit={onSubmitEdit}
            onCancelEdit={onCancelEdit}
            isDraggingRef={isDraggingRef}
          />
        ))}
      </Space>
    </Card>
  );
};
