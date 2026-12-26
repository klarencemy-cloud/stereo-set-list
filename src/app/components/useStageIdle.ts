import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { mediaMatches } from "../media";
import { STAGE_CONTROLS } from "./StageControls";

/** The controls and the pointer hide after this long without a mouse move or a tap. */
export const STAGE_IDLE_MS = 3000;

/**
 * Whether stage's controls (and the pointer) are hidden: after 3 seconds without `wake`, but not while `open` (Stage
 * tools, a panel or a note), while the mouse is on one of their buttons, or while the Tab key has reached one.
 * `letGo` is for every turn of the slide: the button Tab reached no longer keeps them.
 */
export function useStageIdle(root: RefObject<HTMLElement>, open: boolean): { idle: boolean; wake: () => void; letGo: () => void } {
  const [idle, setIdle] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabbed = useRef(false);
  // A finger leaves the button it tapped in :hover, so that counts only while a mouse is used.
  const mouse = useRef(mediaMatches("(hover: hover)"));
  const isOpen = useRef(open);
  isOpen.current = open;

  function inUse(): boolean {
    const button = (state: string) => !!root.current?.querySelector(`${STAGE_CONTROLS} button:${state}`);
    return isOpen.current || (mouse.current && button("hover")) || (tabbed.current && button("focus"));
  }
  function startTimer() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => (inUse() ? startTimer() : setIdle(true)), STAGE_IDLE_MS);
  }
  /** The controls Tab kept have their 3 seconds from now on. */
  function letGo() {
    if (tabbed.current) startTimer();
    tabbed.current = false;
  }
  function wake() {
    setIdle(false);
    startTimer();
  }

  // Closing gives the controls their 3 seconds again.
  useEffect(() => {
    wake();
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") tabbed.current = true;
    };
    const onPointer = (e: PointerEvent) => {
      mouse.current = e.pointerType !== "touch";
      if (e.type === "pointerdown") tabbed.current = false;
    };
    const onLeave = (e: FocusEvent) => {
      if (tabbed.current && (e.target as Element).closest(STAGE_CONTROLS)) startTimer();
    };
    const screen = root.current;
    screen?.addEventListener("focusout", onLeave);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("pointermove", onPointer, true);
    return () => {
      screen?.removeEventListener("focusout", onLeave);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("pointermove", onPointer, true);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return { idle, wake, letGo };
}
