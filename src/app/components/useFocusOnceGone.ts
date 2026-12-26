import { useEffect, useRef, type RefObject } from "react";

/** Moves the focus to `next` if what had it went away: the focus is nowhere then. */
export function focusIfLost(next: HTMLElement | null) {
  if (document.activeElement === document.body) next?.focus({ preventScroll: true });
}

/**
 * Moves the focus to `next` once `there` ends, if the button that had the focus went away with it. A number is how many
 * are there: each one that goes counts.
 */
export function useFocusOnceGone(there: boolean | number, next: RefObject<HTMLElement>): void {
  const count = Number(there);
  const was = useRef(count);
  useEffect(() => {
    if (count < was.current) focusIfLost(next.current);
    was.current = count;
  }, [count]);
}
