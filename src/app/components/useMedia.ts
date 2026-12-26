import { useEffect, useState } from "react";

function mediaQuery(query: string): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query) : null;
}

/** Whether a CSS media query fits this screen and device at this moment (useMedia follows it as it changes). */
export function mediaMatches(query: string): boolean {
  return mediaQuery(query)?.matches ?? false;
}

/** Whether a CSS media query fits now, following it live: the phone goes dark at sunset, say, or is turned. */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => mediaMatches(query));
  useEffect(() => {
    const mq = mediaQuery(query);
    if (!mq) return;
    const onChange = () => setMatches(mq.matches);
    onChange();
    // Safari before 14 has only the older addListener.
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, [query]);
  return matches;
}
