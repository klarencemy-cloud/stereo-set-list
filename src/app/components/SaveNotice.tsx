import ConflictNotice from "./ConflictNotice";
import Note from "./Note";

/** Why the last save failed, with Reload when a bandmate saved first. Nothing when it didn't fail. */
export default function SaveNotice({ error, conflict, onReload, busy }: { error: string; conflict: unknown; onReload: () => void; busy?: boolean }) {
  if (!error) return null;
  return conflict ? <ConflictNotice message={error} onReload={onReload} busy={busy} /> : <Note kind="bad">{error}</Note>;
}
