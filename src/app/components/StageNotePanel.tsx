import type { StageNote } from "../../shared/stage";
import { STAGE_NOTE_MAX } from "./stageSettings";

/** What stage shows while Notes is on: the open note to write in, or how to open one. */
export default function StageNotePanel(props: {
  note: StageNote | null;
  onChange: (text: string) => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const { note, onChange, onDelete, onDone } = props;
  return (
    <div className="stage-panel stage-note-panel" role="region" aria-label="Notes">
      {note ? (
        <>
          <input
            type="text"
            className="input"
            aria-label="Note"
            autoFocus
            maxLength={STAGE_NOTE_MAX}
            value={note.text}
            placeholder="A short reminder"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              // The Notes button has the focus next: the same Enter would press it.
              e.preventDefault();
              onDone();
            }}
          />
          <button type="button" className="btn" onClick={onDelete}>
            Delete
          </button>
          <button type="button" className="btn primary" onClick={onDone}>
            Done
          </button>
        </>
      ) : (
        <p>Tap a line to write a note at its end, or a note to change it.</p>
      )}
    </div>
  );
}
