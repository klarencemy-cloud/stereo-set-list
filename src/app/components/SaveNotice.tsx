import ConflictNotice from "./ConflictNotice";

/** Why the last save of a song or gig failed, with Reload when a bandmate saved first. Nothing when it didn't fail. */
export default function SaveNotice({ error, conflict, onReload, busy }: { error: string; conflict: unknown; onReload: () => void; busy?: boolean }) {
  if (!error) return null;
  return conflict ? <ConflictNotice message={error} onReload={onReload} busy={busy} /> : <p role="alert" className="error">{error}</p>;
}
