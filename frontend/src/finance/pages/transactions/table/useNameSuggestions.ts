import { useCallback, useEffect, useState } from 'react';
import { getNameSuggestions } from '../../../api';
import type { Category, NameSuggestion } from '../../../types';
import { effectiveType, signedAmount, type RowValues } from './rows';

/**
 * Names used on the board (with their latest category and amount) for autocomplete and quick add. Fetched once
 * per mount; `remember` adds or refreshes a name locally after a row is created, so it is suggested right away.
 * A failed fetch leaves the list empty (suggestions are optional).
 */
export function useNameSuggestions(boardId: number) {
  const [suggestions, setSuggestions] = useState<NameSuggestion[]>([]);

  useEffect(() => {
    let ignore = false;
    getNameSuggestions(boardId)
      .then((data) => {
        if (!ignore) setSuggestions(data);
      })
      .catch((err: unknown) => console.error(err));
    return () => {
      ignore = true;
    };
  }, [boardId]);

  const remember = useCallback((values: RowValues, category: Category | null) => {
    const name = values.name.trim();
    if (!name || values.categoryId === null || values.amount === null) return;
    const entry: NameSuggestion = {
      name,
      category: values.categoryId,
      amount: String(signedAmount(values.amount, effectiveType(values, category))),
      count: 1,
      last_date: values.date,
    };
    setSuggestions((prev) => {
      const existing = prev.find((s) => s.name.toLowerCase() === name.toLowerCase());
      const rest = prev.filter((s) => s !== existing);
      return [{ ...entry, count: (existing?.count ?? 0) + 1 }, ...rest];
    });
  }, []);

  return { suggestions, remember };
}
