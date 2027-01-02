import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { giveFocusBack, leavePanel } from "../keepFocus";

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), iframe, [contenteditable="true"]';

/** The open panels, the one on top last. */
const openPanels: object[] = [];

/** Whether one is open: the keys and the page's own scrolling are its business then. */
export const panelIsOpen = () => openPanels.length > 0;

/**
 * What every menu, sheet and dialog laid over the page does with the keyboard's (and screen reader's) focus while
 * `open`: it moves onto the panel, or onto what is marked `data-first-focus` in it, Tab goes round inside it, Escape
 * calls `onEscape`, and once closed it goes back to what opened it. With one panel over another, only the top one hears
 * the keys. The panel needs `tabIndex={-1}`, so it can take the focus itself. `standIn` gets the focus afterwards if what
 * opened it has folded away meanwhile.
 */
export function usePanelFocus(panel: RefObject<HTMLElement>, open: boolean, onEscape?: () => void, standIn?: RefObject<HTMLElement>): void {
  const escape = useRef(onEscape);
  escape.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    giveFocusBack();
    const opener = document.activeElement as HTMLElement | null;
    const me = {};
    // Before it takes the focus: that it is open tells what hears of that why.
    openPanels.push(me);
    (el?.querySelector<HTMLElement>("[data-first-focus]") ?? el)?.focus({ preventScroll: true });

    function onKey(e: KeyboardEvent) {
      if (openPanels[openPanels.length - 1] !== me) return;
      // Held down, it would go on to answer what its first press opened.
      if (e.key === "Escape") return e.repeat ? undefined : escape.current?.();
      if (e.key !== "Tab" || !el) return;
      const stops = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const at = document.activeElement;
      const [first, last] = [stops[0], stops[stops.length - 1]];
      const leaving = !el.contains(at) || at === (e.shiftKey ? first : last) || (e.shiftKey && at === el);
      if (!first || !leaving) return;
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openPanels.splice(openPanels.indexOf(me), 1);
      leavePanel(el, standIn && opener?.closest("[inert]") ? standIn.current : opener);
    };
  }, [open, panel]);
}
