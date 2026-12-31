import { touchScreen } from "./media";

/** What had the focus when it was switched off. */
let had: HTMLElement | null = null;

/** What the person did last. */
let last: Event | null = null;

const isOff = (el: Element) => el.matches(":disabled");
const isKey = (e: Event | null): e is KeyboardEvent => e?.type === "keydown";

/** Whether that was to press or pick something. A click can come from the keyboard or a screen reader too. */
const pressed = () => (isKey(last) ? last.key === "Enter" : last?.type === "click" || last?.type === "change");

/** Whether that was a key the page did something else with, such as one that turns stage's slides. */
const keyDidElse = () => isKey(last) && last.defaultPrevented && last.key !== "Enter";

/** On a touch screen, giving the focus to one of these can open the keyboard over the page. */
const opensKeyboard = (el: Element) => el.matches("input:not([type=file], [type=checkbox], [type=radio]), textarea") && touchScreen();

/** Gives `el` the focus: when it is switched off, once it is on again. */
export function giveFocus(el: HTMLElement | null): void {
  el?.focus({ preventScroll: true });
  if (el && isOff(el)) had = el;
}

/** Gives the focus back to what lost it, if that is on again. */
export function giveFocusBack(): void {
  const at = document.activeElement as HTMLElement | null;
  if (at && isOff(at)) {
    // Otherwise it is off for another reason than that the site is busy: stage's columns, on a break.
    if (pressed()) had = at;
  } else if (had && !isOff(had)) {
    const back = had;
    had = null;
    if (at === document.body && !keyDidElse() && !opensKeyboard(back)) back.focus({ preventScroll: true });
  }
}

/**
 * Moves the focus to `next` if what had it went away: the focus is nowhere then. Not where that opens a touch screen's
 * keyboard. A function is called only if so: it can move the page too, which mustn't happen while someone is typing.
 */
export function focusIfLost(next: HTMLElement | null | (() => HTMLElement | null)): void {
  giveFocusBack();
  if (document.activeElement !== document.body) return;
  const el = typeof next === "function" ? next() : next;
  if (!(el && opensKeyboard(el))) giveFocus(el);
}

/** Moves the focus to `next` as `panel` closes, unless something else has it by then. */
export function leavePanel(panel: HTMLElement | null, next: HTMLElement | null): void {
  const at = document.activeElement;
  if (!at || at === document.body || panel?.contains(at)) giveFocus(next);
}

/**
 * Chrome takes the focus from a button that is switched off, as most are while the site is busy, and doesn't give it back.
 * From now on this does, on every page, unless something else has the focus by then or the person did something else.
 */
export function keepFocus(): void {
  for (const what of ["keydown", "pointerdown", "click", "change"]) document.addEventListener(what, (e) => (last = e), true);
  document.addEventListener("pointerdown", (e) => {
    // Another press on the same button is only impatient.
    if (!had?.contains(e.target as Node)) had = null;
  }, true);
  document.addEventListener("focusin", () => (had = null));
  // Called before the screen is drawn: Chrome takes the focus away only when it draws.
  new MutationObserver(giveFocusBack).observe(document, { subtree: true, attributeFilter: ["disabled"] });
}
