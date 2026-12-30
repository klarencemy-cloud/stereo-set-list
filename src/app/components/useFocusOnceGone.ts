import { useEffect, useRef, type RefObject } from "react";
import { focusIfLost } from "../keepFocus";

/**
 * Moves the focus to `next` once `there` ends, if the button that had the focus went away with it. A number is how many
 * are there: each one that goes counts. A function finds `next` only then.
 */
export function useFocusOnceGone(there: boolean | number, next: RefObject<HTMLElement> | (() => HTMLElement | null)): void {
  const count = Number(there);
  const was = useRef(count);
  useEffect(() => {
    if (count < was.current) focusIfLost(typeof next === "function" ? next() : next.current);
    was.current = count;
  }, [count]);
}
