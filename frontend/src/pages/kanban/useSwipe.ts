import { useRef } from 'react';

const MIN_SWIPE_DISTANCE = 50;

/** Horizontal touch swipe detection. Returns handlers to spread onto the swipe target. */
export function useSwipe(onSwipeLeft: () => void, onSwipeRight: () => void) {
  const startX = useRef<number | null>(null);
  const endX = useRef<number | null>(null);

  return {
    onTouchStart: (e: React.TouchEvent) => {
      startX.current = e.targetTouches[0].clientX;
      endX.current = null;
    },
    onTouchMove: (e: React.TouchEvent) => {
      endX.current = e.targetTouches[0].clientX;
    },
    onTouchEnd: () => {
      if (startX.current === null || endX.current === null) return;
      const distance = startX.current - endX.current;
      if (distance > MIN_SWIPE_DISTANCE) {
        onSwipeLeft();
      } else if (distance < -MIN_SWIPE_DISTANCE) {
        onSwipeRight();
      }
      startX.current = null;
      endX.current = null;
    },
  };
}
