import { useEffect, useRef, type RefObject } from "react";

/** Moves the focus to `next` once `there` ends, if the button that had the focus went away with it. */
export function useFocusOnceGone(there: boolean, next: RefObject<HTMLElement>): void {
  const was = useRef(there);
  useEffect(() => {
    if (was.current && !there && document.activeElement === document.body) next.current?.focus({ preventScroll: true });
    was.current = there;
  }, [there]);
}
