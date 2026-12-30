import { useEffect, useRef, useState } from "react";
import { focusIfLost } from "../keepFocus";
import { howItWent, useOneAtATime, type Sending, type ToSend } from "./useSend";

export interface ToSendFromPage extends Omit<ToSend, "explain"> {
  /** As in `ToSend`. `stillOpen`: the sheet it came from is there to show it. */
  explain?: (e: unknown, stillOpen: boolean) => string | null | undefined;
  /**
   * What failed, for when its sheet is no longer there to show it: "Could not delete Rehearsal." For a page where another
   * sheet can be opened meanwhile, so it isn't clear by itself.
   */
  failed?: string;
  /** Where the focus goes once this closed its sheet, instead of back to what opened that. */
  goTo?: () => HTMLElement | null | undefined;
}

/** Sending as an open sheet, or one part of the page, sees it. */
export interface PageSending extends Sending {
  send: (what: ToSendFromPage) => Promise<void>;
}

/** One opening of a sheet: the same sheet opened again is another one. */
interface Opened<Part, Sheet> {
  sheet: Sheet;
  part: Part;
}

/** Also when the one was closed and opened again. */
const sameSheet = <Part, Sheet>(a: Opened<Part, Sheet> | null, b: Opened<Part, Sheet> | null) =>
  JSON.stringify(a?.sheet) === JSON.stringify(b?.sheet);

/**
 * Sending for a page whose parts and sheets each change something: one change at a time for all of it, so none is sent
 * twice and the answers can't come back in another order.
 *
 * A change asked for in a sheet closes that sheet once it worked, and no other: one can be opened while another's change
 * is on its way. A failure is said in the sheet it came from while that is open, anything else in the part of the page it
 * belongs to.
 */
export function usePageSend<Part extends string, Sheet>({ waiting = false, stillAsks = () => true }: {
  /** Holds everything back while something isn't ready to be sent yet. */
  waiting?: boolean;
  /** Whether a sheet still has something to ask, with things as they are now. One that hasn't is closed. */
  stillAsks?: (sheet: Sheet) => boolean;
} = {}) {
  type Open = Opened<Part, Sheet>;
  const { busy, run } = useOneAtATime(waiting);
  const [asked, setAsked] = useState<Open | null>(null);
  const open = asked && stillAsks(asked.sheet) ? asked : null;
  const [failures, setFailures] = useState<{ from: Open | null; part: Part; error: string; failed?: string; nth: number }[]>([]);
  const [said, setSaid] = useState<{ part: Part; text: string; nth: number } | null>(null);
  /** How often something was said so far. */
  const times = useRef(0);

  // For what comes back after an await: by then the sheet can be closed, or another one open.
  const showing = useRef(open);
  showing.current = open;

  useEffect(() => {
    if (asked && !open) setAsked(null);
  }, [asked, open]);

  // What opened the sheet may be gone or switched off by now: then the focus would be nowhere.
  const heading = useRef<HTMLHeadingElement>(null);
  const hadSheet = useRef(false);
  const goTo = useRef<ToSendFromPage["goTo"]>();
  useEffect(() => {
    if (hadSheet.current && !open) {
      goTo.current?.()?.focus({ preventScroll: true });
      focusIfLost(heading.current);
    }
    goTo.current = undefined;
    hadSheet.current = open !== null;
  }, [open]);

  /** Takes away what was said before. An open sheet takes only its own: what the page says may not have been seen yet. */
  function startAfresh() {
    setFailures((all) => (open ? all.filter((f) => f.from !== open) : []));
    if (!open) setSaid(null);
  }
  function send(part: Part, { failed, goTo: next, explain, ...what }: ToSendFromPage): Promise<void> {
    const stillOpen = () => open !== null && showing.current === open;
    return run(async () => {
      startAfresh();
      const how = await howItWent({ ...what, explain: (e) => explain?.(e, stillOpen()) });
      if (how === "leaving") return how;
      const nth = ++times.current;
      if (how.error) setFailures((all) => [...all, { from: open, part, error: how.error, failed, nth }]);
      if (!how.worked) return;
      setSaid({ part, text: how.said, nth });
      // The same change can have failed before, after its sheet was closed.
      setFailures((all) => all.filter((f) => f.failed !== failed || !sameSheet(f.from, open)));
      if (!stillOpen()) return;
      goTo.current = next;
      setAsked(null);
    });
  }
  /** Says what is wrong in `part`, or in the open sheet, without sending anything. */
  function refuse(part: Part, problem: string) {
    startAfresh();
    const nth = ++times.current;
    if (problem) setFailures((all) => [...all, { from: open, part, error: problem, nth }]);
  }
  /**
   * Says in `part` how something went that isn't sent from here, whatever sheet is open by then. Takes back all the page
   * said before, in any of its parts, and "" does only that; an open sheet keeps what it says itself.
   */
  function tell(part: Part, problem: string) {
    const nth = ++times.current;
    setSaid(null);
    setFailures((all) => [
      ...all.filter((f) => f.from && f.from === showing.current),
      ...(problem ? [{ from: null, part, error: problem, nth }] : []),
    ]);
  }
  /** Opens a sheet that belongs to `part`. */
  function ask(part: Part, sheet: Sheet) {
    startAfresh();
    setAsked({ sheet, part });
  }
  function closeSheet() {
    setFailures((all) => all.filter((f) => f.from !== open));
    setAsked(null);
  }

  /** Sending as one part of the page sees it. */
  function at(part: Part): PageSending {
    const last = failures.filter((f) => f.part === part && (!f.from || f.from !== open)).at(-1);
    const done = said?.part === part && said.text ? said : null;
    return {
      busy,
      error: last ? (last.from && last.failed ? `${last.failed} ${last.error}` : last.error) : "",
      said: done?.text ?? "",
      times: Math.max(last?.nth ?? 0, done?.nth ?? 0),
      refuse: (problem) => refuse(part, problem),
      send: (what) => send(part, what),
    };
  }
  const inSheet = open && failures.filter((f) => f.from === open).at(-1);
  /** Sending as the open sheet sees it. */
  const sending: PageSending = {
    busy,
    error: inSheet?.error ?? "",
    said: "",
    times: inSheet?.nth ?? 0,
    refuse: (problem) => {
      if (open) refuse(open.part, problem);
    },
    send: async (what) => {
      if (open) await send(open.part, what);
    },
  };

  return { sending, send, refuse, tell, at, sheet: open?.sheet ?? null, ask, closeSheet, heading };
}
