import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from 'antd';

/**
 * Clamps its content to `lines` lines (of the wrapper's line height) with a "Show more…" / "Show less" toggle,
 * shown only when the content is taller. Focusing something inside (e.g. an editor) expands it.
 */
export function ShowMore({ lines, children }: { lines: number; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  // Re-measured whenever the content resizes (edits, live updates, window width)
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const limit = lines * parseFloat(getComputedStyle(outer.current!).lineHeight);
      setOverflows(inner.current!.offsetHeight > limit);
    });
    observer.observe(inner.current!);
    return () => observer.disconnect();
  }, [lines]);

  const clamped = overflows && !expanded;
  return (
    <div>
      <div
        ref={outer}
        onFocus={() => setExpanded(true)}
        style={
          expanded
            ? undefined
            : {
                maxHeight: `${lines}lh`,
                overflow: 'hidden',
                maskImage: clamped ? 'linear-gradient(to bottom, black calc(100% - 3lh), transparent)' : undefined,
              }
        }
      >
        <div ref={inner}>{children}</div>
      </div>
      {overflows && (
        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : 'Show more…'}
        </Button>
      )}
    </div>
  );
}
