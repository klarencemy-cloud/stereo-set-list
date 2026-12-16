import type { ReactNode } from "react";
import { notesShown } from "../../shared/stageWrap";
import type { StageMode, StageRow } from "../../shared/stage";
import type { StageView } from "./stageCut";

/** A row's notes, after its words; an empty one (still being written) shows as an ellipsis. */
function RowNotes({ row }: { row: StageRow }) {
  return (
    <>
      {notesShown(row).map((shown, i) => {
        const note = row.notes![i];
        return (
          <span key={i} className="stage-note" data-note={note.id}>
            {note.text ? shown : `${shown}…`}
          </span>
        );
      })}
    </>
  );
}

function RowLine({ row, continued, rowId }: { row: StageRow; continued: boolean; rowId: string }) {
  const { line } = row;
  if (line.kind === "section") {
    return (
      <div className="stage-row stage-label" data-row={rowId}>
        {`[${line.label}]${continued ? " (cont.)" : ""}`}
        <RowNotes row={row} />
      </div>
    );
  }
  return (
    <div className="stage-row" data-row={rowId}>
      {line.parts.map((p, j) =>
        p.type === "chord" ? (
          <span key={j} className="stage-chord">{p.chord}</span>
        ) : (
          <span key={j}>{p.text}</span>
        ),
      )}
      <RowNotes row={row} />
    </div>
  );
}

/**
 * One screen of stage as it is drawn: a slide's columns, a break, or "No lyrics or chords yet". Stage on the screen
 * and the stage PDF both draw through here. `unavailable` is what a song that isn't there shows.
 */
export default function StageSlide({
  view,
  mode,
  fontSize,
  unavailable = null,
}: {
  view: StageView;
  mode: StageMode;
  fontSize: number;
  unavailable?: ReactNode;
}) {
  return (
    <div className={`stage-slide${mode === "chords" ? " stage-chords-only" : ""}`} data-testid="stage-slide" style={{ fontSize }}>
      {view.kind === "song" &&
        view.slide.columns.map((col, c) => (
          <div className="stage-column" key={c}>
            {col.map((row, r) => (
              <RowLine key={r} row={row} rowId={`${c}:${r}`} continued={view.slide.continued && c === 0 && r === 0} />
            ))}
          </div>
        ))}
      {view.kind === "break" && <div className="stage-break">{view.label}</div>}
      {view.kind === "empty" && <div className="stage-break">No lyrics or chords yet</div>}
      {view.kind === "unavailable" && unavailable}
    </div>
  );
}

/** The song's title at the top of stage. */
export function StageHeader({ title }: { title: string }) {
  return (
    <header className="stage-header">
      <h1 className="stage-title">{title}</h1>
    </header>
  );
}

/** Which screen of the song this is, as "2 / 5". */
export function StageCount({ at, of }: { at: number; of: number }) {
  return <span className="stage-count">{`${at} / ${of}`}</span>;
}
