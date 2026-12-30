/** A CSS media query to ask or follow; null where there is no screen to ask about. */
export function mediaQuery(query: string): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query) : null;
}

/** Whether a CSS media query fits this screen and device at this moment (useMedia follows it as it changes). */
export function mediaMatches(query: string): boolean {
  return mediaQuery(query)?.matches ?? false;
}

/** Where pages have their phone layout, as in styles.css: a Save bar is at the bottom, and some forms open from a button. */
export const PHONE_LAYOUT = "(max-width: 899px)";
/** Where they have their computer layout. */
export const COMPUTER_LAYOUT = "(min-width: 900px)";

/** Whether this is a phone or tablet: its main pointer is a finger. A laptop with a touch screen still counts as a laptop. */
export const touchScreen = () => mediaMatches("(pointer: coarse)");

/** Whether this phone or computer is set to show less movement. */
export const reducedMotion = () => mediaMatches("(prefers-reduced-motion: reduce)");
