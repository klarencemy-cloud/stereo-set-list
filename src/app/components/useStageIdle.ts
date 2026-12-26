import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { mediaMatches } from "../media";

/** The block with all of stage's controls, and how to find it. */
export const STAGE_CONTROLS_CLASS = "stage-controls";
export const STAGE_CONTROLS = `.${STAGE_CONTROLS_CLASS}`;

/** The controls and the pointer hide this long after the last sign of use (see `useStageIdle`). */
const STAGE_IDLE_MS = 3000;

/**
 * Whether the pointer last used is a mouse; null before any. Kept outside the stage, since each song has its own: a
 * tablet with a mouse says its main pointer is a finger, so asking it again in the next song would give the wrong answer.
 */
let usesMouse: boolean | null = null;

/**
 * Whether stage's controls (and the pointer) are hidden: `STAGE_IDLE_MS` after the last `wake`, mouse move or
 * focus on one of them, but not while `open` (Stage tools, a panel or Notes), while the mouse is on one of their
 * buttons, or while the Tab key has reached one.
 * `letGo` is for every turn of the slide: the button Tab reached no longer keeps them.
 */
export function useStageIdle(root: RefObject<HTMLElement>, open: boolean): { idle: boolean; wake: () => void; letGo: () => void } {
  const [idle, setIdle] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabbed = useRef(false);
  const isOpen = useRef(open);
  isOpen.current = open;

  function inUse(): boolean {
    const button = (state: string) => !!root.current?.querySelector(`${STAGE_CONTROLS} button:${state}`);
    // A finger or a pen can leave the button it tapped in :hover, so that counts only while a mouse is used.
    const mouse = usesMouse ?? mediaMatches("(hover: hover)");
    return isOpen.current || (mouse && button("hover")) || (tabbed.current && button("focus"));
  }
  function startTimer() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => (inUse() ? startTimer() : setIdle(true)), STAGE_IDLE_MS);
  }
  /** The controls Tab kept have their time from now on. */
  function letGo() {
    if (tabbed.current) startTimer();
    tabbed.current = false;
  }
  function wake() {
    setIdle(false);
    startTimer();
  }

  // Closing gives the controls their time again.
  useEffect(() => {
    wake();
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") tabbed.current = true;
    };
    const onPointer = (e: PointerEvent) => {
      usesMouse = e.pointerType === "mouse";
      if (e.type === "pointerdown") tabbed.current = false;
      // A touch screen reports a move with every tap, so a finger moving doesn't bring the controls back.
      else if (e.pointerType !== "touch") wake();
    };
    const onControls = (e: FocusEvent) => !!(e.target as Element).closest(STAGE_CONTROLS);
    const onReach = (e: FocusEvent) => {
      if (onControls(e)) wake();
    };
    const onLeave = (e: FocusEvent) => {
      if (tabbed.current && onControls(e)) startTimer();
    };
    const screen = root.current;
    screen?.addEventListener("focusin", onReach);
    screen?.addEventListener("focusout", onLeave);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("pointermove", onPointer, true);
    return () => {
      screen?.removeEventListener("focusin", onReach);
      screen?.removeEventListener("focusout", onLeave);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("pointermove", onPointer, true);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return { idle, wake, letGo };
}
