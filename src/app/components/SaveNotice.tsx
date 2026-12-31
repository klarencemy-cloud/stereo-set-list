import type { Ref } from "react";
import ConflictNotice from "./ConflictNotice";
import Note from "./Note";

/** Why the last save failed, with Reload when a bandmate saved first. Nothing when it didn't fail. */
export default function SaveNotice({ error, conflict, onReload, busy, id, box }: { error: string; conflict: unknown; onReload: () => void; busy?: boolean; id?: string; box?: Ref<HTMLDivElement> }) {
  if (!error) return null;
  return conflict ? <ConflictNotice message={error} onReload={onReload} busy={busy} id={id} box={box} /> : <Note kind="bad" id={id} box={box}>{error}</Note>;
}
