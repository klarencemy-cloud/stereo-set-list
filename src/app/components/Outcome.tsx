import { useEffect, useRef, type RefObject } from "react";
import Note, { Said } from "./Note";
import type { Sending } from "./useSend";

interface Props {
  sending: Pick<Sending, "error" | "said" | "times">;
  /** For a form that is described by its error. */
  errorId?: string;
  /** What stands right under this, to bring into sight with it. */
  under?: RefObject<HTMLElement>;
}

/**
 * How the last thing done in a part of a page went. What was pressed can be far from here, so each time something is said
 * the page moves to it, unless it is in sight already. The focus stays where it is.
 */
export default function Outcome({ sending: { error, said, times }, errorId, under }: Props) {
  const failure = useRef<HTMLDivElement>(null);
  const success = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error && !said) return;
    // The message last: where there isn't room for both, it is the one to see.
    for (const { current } of [...(under ? [under] : []), failure, success]) current?.scrollIntoView?.({ block: "nearest" });
  }, [error, said, times, under]);
  return (
    <>
      <Note kind="bad" id={errorId} box={failure}>{error}</Note>
      <Said box={success}>{said}</Said>
    </>
  );
}
