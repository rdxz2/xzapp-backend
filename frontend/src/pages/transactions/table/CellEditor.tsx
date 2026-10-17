import React, { useRef, useState } from 'react';
import { DatePicker, Input, InputNumber, Select } from 'antd';
import dayjs from 'dayjs';
import type { Category } from '../../../types';
import { amountFormatter, handleAmountKeyDown, signedAmountParser } from '../../../utils/formatters';
import { CategoryLabel, CategoryOptionLabel } from './CategoryLabel';
import { effectiveType, signedAmount, type CategoryOption, type ColKey, type RowValues } from './rows';

/** Where the selection goes after an edit: Enter moves down, Tab right, Shift+Tab left */
export type Move = 'up' | 'down' | 'left' | 'right' | null;

interface CellEditorProps {
  col: ColKey;
  values: RowValues;
  category: Category | null;
  /** Categories a row can be moved to */
  categoryOptions: CategoryOption[];
  /** Called once: the changed field (null when unchanged, cancelled or invalid) and the selection move */
  onFinish: (change: Partial<RowValues> | null, move: Move) => void;
}

const tabMove = (e: React.KeyboardEvent): Move => (e.shiftKey ? 'left' : 'right');

/**
 * In-cell editor. Text and amount cells save on Enter, Tab or blur and cancel on Esc; select and date cells
 * save when an option or date is picked, Tab leaves them unchanged and Esc or a click outside cancels.
 * Keystrokes only re-render the editor, not the table.
 */
export const CellEditor: React.FC<CellEditorProps> = ({ col, values, category, categoryOptions, onFinish }) => {
  const doneRef = useRef(false);
  const finish = (change: Partial<RowValues> | null, move: Move) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onFinish(change, move);
  };

  // Enter/Tab/Esc belong to the editor, not the grid's own key handling
  const handleKeys = (e: React.KeyboardEvent, commit: () => Partial<RowValues> | null, enterSaves: boolean) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(null, null);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      finish(commit(), tabMove(e));
    } else if (e.key === 'Enter' && enterSaves) {
      e.preventDefault();
      e.stopPropagation();
      finish(commit(), 'down');
    }
  };

  switch (col) {
    case 'name':
    case 'note':
      return <TextEditor col={col} initial={values[col]} onKeys={handleKeys} onBlurCommit={(c) => finish(c, null)} />;
    case 'amount':
      return (
        <AmountEditor
          initial={values.amount === null ? null : signedAmount(values.amount, effectiveType(values, category))}
          onKeys={handleKeys}
          onBlurCommit={(c) => finish(c, null)}
        />
      );
    case 'date':
      return (
        <DatePicker
          size="small"
          autoFocus
          open
          style={{ width: '100%' }}
          value={dayjs(values.date)}
          format="YYYY-MM-DD"
          allowClear={false}
          onChange={(d) => {
            const date = d?.format('YYYY-MM-DD');
            finish(date && date !== values.date ? { date } : null, null);
          }}
          // Picking a date also closes the panel: let onChange run first
          onOpenChange={(open) => {
            if (!open) setTimeout(() => finish(null, null), 0);
          }}
          onKeyDown={(e) => handleKeys(e, () => null, false)}
        />
      );
    case 'category':
      return (
        <Select<number>
          size="small"
          autoFocus
          open
          showSearch={{ optionFilterProp: 'label' }}
          style={{ width: '100%' }}
          popupMatchSelectWidth={false}
          value={values.categoryId ?? undefined}
          placeholder="Category"
          options={categoryOptions}
          optionRender={(option) => <CategoryLabel category={option.data.category} />}
          labelRender={({ value }) => <CategoryOptionLabel options={categoryOptions} value={value} />}
          onSelect={(id) => finish(id !== values.categoryId ? { categoryId: id } : null, null)}
          onBlur={() => finish(null, null)}
          onKeyDown={(e) => handleKeys(e, () => null, false)}
        />
      );
  }
};

type KeyHandler = (e: React.KeyboardEvent, commit: () => Partial<RowValues> | null, enterSaves: boolean) => void;

const TextEditor: React.FC<{
  col: 'name' | 'note';
  initial: string;
  onKeys: KeyHandler;
  onBlurCommit: (change: Partial<RowValues> | null) => void;
}> = ({ col, initial, onKeys, onBlurCommit }) => {
  const [text, setText] = useState(initial);
  // An empty name is not saved (the cell keeps its value); notes may be cleared
  const commit = (): Partial<RowValues> | null => {
    const trimmed = text.trim();
    if (trimmed === initial.trim() || (col === 'name' && !trimmed)) return null;
    return { [col]: trimmed };
  };
  return (
    <Input
      size="small"
      autoFocus
      value={text}
      placeholder={col === 'name' ? 'Name' : 'Note'}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => onBlurCommit(commit())}
      onKeyDown={(e) => onKeys(e, commit, true)}
    />
  );
};

const AmountEditor: React.FC<{
  initial: number | null;
  onKeys: KeyHandler;
  onBlurCommit: (change: Partial<RowValues> | null) => void;
}> = ({ initial, onKeys, onBlurCommit }) => {
  const [amount, setAmount] = useState<number | null>(initial);
  // Signed: a negative amount is an expense (or a deduction). Zero or empty is not saved.
  const commit = (): Partial<RowValues> | null => {
    const value = Number(amount);
    if (amount === null || !value || value === initial) return null;
    return { amount: Math.abs(value), type: value < 0 ? 'expense' : 'income' };
  };
  return (
    <InputNumber<number>
      size="small"
      autoFocus
      style={{ width: '100%' }}
      placeholder="Amount"
      formatter={amountFormatter}
      parser={signedAmountParser}
      value={amount}
      onChange={(val) => setAmount(val)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => onBlurCommit(commit())}
      onKeyDown={(e) => {
        handleAmountKeyDown(e, true);
        onKeys(e, commit, true);
      }}
    />
  );
};
