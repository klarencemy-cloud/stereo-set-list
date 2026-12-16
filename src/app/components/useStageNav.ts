import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { useSwipe } from "./useSwipe";

export interface StageNav {
  next: () => void;
  prev: () => void;
  exit: () => void;
}

/**
 * The stage clicker: → PageDown and Space go forward, ← and PageUp go back, Escape leaves stage; a swipe on `ref`
 * turns too. Stage's every screen goes through this one hook (the slides, the breaks, and a song that didn't load),
 * so a clicker or a swipe never stops working partway through a gig. The latest handlers are always the ones called.
 */
export function useStageNav(ref: RefObject<HTMLElement>, nav: StageNav): void {
  const latest = useRef(nav);
  latest.current = nav;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        latest.current.next();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        latest.current.prev();
      } else if (e.key === "Escape") {
        latest.current.exit();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useSwipe(ref, { onLeft: () => latest.current.next(), onRight: () => latest.current.prev() });
}

/** Where a tap on a stage screen turns: the left third goes back, the right third forward, the middle neither. */
export function tapTurn(clientX: number): "prev" | "next" | null {
  const width = window.innerWidth;
  if (clientX < width / 3) return "prev";
  if (clientX > (2 * width) / 3) return "next";
  return null;
}
