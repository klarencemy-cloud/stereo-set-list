import { onTestFinished } from "vitest";

/** Answers every media query with `answer` until the test ends (jsdom has no matchMedia). */
export function fakeMedia(answer: (query: string) => Partial<MediaQueryList>) {
  const real = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    ...answer(query),
    media: query,
    // Read again each time, as a real one follows the phone.
    get matches() {
      return answer(query).matches ?? false;
    },
  })) as typeof window.matchMedia;
  onTestFinished(() => {
    window.matchMedia = real;
  });
}

/** Makes one media query fit or not until the test ends, no other one ever. The test can change it while the page is open. */
export function fakeSwitch(what: string, on: boolean) {
  const listeners = new Set<() => void>();
  fakeMedia((query) =>
    query === what
      ? {
          matches: on,
          addEventListener: (_: string, fn: unknown) => void listeners.add(fn as () => void),
          removeEventListener: (_: string, fn: unknown) => void listeners.delete(fn as () => void),
        }
      : {},
  );
  return {
    set(next: boolean) {
      on = next;
      listeners.forEach((fn) => fn());
    },
    listeners,
  };
}
