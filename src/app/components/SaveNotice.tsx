import type { Ref } from "react";
import ConflictNotice from "./ConflictNotice";
import Note from "./Note";

/** Why the last save failed, with Reload when a bandmate saved first. Nothing when it didn't fail. */
export default function SaveNotice({ error, conflict, onReload, busy, box }: { error: string; conflict: unknown; onReload: () => void; busy?: boolean; box?: Ref<HTMLDivElement> }) {
  if (!error) return null;
  return conflict ? <ConflictNotice message={error} onReload={onReload} busy={busy} box={box} /> : <Note kind="bad" box={box}>{error}</Note>;
}
