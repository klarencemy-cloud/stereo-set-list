import { useEffect, useRef } from "react";

/** Whether the component is still on the page, for what comes back after an await. */
export function useHere(): { readonly current: boolean } {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return here;
}
