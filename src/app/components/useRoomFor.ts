import { useLayoutEffect, useRef } from "react";

/**
 * Keeps a variable of the whole page at an element's height, which its words decide: styles.css makes room with it.
 * Not rounded, as what stands right against the element would leave a line of the page between the two.
 */
export function useRoomFor<T extends HTMLElement>(name: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const measure = () => root.setProperty(name, `${ref.current!.getBoundingClientRect().height}px`);
    if (typeof ResizeObserver === "undefined") return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current!, { box: "border-box" });
    return () => {
      ro.disconnect();
      root.removeProperty(name);
    };
  }, [name]);
  return ref;
}
