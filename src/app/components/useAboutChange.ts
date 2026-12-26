import { useState } from "react";

/** Runs `reset` before anything is drawn when a page goes on to something else than what it was `about`. */
export function useAboutChange(about: string | undefined, reset: () => void): void {
  const [last, setLast] = useState(about);
  if (last === about) return;
  setLast(about);
  reset();
}
