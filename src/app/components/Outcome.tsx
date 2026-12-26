import Note, { Said } from "./Note";
import type { Sending } from "./useSend";

/** How the last thing done in a part of a page went. `errorId` is for a form that is described by its error. */
export default function Outcome({ sending, errorId }: { sending: Pick<Sending, "error" | "said">; errorId?: string }) {
  return (
    <>
      <Note kind="bad" id={errorId}>{sending.error}</Note>
      <Said>{sending.said}</Said>
    </>
  );
}
