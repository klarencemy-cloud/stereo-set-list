import { useRef } from "react";

/**
 * `said`, or what was said before it while nothing is being said and the next answer is awaited (`waiting`): gone at a
 * press of Save, what stands by it would move from under the finger.
 */
export function useLastSaid<T>(said: T, saying: unknown, waiting: boolean): T {
  const last = useRef(said);
  if (saying || !waiting) last.current = said;
  return last.current;
}
