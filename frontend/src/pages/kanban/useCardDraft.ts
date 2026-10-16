import { useState } from 'react';

/**
 * Local field state for an inline add/edit card. Typing updates only the card; every change is also
 * reported through `onFieldChange` (which stores it without re-rendering the board). The draft resets
 * whenever the card is given a new `initial` object (e.g. Copy while the add card is already open).
 */
export function useCardDraft<T extends object>(
  initial: T,
  onFieldChange: <K extends keyof T>(field: K, value: T[K]) => void,
) {
  const [draft, setDraft] = useState(initial);
  const [source, setSource] = useState(initial);
  if (source !== initial) {
    setSource(initial);
    setDraft(initial);
  }

  const setField = <K extends keyof T>(field: K, value: T[K]) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    onFieldChange(field, value);
  };

  return [draft, setField] as const;
}
