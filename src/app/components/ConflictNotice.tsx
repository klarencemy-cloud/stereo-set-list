import Note from "./Note";

/**
 * Shown when a save was refused because a bandmate saved first. Nothing is merged on its own:
 * the user decides when to load the other version, though not while something started from this one still runs (`busy`).
 */
export default function ConflictNotice({ message, onReload, busy = false }: { message: string; onReload: () => void; busy?: boolean }) {
  return (
    <Note
      kind="bad"
      action={
        <button type="button" className="btn" disabled={busy} onClick={onReload}>
          Reload
        </button>
      }
    >
      {message}
    </Note>
  );
}
