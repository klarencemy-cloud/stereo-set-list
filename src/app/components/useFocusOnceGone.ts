import { useEffect, useRef, type RefObject } from "react";
import { focusIfLost } from "../keepFocus";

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
