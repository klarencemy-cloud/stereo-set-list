import { vi, onTestFinished } from "vitest";
import { act } from "@testing-library/react";

/** A page `height` px high in a window of 600, which jsdom doesn't lay out, and a clock its frames go by. */
export function scrollingPage(height: number) {
  const page = { y: 0, height };
  const root = document.documentElement;
  const view = 600;
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  const own: [object, string][] = [];
  const define = (on: object, name: string, get: () => unknown) => {
    Object.defineProperty(on, name, { configurable: true, get });
    own.push([on, name]);
  };
  const kept = { scrollY: Object.getOwnPropertyDescriptor(window, "scrollY"), innerHeight: Object.getOwnPropertyDescriptor(window, "innerHeight") };
  define(window, "scrollY", () => page.y);
  define(window, "innerHeight", () => view);
  define(root, "scrollHeight", () => page.height);
  define(root, "clientHeight", () => view);
  const to = (y: number) => {
    const at = Math.max(0, Math.min(page.height - view, y));
    if (at === page.y) return;
    page.y = at;
    window.dispatchEvent(new Event("scroll"));
  };
  const spies = [
    vi.spyOn(window, "scrollBy").mockImplementation(((_x: number, by: number) => to(page.y + by)) as typeof window.scrollBy),
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame)),
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => void (frames = [])),
    vi.spyOn(performance, "now").mockImplementation(() => now),
  ];
  onTestFinished(() => {
    spies.forEach((spy) => spy.mockRestore());
    for (const [on, name] of own) Reflect.deleteProperty(on, name);
    for (const [name, was] of Object.entries(kept)) if (was) Object.defineProperty(window, name, was);
  });
  return {
    get y() {
      return page.y;
    },
    /** The person scrolls the page there. */
    to: (y: number) => act(() => to(y)),
    /** The app scrolls it there: the browser tells of that afterwards. */
    jump: (y: number) => {
      page.y = y;
      queueMicrotask(() => window.dispatchEvent(new Event("scroll")));
    },
    /** The page gets longer or shorter. */
    grow: (to: number) => void (page.height = to),
    /** Lets this many seconds go by, ten frames in each. */
    seconds: (n: number) =>
      act(() => {
        for (let i = 0; i < n * 10; i++) {
          now += 100;
          const due = frames;
          frames = [];
          due.forEach((frame) => frame(now));
        }
      }),
  };
}
