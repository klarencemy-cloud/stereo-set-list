/**
 * A stand-in for the phone's light/dark setting (jsdom has no matchMedia), which a test can switch while stage is
 * open. Put back the real window.matchMedia after the test.
 */
export function fakeDarkMode(dark: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    get matches() {
      return dark;
    },
    media: "(prefers-color-scheme: dark)",
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  window.matchMedia = ((query: string) =>
    query === "(prefers-color-scheme: dark)" ? mq : { matches: false, media: query }) as unknown as typeof window.matchMedia;
  return {
    set(next: boolean) {
      dark = next;
      listeners.forEach((fn) => fn());
    },
    listeners,
  };
}
