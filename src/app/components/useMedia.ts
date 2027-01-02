import { useEffect, useState } from "react";
import { mediaMatches, mediaQuery } from "../media";

/**
 * Whether a CSS media query fits now, following it live: the phone goes dark at sunset, say, or is turned. Not while the
 * page is printed: paper is narrower than a computer's window, and a button made anew for it loses the focus.
 */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => mediaMatches(query));
  useEffect(() => {
    const mq = mediaQuery(query);
    if (!mq) return;
    const paper = mediaQuery("print");
    const onChange = () => {
      if (!paper?.matches) setMatches(mq.matches);
    };
    onChange();
    // The end of printing too: the window can have changed meanwhile.
    const stops = [mq, paper].map((list) => follow(list, onChange));
    return () => stops.forEach((stop) => stop());
  }, [query]);
  return matches;
}

function follow(list: MediaQueryList | null, onChange: () => void): () => void {
  // Safari before 14 has only the older addListener.
  if (typeof list?.addEventListener === "function") {
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }
  list?.addListener?.(onChange);
  return () => list?.removeListener?.(onChange);
}
