import { useRef } from "react";

/**
 * `said`, or, while `waiting`, what was said before: gone at a press of Save, what stands by it would move from under
 * the finger.
 */
export function useLastSaid<T>(said: T, waiting: boolean): T {
  const last = useRef(said);
  if (!waiting) last.current = said;
  return last.current;
}
