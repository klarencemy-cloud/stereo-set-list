import { useRef } from "react";
import { useFocusOnceGone } from "./useFocusOnceGone";

/** For a button that stands somewhere else once `moved`: it keeps the focus if it had that. Goes on the button in both places. */
export function useFocusAlong<T extends HTMLElement>(moved: boolean) {
  const ref = useRef<T>(null);
  const focused = useRef(false);
  useFocusOnceGone(!moved, () => (focused.current ? ref.current : null));
  return { ref, onFocus: () => void (focused.current = true), onBlur: () => void (focused.current = false) };
}
