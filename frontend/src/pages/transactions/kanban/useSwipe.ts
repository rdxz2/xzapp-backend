import { useRef } from 'react';

const MIN_SWIPE_DISTANCE = 50;
/** Movement (px) after which the gesture is locked to the horizontal or vertical axis. */
const AXIS_LOCK_DISTANCE = 10;
/** A swipe must be this many times wider than it is tall, so diagonal scrolls don't count. */
const HORIZONTAL_RATIO = 2;

type Point = { x: number; y: number };

/**
 * Horizontal touch swipe detection. Returns handlers to spread onto the swipe target.
 * A gesture that starts out vertical (a scroll) is ignored, even if it drifts sideways later.
 */
export function useSwipe(onSwipeLeft: () => void, onSwipeRight: () => void) {
  const start = useRef<Point | null>(null);
  const end = useRef<Point | null>(null);
  const axis = useRef<'x' | 'y' | null>(null);

  const reset = () => {
    start.current = null;
    end.current = null;
    axis.current = null;
  };

  return {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length > 1) {
        reset();
        return;
      }
      const touch = e.targetTouches[0];
      start.current = { x: touch.clientX, y: touch.clientY };
      end.current = null;
      axis.current = null;
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (!start.current) return;
      const touch = e.targetTouches[0];
      end.current = { x: touch.clientX, y: touch.clientY };
      if (axis.current === null) {
        const dx = Math.abs(end.current.x - start.current.x);
        const dy = Math.abs(end.current.y - start.current.y);
        if (Math.max(dx, dy) >= AXIS_LOCK_DISTANCE) axis.current = dx > dy ? 'x' : 'y';
      }
    },
    onTouchEnd: () => {
      if (start.current && end.current && axis.current === 'x') {
        const dx = start.current.x - end.current.x;
        const dy = start.current.y - end.current.y;
        if (Math.abs(dx) > MIN_SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * HORIZONTAL_RATIO) {
          if (dx > 0) onSwipeLeft();
          else onSwipeRight();
        }
      }
      reset();
    },
    onTouchCancel: reset,
  };
}
