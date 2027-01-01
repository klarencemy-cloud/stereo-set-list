import { useEffect, useRef } from "react";

/** The most a phone's own address bar takes off the page's height as it comes and goes. */
const BROWSER_BAR = 200;

/** Scrolls the window down at 20 px/s x speed while running. `onEnd` is called once the page can't go further. */
export function useAutoscroll(speed: number, running: boolean, onEnd: () => void): void {
  const ended = useRef(onEnd);
  ended.current = onEnd;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const step = (now: number) => {
      carry += ((now - last) / 1000) * 20 * speed;
      last = now;
      const whole = Math.floor(carry);
      if (whole >= 1) {
        const before = window.scrollY;
        window.scrollBy(0, whole);
        carry -= whole;
        // Only near the end: zoomed out, a small step in the middle can come to nothing too.
        const { scrollHeight, clientHeight } = document.documentElement;
        if (window.scrollY === before && scrollHeight - clientHeight - before < BROWSER_BAR) return ended.current();
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [speed, running]);
}
