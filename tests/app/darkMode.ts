import { fakeMedia } from "./media";

/** A stand-in for the phone's light/dark setting until the test ends, which the test can switch while stage is open. */
export function fakeDarkMode(dark: boolean) {
  const listeners = new Set<() => void>();
  fakeMedia((query) =>
    query === "(prefers-color-scheme: dark)"
      ? {
          matches: dark,
          addEventListener: (_: string, fn: unknown) => void listeners.add(fn as () => void),
          removeEventListener: (_: string, fn: unknown) => void listeners.delete(fn as () => void),
        }
      : {},
  );
  return {
    set(next: boolean) {
      dark = next;
      listeners.forEach((fn) => fn());
    },
    listeners,
  };
}
