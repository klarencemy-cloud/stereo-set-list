import { mediaMatches } from "./components/useMedia";

/** Whether this phone or computer is set to show less movement. */
export const reducedMotion = () => mediaMatches("(prefers-reduced-motion: reduce)");
