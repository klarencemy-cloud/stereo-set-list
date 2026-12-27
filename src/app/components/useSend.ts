import { useRef, useState } from "react";
import { failureOf } from "../noSignal";
import { useFocusKept } from "./useFocusOnceGone";

export interface ToSend {
  /** What it is, after "You need a connection to": "log in". */
  toDo: string;
  /** Resolves "leaving" once another page is on its way. */
  work: () => Promise<void | "leaving">;
  /** What to say once it is done, when the page stays. */
  says?: string;
  /** What to say about a failure: null when nothing (it was dealt with), undefined for the usual words. */
  explain?: (e: unknown) => string | null | undefined;
}

export interface Sending {
  /** Something is on its way, or the page is being left: nothing more can be sent. */
  busy: boolean;
  error: string;
  said: string;
  /** Goes up each time something is said, so that the same words again can be told from the first time. */
  times: number;
  /** Says what is wrong without sending anything. */
  refuse: (problem: string) => void;
  send: (what: ToSend) => Promise<void>;
}

/** Does the work of `what`, and resolves how it went, in words. */
export async function howItWent({ toDo, work, says = "", explain }: ToSend): Promise<"leaving" | { worked: boolean; error: string; said: string }> {
  try {
    if ((await work()) === "leaving") return "leaving";
    return { worked: true, error: "", said: says };
  } catch (e) {
    const words = explain?.(e);
    return { worked: false, error: words === undefined ? failureOf(e, toDo) : (words ?? ""), said: "" };
  }
}

/**
 * One at a time: `run` does nothing while an earlier one is underway, or once the page is being left. `busy` is for
 * switching buttons off, also while `waiting`: after it, the focus is back on the one that had it.
 */
export function useOneAtATime(waiting = false) {
  const [running, setRunning] = useState(false);
  const busy = running || waiting;
  useFocusKept(busy);
  // Two presses can come before the button is drawn disabled.
  const underway = useRef(false);

  async function run(work: () => Promise<void | "leaving">): Promise<void> {
    if (underway.current) return;
    underway.current = true;
    setRunning(true);
    if ((await work()) === "leaving") return;
    underway.current = false;
    setRunning(false);
  }
  return { busy, run };
}

/** Sending a form to the site, one at a time, and what to say about it. */
export function useSend(firstError = ""): Sending {
  const { busy, run } = useOneAtATime();
  const [outcome, setOutcome] = useState({ error: firstError, said: "", times: 0 });
  const say = (error: string, said = "") => setOutcome((before) => ({ error, said, times: before.times + 1 }));

  const send = (what: ToSend) =>
    run(async () => {
      say("");
      const how = await howItWent(what);
      if (how === "leaving") return how;
      say(how.error, how.said);
    });

  return { busy, ...outcome, refuse: (problem) => say(problem), send };
}
