import { forwardRef } from "react";
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { notesShown } from "../../shared/stageWrap";
import type { StageMode, StageRow } from "../../shared/stage";
import type { StageView } from "./stageCut";
import type { ShownBackground } from "./stageSettings";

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

/**
 * Stage's screen around the slide: the controls box (the toolbar, then any open panel), the song's title, and the
 * slide area. Stage and the stage PDF both draw it, so a page of the PDF is laid out as the screen is. The controls
 * box sits at the bottom and lets taps through: only the controls catch them, so a tap between them reaches the slide.
 */
export const StageScreen = forwardRef<
  HTMLDivElement,
  Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
    scheme: ShownBackground;
    toolbar: ReactNode;
    panels?: ReactNode;
    title: string | null;
    bodyRef?: Ref<HTMLDivElement>;
    /** Height kept free under the slide, in px, when the controls mustn't cover it. */
    roomBelow?: number;
  }
>(function StageScreen({ scheme, className, toolbar, panels, title, bodyRef, roomBelow = 0, children, ...rest }, ref) {
  return (
    <div {...rest} ref={ref} className={`stage-view stage-on-${scheme}${className ? ` ${className}` : ""}`}>
      <div className="stage-controls">
        <div className="stage-toolbar">{toolbar}</div>
        {panels}
      </div>
      {title !== null && (
        <header className="stage-header">
          <h1 className="stage-title">{title}</h1>
        </header>
      )}
      <div className="stage-body" ref={bodyRef} style={roomBelow > 0 ? { marginBottom: roomBelow } : undefined}>
        {children}
      </div>
    </div>
  );
});

/** Which screen of the song this is, as "2 / 5". */
export function StageCount({ at, of }: { at: number; of: number }) {
  return <span className="stage-count">{`${at} / ${of}`}</span>;
}
