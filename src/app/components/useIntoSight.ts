import { useEffect, type RefObject } from "react";

/**
 * Each time one of `messages` is said, or what it stands for opens, the page moves to every one of `boxes`, unless it is
 * in sight already: what was pressed can be far from there. Where there isn't room for all, the last is the one to see.
 * The focus stays where it is. `times` tells the same message, said again, apart.
 */
export function useIntoSight(messages: unknown[], times: number | undefined, boxes: (RefObject<HTMLElement> | undefined)[]) {
  useEffect(() => {
    if (!messages.some(Boolean)) return;
    for (const box of boxes) box?.current?.scrollIntoView?.({ block: "nearest" });
  }, [...messages, times, ...boxes]);
}
