import { useLayoutEffect, useRef } from "react";

/** Keeps a variable of the whole page at an element's height, which its words decide: styles.css makes room with it. */
export function useRoomFor<T extends HTMLElement>(name: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const measure = () => root.setProperty(name, `${Math.ceil(ref.current!.getBoundingClientRect().height)}px`);
    if (typeof ResizeObserver === "undefined") return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current!);
    return () => {
      ro.disconnect();
      root.removeProperty(name);
    };
  }, [name]);
  return ref;
}
