import { useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from "react";
import { giveFocus } from "../keepFocus";
import { panelIsOpen } from "./usePanelFocus";

/** How far a finger goes up or down the bar before it opens or folds. */
const FOLD_SWIPE_PX = 28;
/** How far the page scrolls from where the bar was opened before it folds. */
const FOLD_SCROLL_PX = 40;

const place = () => ({ y: window.scrollY, height: document.documentElement.scrollHeight });

/**
 * A bar with a part that folds away: by its button (`handle`), a swipe, Escape, scrolling the page, and the focus going
 * back to the page, which it lies over. While `held` it is folded and stays so. Where it `stands` beside the page, all of
 * it is there and nothing folds.
 */
export function useFolding(held: boolean, stands: boolean) {
  const [wanted, setWanted] = useState(false);
  const stays = held || stands;
  const open = wanted && !stays;
  const folded = !open && !stands;
  /** The button that opens it, or what is in that button's place. */
  const handle = useRef<HTMLButtonElement>(null);
  /** What folds away. */
  const part = useRef<HTMLDivElement>(null);
  /** Where the page was when it was opened. */
  const from = useRef({ y: 0, height: 0 });
  const finger = useRef<{ x: number; y: number } | null>(null);

  // It doesn't open by itself afterwards.
  useEffect(() => {
    if (stays) setWanted(false);
  }, [stays]);

  // Before the browser takes the focus from what can't be reached any more.
  useLayoutEffect(() => {
    if (folded && part.current?.contains(document.activeElement)) giveFocus(handle.current);
  }, [folded]);

  useEffect(() => {
    if (!open) return;
    from.current = place();
    const bar = part.current?.closest("[role=toolbar]");
    const page = bar?.closest("main");
    function onScroll() {
      if (panelIsOpen()) return;
      const now = place();
      // A tool that made the song longer or shorter moved the page, not the person.
      if (now.height !== from.current.height) from.current = now;
      else if (Math.abs(now.y - from.current.y) > FOLD_SCROLL_PX) setWanted(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || panelIsOpen()) return;
      setWanted(false);
      giveFocus(handle.current);
    }
    function onFocus(e: FocusEvent) {
      if (!panelIsOpen() && page?.contains(e.target as Node) && !bar?.contains(e.target as Node)) setWanted(false);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("focusin", onFocus);
    // Before a sheet hears the key and closes: that press was for the sheet.
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const swipe = {
    onTouchStart(e: TouchEvent) {
      const touch = e.touches[0];
      // Two fingers zoom.
      finger.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchMove(e: TouchEvent) {
      const touch = e.touches[0];
      if (!finger.current || !touch) return;
      const up = finger.current.y - touch.clientY;
      if (Math.abs(up) <= FOLD_SWIPE_PX || Math.abs(up) <= Math.abs(touch.clientX - finger.current.x)) return;
      finger.current = null;
      if (!stays) setWanted(up > 0);
    },
  };

  return {
    open,
    stands,
    /** Whether `part` is out of sight. */
    folded,
    handle,
    part,
    swipe,
    toggle: () => setWanted(!open),
    fold: () => setWanted(false),
    /** Call it right after the app scrolled the page: that doesn't fold it. */
    pageMoved: () => void (from.current = place()),
  };
}

export type Folding = ReturnType<typeof useFolding>;
