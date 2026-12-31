import type { Ref } from "react";
import { pressUnless } from "../off";
import Note from "./Note";

/**
 * Shown when a save was refused because a bandmate saved first. Nothing is merged on its own:
 * the user decides when to load the other version, though not while something started from this one still runs (`busy`).
 */
export default function ConflictNotice({ message, onReload, busy, id, box }: { message: string; onReload: () => void; busy?: boolean; id?: string; box?: Ref<HTMLDivElement> }) {
  return (
    <Note
      kind="bad"
      id={id}
      box={box}
      action={
        <button type="button" className="btn" {...pressUnless(busy, onReload)}>
          Reload
        </button>
      }
    >
      {message}
    </Note>
  );
}
