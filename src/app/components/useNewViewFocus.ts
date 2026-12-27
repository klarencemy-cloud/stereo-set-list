import { useLayoutEffect, useRef } from "react";

/**
 * When a page puts another view in place of the one that was there, the focus goes to its heading, so a screen reader
 * says what is there now. Not when the page opens. The heading needs `tabIndex={-1}`.
 */
export function useNewViewFocus(view: string): void {
  const shown = useRef(view);
  // Before any useEffect: a message of the new view (Outcome) is brought into sight after the heading, and stays there.
  useLayoutEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [view]);
}
