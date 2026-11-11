import { useEffect, useEffectEvent } from 'react';

/** Text fields (TipTap is contenteditable) and anything inside a modal keep their own keys */
const IGNORED_TARGETS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .ant-modal';

/**
 * Page-level single-key shortcuts: `useShortcuts({ s: toggleSubs, c: toggleCompleted })`.
 * Keys are lowercase `KeyboardEvent.key` values. Ignored while typing in a text field, inside a modal,
 * with Ctrl/Cmd/Alt held, on key repeat, or when another handler already handled the event.
 */
export function useShortcuts(shortcuts: Record<string, () => void>) {
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (e.target instanceof Element && e.target.closest(IGNORED_TARGETS)) return;
    const key = e.key.toLowerCase();
    if (!Object.hasOwn(shortcuts, key)) return;
    e.preventDefault();
    shortcuts[key]();
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
