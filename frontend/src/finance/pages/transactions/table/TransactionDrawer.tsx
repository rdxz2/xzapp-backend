import React, { useEffect, useRef, useState } from 'react';
import { AutoComplete, Button, Checkbox, DatePicker, Drawer, Input, InputNumber, Popconfirm, Select, Space } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Category, NameSuggestion } from '../../../types';
import { amountFormatter, amountParser, handleAmountKeyDown } from '../../../utils/formatters';
import { TransactionTypeToggle } from '../TransactionTypeToggle';
import { PaidBadge } from './PaidBadge';
import { CategoryLabel, CategoryOptionLabel } from './CategoryLabel';
import { NameSuggestionLabel } from './NameSuggestionLabel';
import { matchSuggestions, suggestionFill } from './quickAdd';
import { isFlow } from './categorySummary';
import { effectiveType, isDraftComplete, type CategoryOption, type RowValues } from './rows';

// Marks the history entry pushed while the drawer is open
const DRAWER_HISTORY_KEY = 'transactionDrawer';
const isDrawerHistoryEntry = () => !!(window.history.state as Record<string, unknown> | null)?.[DRAWER_HISTORY_KEY];

/**
 * While open, an extra same-URL history entry sits on top, so the phone back button closes the drawer instead
 * of leaving the month; closing it any other way removes that entry again.
 */
function useBackButtonClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const backTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!open) return;
    // Reopened right after closing (or a StrictMode remount): keep the existing entry
    if (backTimerRef.current) {
      clearTimeout(backTimerRef.current);
      backTimerRef.current = null;
    }
    // Spreads the router's own entry state (key, idx) so react-router still recognises the pushed entry
    if (!isDrawerHistoryEntry()) {
      window.history.pushState({ ...(window.history.state as object | null), [DRAWER_HISTORY_KEY]: true }, '');
    }
    const handlePopState = () => {
      if (!isDrawerHistoryEntry()) onCloseRef.current();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      backTimerRef.current = setTimeout(() => {
        backTimerRef.current = null;
        if (isDrawerHistoryEntry()) window.history.back();
      }, 0);
    };
  }, [open]);
}

interface TransactionDrawerProps {
  /** Values the form opens with; null closes the drawer */
  initial: RowValues | null;
  isNew: boolean;
  categories: Category[];
  /** Categories a row can be created in or moved to */
  categoryOptions: CategoryOption[];
  /** Names used on the board: autocomplete of the name field */
  suggestions: NameSuggestion[];
  saving: boolean;
  onSave: (values: RowValues) => void;
  onDelete?: () => void;
  onClose: () => void;
  /** Every field change, with the whole form */
  onChange?: (values: RowValues) => void;
}

/** Mobile table view: bottom drawer with every field of one transaction, saved with the Save button. */
export const TransactionDrawer: React.FC<TransactionDrawerProps> = ({
  initial,
  isNew,
  categories,
  categoryOptions,
  suggestions,
  saving,
  onSave,
  onDelete,
  onClose,
  onChange,
}) => {
  const open = initial !== null;
  useBackButtonClose(open, onClose);

  return (
    <Drawer
      open={open}
      placement="bottom"
      size="auto"
      title={isNew ? 'Add transaction' : 'Edit transaction'}
      onClose={onClose}
      destroyOnHidden
      styles={{ body: { paddingTop: 12 } }}
    >
      {initial && (
        <DrawerForm
          initial={initial}
          isNew={isNew}
          categories={categories}
          categoryOptions={categoryOptions}
          suggestions={suggestions}
          saving={saving}
          onSave={onSave}
          onDelete={onDelete}
          onClose={onClose}
          onChange={onChange}
        />
      )}
    </Drawer>
  );
};

const DrawerForm: React.FC<Omit<TransactionDrawerProps, 'initial'> & { initial: RowValues }> = ({
  initial,
  isNew,
  categories,
  categoryOptions,
  suggestions,
  saving,
  onSave,
  onDelete,
  onClose,
  onChange,
}) => {
  const [form, setForm] = useState<RowValues>(initial);
  const setFields = (change: Partial<RowValues>) => {
    const next = { ...form, ...change };
    setForm(next);
    onChange?.(next);
  };
  const setField = <K extends keyof RowValues>(field: K, value: RowValues[K]) => setFields({ [field]: value });
  const category = categories.find((c) => c.id === form.categoryId) ?? null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (isDraftComplete(form)) onSave(form);
      }}
    >
      <Space vertical size={10} style={{ width: '100%' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <DatePicker
            style={{ flex: 1 }}
            value={dayjs(form.date)}
            onChange={(d) => d && setField('date', d.format('YYYY-MM-DD'))}
            allowClear={false}
            format="YYYY-MM-DD"
            inputReadOnly
          />
          <Select<number>
            style={{ flex: 1, minWidth: 0 }}
            placeholder="Category"
            value={form.categoryId ?? undefined}
            options={categoryOptions}
            optionRender={(option) => <CategoryLabel category={option.data.category} />}
            labelRender={({ value }) => <CategoryOptionLabel options={categoryOptions} value={value} />}
            onChange={(id) => setField('categoryId', id)}
          />
        </div>
        <AutoComplete
          value={form.name}
          options={matchSuggestions(form.name, suggestions).map((s) => ({
            value: s.name,
            label: <NameSuggestionLabel suggestion={s} categories={categoryOptions.map((o) => o.category)} />,
          }))}
          defaultActiveFirstOption={false}
          onChange={(value: string) => setField('name', value)}
          // A picked name fills in the category and amount when they are still empty
          onSelect={(value: string) => setFields({ name: value, ...suggestionFill(value, form, suggestions, categoryOptions) })}
          style={{ width: '100%' }}
        >
          <Input placeholder="Name (e.g. Dairy Queen)" />
        </AutoComplete>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <TransactionTypeToggle
            value={effectiveType(form, category)}
            onChange={(type) => setField('type', type)}
            isIncomeCategory={!!category?.is_income}
            isFlowCategory={!!category && isFlow(category)}
          />
          <InputNumber<number>
            style={{ flex: 1 }}
            placeholder="Amount"
            min={0}
            inputMode="decimal"
            formatter={amountFormatter}
            parser={amountParser}
            onKeyDown={handleAmountKeyDown}
            value={form.amount}
            onChange={(val) => setField('amount', val === null ? null : Number(val))}
          />
          <PaidBadge paid={form.is_paid} onToggle={() => setField('is_paid', !form.is_paid)} />
        </div>
        <Input placeholder="Note (optional)" value={form.note} onChange={(e) => setField('note', e.target.value)} />
        <Checkbox checked={form.is_recurring} onChange={(e) => setField('is_recurring', e.target.checked)}>
          Recurring (copied into next month as unpaid)
        </Checkbox>
        <div style={{ display: 'flex', gap: 8 }}>
          {!isNew && onDelete && (
            <Popconfirm title="Delete this transaction?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={onDelete}>
              <Button danger icon={<DeleteOutlined />} aria-label="Delete transaction" />
            </Popconfirm>
          )}
          <Button style={{ flex: 1 }} onClick={onClose}>
            Cancel
          </Button>
          <Button
            style={{ flex: 1 }}
            type="primary"
            htmlType="submit"
            loading={saving}
            disabled={!isDraftComplete(form) || saving}
          >
            Save
          </Button>
        </div>
      </Space>
    </form>
  );
};
