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
