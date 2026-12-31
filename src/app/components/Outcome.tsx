import { useRef, type RefObject } from "react";
import Note, { Said } from "./Note";
import { useIntoSight } from "./useIntoSight";
import type { Sending } from "./useSend";

interface Props {
  sending: Pick<Sending, "error" | "said" | "times">;
  /** For a form that is described by its error. */
  errorId?: string;
  /** What stands right under this, to bring into sight with it. */
  under?: RefObject<HTMLElement>;
}

/** How the last thing done in a part of a page went. The page moves to it each time. */
export default function Outcome({ sending: { error, said, times }, errorId, under }: Props) {
  const failure = useRef<HTMLDivElement>(null);
  const success = useRef<HTMLDivElement>(null);
  useIntoSight([error, said], times, [under, failure, success]);
  return (
    <>
      <Note kind="bad" id={errorId} box={failure}>{error}</Note>
      <Said box={success}>{said}</Said>
    </>
  );
}
