import { useState, useLayoutEffect } from 'react';

export function useColumnHeight(boardRef: React.RefObject<HTMLDivElement | null>, deps: React.DependencyList = []) {
  const [columnHeight, setColumnHeight] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      return Math.max(window.innerHeight - 260, 250);
    }
    return 500;
  });

  useLayoutEffect(() => {
    const updateColumnHeight = () => {
      if (!boardRef.current) return;
      const rect = boardRef.current.getBoundingClientRect();
      const scrollParent = boardRef.current.closest<HTMLElement>('.ant-layout-content');
      const scrollTop = scrollParent ? scrollParent.scrollTop : (window.scrollY || document.documentElement.scrollTop || 0);
      const top = rect.top + scrollTop;

      const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 768;
      const bottomMargin = isMobileScreen ? 12 : 24;
      const boardPaddingBottom = isMobileScreen ? 8 : 12;

      const availableHeight = window.innerHeight - top - bottomMargin - boardPaddingBottom;
      setColumnHeight(Math.max(availableHeight, 200));
    };

    updateColumnHeight();

    window.addEventListener('resize', updateColumnHeight);
    window.addEventListener('orientationchange', updateColumnHeight);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && boardRef.current) {
      resizeObserver = new ResizeObserver(() => {
        updateColumnHeight();
      });
      if (boardRef.current.parentElement) {
        resizeObserver.observe(boardRef.current.parentElement);
      }
      if (boardRef.current.previousElementSibling) {
        resizeObserver.observe(boardRef.current.previousElementSibling);
      }
    }

    return () => {
      window.removeEventListener('resize', updateColumnHeight);
      window.removeEventListener('orientationchange', updateColumnHeight);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, deps);

  return columnHeight;
}
