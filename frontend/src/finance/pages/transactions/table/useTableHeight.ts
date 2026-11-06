import { useState, useLayoutEffect } from 'react';

const MIN_HEIGHT = 200;
// Page padding below the grid
const BOTTOM_MARGIN = 24;

// Last height measured per caller: the table remounts on every month switch, and starting from the previous
// measurement (instead of a guess) spares a second synchronous render of the whole grid after mounting
const lastHeights = new Map<string, number>();

/**
 * Height left for the desktop grid between its top edge and the bottom of the viewport. Recomputes when
 * `refreshKey` changes, on resize and when the surrounding layout resizes. `cacheId` names the caller whose
 * last measurement seeds the next mount.
 */
export function useTableHeight(gridRef: React.RefObject<HTMLDivElement | null>, refreshKey: unknown, cacheId: string) {
  const [height, setHeight] = useState<number>(
    () => lastHeights.get(cacheId) ?? (typeof window !== 'undefined' ? Math.max(window.innerHeight - 260, MIN_HEIGHT) : 500),
  );

  useLayoutEffect(() => {
    const update = () => {
      if (!gridRef.current) return;
      const scrollParent = gridRef.current.closest<HTMLElement>('.ant-layout-content');
      const scrollTop = scrollParent ? scrollParent.scrollTop : window.scrollY || document.documentElement.scrollTop || 0;
      const top = gridRef.current.getBoundingClientRect().top + scrollTop;
      const next = Math.max(window.innerHeight - top - BOTTOM_MARGIN, MIN_HEIGHT);
      lastHeights.set(cacheId, next);
      setHeight(next);
    };

    update();
    window.addEventListener('resize', update);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && gridRef.current) {
      resizeObserver = new ResizeObserver(update);
      if (gridRef.current.parentElement) resizeObserver.observe(gridRef.current.parentElement);
      if (gridRef.current.previousElementSibling) resizeObserver.observe(gridRef.current.previousElementSibling);
      const scrollParent = gridRef.current.closest('.ant-layout-content');
      if (scrollParent) resizeObserver.observe(scrollParent);
    }

    return () => {
      window.removeEventListener('resize', update);
      resizeObserver?.disconnect();
    };
  }, [gridRef, refreshKey, cacheId]);

  return height;
}
