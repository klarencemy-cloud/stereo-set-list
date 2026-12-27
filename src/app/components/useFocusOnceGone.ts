import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Moves the focus to `next` if what had it went away: the focus is nowhere then. */
export function focusIfLost(next: HTMLElement | null) {
  if (document.activeElement === document.body) next?.focus({ preventScroll: true });
}

/**
 * Gives the focus back to what had it when `off` began, once that ends: Chrome takes it from a button that is switched
 * off. Only if the focus is nowhere then, and what had it is still there and can be used.
 */
export function useFocusKept(off: boolean): void {
  const had = useRef<Element | null>(null);
  // Before the screen is drawn: Chrome takes the focus away only when it draws.
  useLayoutEffect(() => {
    if (!off) focusIfLost(had.current as HTMLElement | null);
    had.current = off ? document.activeElement : null;
  }, [off]);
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
