import { useRef, useState } from "react";
import { failureOf } from "../noSignal";

export interface ToSend {
  /** What it is, after "You need a connection to": "log in". */
  toDo: string;
  /** Resolves "leaving" once another page is on its way. */
  work: () => Promise<void | "leaving">;
  /** What to say once it is done, when the page stays. */
  says?: string;
  /** What to say about a failure: null when nothing (it was dealt with), undefined for the usual words. */
  explain?: (e: unknown) => string | null | undefined;
  /** Takes the words of a failure that came after its sheet was closed, and says so with true: they aren't said here. */
  late?: (failure: string) => boolean;
}

export interface Sending {
  /** Something is on its way, or the page is being left: nothing more can be sent. */
  busy: boolean;
  error: string;
  said: string;
  /** Says what is wrong without sending anything. */
  refuse: (problem: string) => void;
  send: (what: ToSend) => Promise<void>;
}

/** Sending a form to the site, one at a time, and what to say about it. */
export function useSend(firstError = ""): Sending {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(firstError);
  const [said, setSaid] = useState("");
  // Two presses can come before the button is drawn disabled.
  const underway = useRef(false);

  function say(nextError: string, nextSaid = "") {
    setError(nextError);
    setSaid(nextSaid);
  }

  async function send({ toDo, work, says, explain, late }: ToSend) {
    if (underway.current) return;
    underway.current = true;
    setBusy(true);
    say("");
    try {
      if ((await work()) === "leaving") return;
      say("", says);
    } catch (e) {
      const words = explain?.(e);
      const failure = words === undefined ? failureOf(e, toDo) : (words ?? "");
      say(failure && late?.(failure) ? "" : failure);
    }
    underway.current = false;
    setBusy(false);
  }

  return { busy, error, said, refuse: say, send };
}
