import { useState, useLayoutEffect } from 'react';

// Recomputes when the layout mode or column content changes (refreshKey), plus on resize.
export function useColumnHeight(
  boardRef: React.RefObject<HTMLDivElement | null>,
  isMobile: boolean,
  refreshKey: unknown
) {
  const [columnHeight, setColumnHeight] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const isMobile = window.innerWidth < 768;
      return isMobile ? Math.round(window.innerHeight * 0.72) : Math.max(window.innerHeight - 260, 250);
    }
    return 500;
  });

  useLayoutEffect(() => {
    const updateColumnHeight = () => {
      if (!boardRef.current) return;
      const scrollParent = boardRef.current.closest<HTMLElement>('.ant-layout-content');
      const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 768;

      // Mobile: fill the scroll area below the sticky pill switcher, so scrolling past the
      // toolbar and stats leaves the switcher and the column covering the whole screen.
      if (isMobileScreen && scrollParent) {
        const parentStyle = window.getComputedStyle(scrollParent);
        const parentPadding = parseFloat(parentStyle.paddingTop) + parseFloat(parentStyle.paddingBottom);
        const switcher = boardRef.current.previousElementSibling as HTMLElement | null;
        const switcherHeight = switcher
          ? switcher.offsetHeight + parseFloat(window.getComputedStyle(switcher).marginBottom)
          : 0;
        setColumnHeight(Math.max(scrollParent.clientHeight - parentPadding - switcherHeight, 250));
        return;
      }

      const rect = boardRef.current.getBoundingClientRect();
      const scrollTop = scrollParent ? scrollParent.scrollTop : (window.scrollY || document.documentElement.scrollTop || 0);
      const top = rect.top + scrollTop;

      const bottomMargin = isMobileScreen ? 12 : 24;
      const boardPaddingBottom = isMobileScreen ? 8 : 12;

      const targetMinHeight = isMobileScreen ? Math.round(window.innerHeight * 0.72) : 200;
      const availableHeight = window.innerHeight - top - bottomMargin - boardPaddingBottom;
      setColumnHeight(Math.max(availableHeight, targetMinHeight));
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
      const scrollParent = boardRef.current.closest('.ant-layout-content');
      if (scrollParent) {
        resizeObserver.observe(scrollParent);
      }
    }

    return () => {
      window.removeEventListener('resize', updateColumnHeight);
      window.removeEventListener('orientationchange', updateColumnHeight);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [boardRef, isMobile, refreshKey]);

  return columnHeight;
}
