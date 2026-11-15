import React, { useMemo, useRef, useState } from 'react';
import { AutoComplete, Input, Typography, theme } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import type { Category, MobPeriod, NameSuggestion } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { CategoryLabel } from './CategoryLabel';
import { NameSuggestionLabel } from './NameSuggestionLabel';
import { matchSuggestions, parseAmountToken, parseQuickAdd, splitDatePrefix } from './quickAdd';
import { defaultDraftDate, type CategoryOption, type RowValues } from './rows';

const { Text } = Typography;

const MISSING_HINTS: Record<string, string> = {
  name: 'a name',
  amount: 'an amount (e.g. 25k)',
  category: 'a category name',
};

interface QuickAddBarProps {
  categories: Category[];
  categoryOptions: CategoryOption[];
  suggestions: NameSuggestion[];
  period: MobPeriod;
  /** Category used when the line names none (the filtered one) */
  fallbackCategoryId: number | null;
  /** Creates the row; resolves to its id, or null when creating failed (the line is kept) */
  onCreate: (values: RowValues) => Promise<number | null>;
  isMobile: boolean;
}

/**
 * One-line quick add ("coffee 25k food" or "2026-11-03 coffee 25k food", Enter): see `parseQuickAdd` for the format. Typing a known name lists
 * it with its last category and amount; picking it fills them in. A preview shows the row that Enter creates, or
 * what is still missing.
 */
export const QuickAddBar: React.FC<QuickAddBarProps> = ({
  categories,
  categoryOptions,
  suggestions,
  period,
  fallbackCategoryId,
  onCreate,
  isMobile,
}) => {
  const { token } = theme.useToken();
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  // Enter that picked an autocomplete entry must not also create the row
  const pickedRef = useRef(false);

  const parsed = useMemo(
    () =>
      parseQuickAdd(text, {
        categoryOptions,
        suggestions,
        fallbackCategoryId,
        date: defaultDraftDate(period),
      }),
    [text, categoryOptions, suggestions, fallbackCategoryId, period],
  );
  // Leading date word, kept when a suggested name is picked
  const { date: datePrefix, rest } = splitDatePrefix(text);
  // Suggest names (typed after the date) only until an amount is typed
  const options = useMemo(
    () =>
      rest.trim().split(/\s+/).some((word) => parseAmountToken(word))
        ? []
        : matchSuggestions(rest, suggestions).map((s) => ({
            value: s.name,
            label: <NameSuggestionLabel suggestion={s} categories={categories} />,
          })),
    [rest, suggestions, categories],
  );

  const submit = async () => {
    if (!parsed.values || creating) return;
    setCreating(true);
    const id = await onCreate(parsed.values);
    setCreating(false);
    if (id !== null) setText('');
  };

  const preview = !text.trim() ? null : (
    <Text
      type={parsed.values ? undefined : 'secondary'}
      ellipsis
      style={{ fontSize: 12, minWidth: 0, flex: isMobile ? undefined : 1 }}
    >
      {parsed.values && parsed.category ? (
        <>
          <CategoryLabel category={parsed.category} /> · {parsed.name} ·{' '}
          <HumanAmount value={parsed.amount ?? 0} alwaysFull copyable={false} underline={false} tabIndex={-1} /> ·{' '}
          {parsed.values.date} <Text type="secondary" style={{ fontSize: 12 }}>(Enter to add)</Text>
        </>
      ) : (
        `Add ${parsed.missing.map((m) => MISSING_HINTS[m]).join(', ')}`
      )}
    </Text>
  );

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'stretch' : 'center',
        gap: isMobile ? 4 : 8,
        flex: 1,
        minWidth: 0,
      }}
    >
      <AutoComplete
        value={text}
        options={options}
        defaultActiveFirstOption={false}
        popupMatchSelectWidth={isMobile ? true : 360}
        onChange={(value: string) => setText(value)}
        onSelect={(value: string) => {
          // Enter picks first, then reaches the input's key handler in the same event; a click has no Enter
          pickedRef.current = true;
          setTimeout(() => {
            pickedRef.current = false;
          }, 0);
          setText(datePrefix ? `${datePrefix} ${value} ` : `${value} `);
        }}
        style={{ width: isMobile ? '100%' : 360, flexShrink: 0 }}
      >
        <Input
          allowClear
          disabled={creating}
          prefix={<ThunderboltOutlined style={{ color: token.colorTextTertiary }} />}
          placeholder='Quick add: "[2026-11-03] coffee 25k food"'
          aria-label="Quick add a transaction"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setText('');
            } else if (e.key === 'Enter') {
              if (pickedRef.current) return;
              e.preventDefault();
              void submit();
            }
          }}
        />
      </AutoComplete>
      {preview}
    </div>
  );
};
