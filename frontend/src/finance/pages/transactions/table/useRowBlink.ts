import { useEffect, useRef, useState } from 'react';
import { theme } from 'antd';

// How long a blink request waits for its rows to be rendered
const BLINK_WAIT_MS = 1000;

/**
 * Scrolls just-created rows into view (the first one, centered) and blinks them twice (once with reduced
 * motion). Rows are the elements with a `data-row-key` attribute inside the container; a table row blinks
 * its cells, since they paint over the row's background. `rendered` changes whenever the rows on screen do,
 * so a request made before its rows are rendered runs once they are.
 */
export function useRowBlink(containerRef: React.RefObject<HTMLElement | null>, rendered: unknown) {
  const { token } = theme.useToken();
  const [ids, setIds] = useState<number[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blinkedRef = useRef<number[]>([]);
  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    if (ids.length === 0 || blinkedRef.current === ids) return;
    const rows = ids
      .map((id) => containerRef.current?.querySelector<HTMLElement>(`[data-row-key="${id}"]`))
      .filter((row): row is HTMLElement => !!row);
    if (rows.length === 0) return;
    blinkedRef.current = ids;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rows[0].scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    rows.forEach((row) => {
      const targets = row.tagName === 'TR' ? Array.from(row.querySelectorAll('td')) : [row];
      targets.forEach((target) =>
        target.animate(
          [{ backgroundColor: token.colorBgContainer }, { backgroundColor: token.colorPrimaryBg }, { backgroundColor: token.colorBgContainer }],
          { duration: 500, iterations: reduceMotion ? 1 : 2, easing: 'ease-in-out' },
        ),
      );
    });
  }, [ids, rendered, containerRef, token.colorBgContainer, token.colorPrimaryBg]);

  return (next: number[]) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setIds(next);
    timerRef.current = setTimeout(() => setIds([]), BLINK_WAIT_MS);
  };
}
