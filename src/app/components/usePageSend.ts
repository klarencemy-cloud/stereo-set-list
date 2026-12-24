import { useEffect, useRef, useState } from "react";
import { useSend, type Sending } from "./useSend";

/**
 * Sending for a page whose parts and sheets each change something: one change at a time for all of it, so none is sent
 * twice and the answers can't come back in another order. How it went is said in the open sheet, or once that is closed
 * in the part of the page it belongs to. `waiting` holds everything back while something isn't ready to be sent yet.
 */
export function usePageSend<Part extends string, Sheet>(waiting = false) {
  const inner = useSend();
  const sending: Sending = { ...inner, busy: inner.busy || waiting };
  const [part, setPart] = useState<Part | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);

  /** Whether the open sheet is there now, for work that began before it was closed. */
  const sheetOpen = useRef(false);
  sheetOpen.current = sheet !== null;

  // What opened the sheet may be gone or switched off by now: then the focus would be nowhere.
  const heading = useRef<HTMLHeadingElement>(null);
  const hadSheet = useRef(false);
  useEffect(() => {
    if (hadSheet.current && !sheet && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    hadSheet.current = sheet !== null;
  }, [sheet]);

  function send(where: Part, what: Parameters<Sending["send"]>[0]): Promise<void> {
    if (!inner.busy) setPart(where);
    return inner.send(what);
  }
  /** Says what is wrong in `where` without sending anything. */
  function refuse(where: Part, problem: string) {
    setPart(where);
    inner.refuse(problem);
  }
  function ask(where: Part, next: Sheet) {
    if (sending.busy) return;
    refuse(where, "");
    setSheet(next);
  }
  function closeSheet() {
    setSheet(null);
    if (!inner.busy) inner.refuse("");
  }
  /** Sending as one part of the page sees it. */
  function at(where: Part): Sending {
    const here = !sheet && part === where;
    return { ...sending, error: here ? inner.error : "", said: here ? inner.said : "", send: (what) => send(where, what) };
  }
  return { sending, send, refuse, at, sheet, setSheet, ask, closeSheet, sheetOpen, heading };
}
