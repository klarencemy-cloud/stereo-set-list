import { mediaMatches } from "./media";

/** What had the focus when it was switched off. */
let had: HTMLElement | null = null;

const isOff = (el: Element) => el.matches(":disabled");

/** On a touch screen, giving the focus to one of these can open the keyboard over the page. */
const opensKeyboard = (el: Element) => el.matches("input:not([type=file], [type=checkbox], [type=radio]), textarea") && mediaMatches("(pointer: coarse)");

/** Gives `el` the focus: when it is switched off, once it is on again. */
export function giveFocus(el: HTMLElement | null): void {
  el?.focus({ preventScroll: true });
  if (el && isOff(el)) had = el;
}

/** What has the focus, or gets it back now. */
export function focused(): HTMLElement | null {
  const at = document.activeElement as HTMLElement | null;
  if (at && isOff(at)) had = at;
  else if (had && !isOff(had)) {
    const back = had;
    had = null;
    if (at === document.body && !opensKeyboard(back)) back.focus({ preventScroll: true });
  }
  return document.activeElement as HTMLElement | null;
}

/** Moves the focus to `next` if what had it went away: the focus is nowhere then. */
export function focusIfLost(next: HTMLElement | null): void {
  if (focused() === document.body) giveFocus(next);
}

/**
 * Chrome takes the focus from a button that is switched off, as most are while the site is busy, and doesn't give it back.
 * From now on this does, on every page, unless something else has the focus by then.
 */
export function keepFocus(): void {
  // Called before the screen is drawn: Chrome takes the focus away only when it draws.
  new MutationObserver(focused).observe(document, { subtree: true, attributeFilter: ["disabled"] });
  document.addEventListener("focusin", () => (had = null));
}
