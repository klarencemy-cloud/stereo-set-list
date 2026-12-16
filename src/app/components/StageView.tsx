import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { STAGE_MODES, holdsNote, isNoteRow, lineOfRow, newNote, noteOn, slideShowing, stageSlides } from "../../shared/stage";
import { heightOf, notesShown, rowLength } from "../../shared/stageWrap";
import type { LineRef, Slide, StageMode, StageRow } from "../../shared/stage";
import { randomId } from "../device";
import { tapTurn, useStageNav } from "./useStageNav";
import { useOnline } from "./useOnline";
import {
  STAGE_BACKGROUNDS,
  STAGE_COLOURS,
  STAGE_NOTE_MAX,
  STAGE_TEXT_SIZES,
  clearStageColours,
  pickStageColour,
  shownBackground,
  usePhoneDark,
  useSongStageMode,
  useStageColours,
  useStageColumns,
  useStageNotes,
  useStageTextSize,
} from "./stageSettings";
import type { StageBackground } from "./stageSettings";
import type { StageNote } from "../../shared/stage";

const BACKGROUND_NAMES: Record<StageBackground, string> = { auto: "Auto", white: "White", black: "Black" };

/** The sizes a slide fitted to the screen stays between, in px, and the line height as a multiple of the text size. */
const MIN_PX = 18;
const MAX_PX = 56;
const LINE_EM = 1.3;
/** A monospace character is about this wide for its height, until the real width is measured. */
const CHAR_EM_GUESS = 0.6;
/** The controls and the pointer hide after this long without a mouse move or a tap. */
export const STAGE_IDLE_MS = 3000;

/** A click this soon after the press that closed a panel belongs to that press, so it doesn't turn the slide. */
const TAP_MS = 1000;

const MODE_NAMES: Record<StageMode, string> = { lyrics: "Lyrics", both: "Both", chords: "Chords" };

type View = { kind: "song"; slide: Slide } | { kind: "break"; label: string } | { kind: "empty" } | { kind: "unavailable" };

/** A song that is still loading or failed to load (offline and not saved, or a server error). */
export interface StageUnavailable {
  /** Why the song failed to load; null while it is still loading. */
  error: string | null;
  /** Its place in the setlist (1-based) and the setlist's length; null outside a gig. */
  place: { at: number; of: number } | null;
}

export interface StageViewProps {
  songId: string;
  /** Null when not even the setlist knows it (a song that didn't load, opened outside a gig). */
  title: string | null;
  /** The gig stage was opened from; null from the Songs list. */
  gigId: string | null;
  /** The sheet in the band key and this device's spelling. */
  content: string;
  /** The breaks between this song and the next in the gig, each a slide of its own. */
  breaks: string[];
  /** Open on the last slide (coming back from the next song). */
  startAtEnd: boolean;
  onNextSong: (() => void) | null;
  onPrevSong: (() => void) | null;
  onExit: () => void;
  /**
   * Set when the song isn't there to show: stage shows why on a screen of its own (then the breaks after it), and the
   * clicker, swipes and taps carry on to the next song or back, so a gig never stalls on one song.
   */
  unavailable?: StageUnavailable | null;
}

/** The size of the slide area, and how wide one monospace character is for its height. */
function useBox(ref: React.RefObject<HTMLElement>): { width: number; height: number; charEm: number } {
  const [box, setBox] = useState({ width: 0, height: 0, charEm: CHAR_EM_GUESS });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const probe = document.createElement("span");
      probe.textContent = "0".repeat(50);
      probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font-size:100px";
      el.appendChild(probe);
      const w = probe.getBoundingClientRect().width;
      el.removeChild(probe);
      const cs = getComputedStyle(el);
      const px = (v: string) => parseFloat(v) || 0;
      setBox({
        width: Math.max(0, el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight)),
        height: Math.max(0, el.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom)),
        charEm: w > 0 ? w / 5000 : CHAR_EM_GUESS,
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** The width of one column, in px, with the gap between two columns taken out (matches .stage-slide's gap). */
function columnWidth(width: number, columns: number): number {
  const gap = 0.06 * width;
  return (width - gap * (columns - 1)) / columns;
}

/**
 * The biggest text size at which `columns` fit the area, kept between the readable limits, laid out as `across`
 * columns side by side (a slide's own columns, or two when weighing a part to take in beside a two-column part).
 */
function fitSize(columns: StageRow[][], across: number, box: { width: number; height: number; charEm: number }): number {
  const min = MIN_PX;
  const max = MAX_PX;
  if (box.height <= 0 || box.width <= 0) return max;
  const rows = Math.max(1, ...columns.map((c) => c.length));
  const chars = Math.max(1, ...columns.flat().map(rowLength));
  const colWidth = columnWidth(box.width, across);
  const clamp = (px: number) => Math.min(max, Math.max(min, px));
  // Only the words set the width: a note never makes the text smaller, it takes rows instead.
  const fit = clamp(Math.min(box.height / (rows * LINE_EM), colWidth / (chars * box.charEm)));
  // A note beside a line carries on below when the text grows bigger than the size the song was cut at: count those rows.
  const perRow = Math.max(1, Math.floor(colWidth / (fit * box.charEm) + 1e-6));
  const tall = Math.max(1, ...columns.map((c) => heightOf(c, perRow)));
  return tall > rows ? clamp(Math.min(fit, box.height / (tall * LINE_EM))) : fit;
}

/** A row's notes, after its words; an empty one (still being written) shows as an ellipsis. */
function RowNotes({ row }: { row: StageRow }) {
  return (
    <>
      {notesShown(row).map((shown, i) => {
        const note = row.notes![i];
        return (
          <span key={i} className="stage-note" data-note={note.id}>
            {note.text ? shown : `${shown}\u2026`}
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

/** Stage: the song full screen as slides, to read from while playing live. */
export default function StageView(props: StageViewProps) {
  const { songId, title, gigId, content, breaks, onNextSong, onPrevSong, onExit, unavailable = null } = props;
  const missing = unavailable !== null;
  const online = useOnline();
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const box = useBox(bodyRef);
  // Null fits each slide to the screen; a size chosen with A− or A+ is the same on every slide, and lines wider than
  // the screen at that size wrap.
  const [textSize, setTextSize] = useStageTextSize();
  /** The size the song is cut into slides at: the chosen one, or the smallest a fitted slide can be. */
  const cutPx = textSize ?? MIN_PX;
  const [colours, setColours] = useStageColours();
  const phoneDark = usePhoneDark();
  /** The background showing now, and the colours picked for it. */
  const scheme = shownBackground(colours.background, phoneDark);
  const picks = colours[scheme];
  const [columns, setColumns] = useStageColumns(songId);
  const [mode, setMode] = useSongStageMode(songId, gigId);
  const [choosingColours, setChoosingColours] = useState(false);
  const [notes, setNotes] = useStageNotes(songId);
  /** Notes on: a tap on a line writes or opens its note instead of turning the slide. */
  const [writingNotes, setWritingNotes] = useState(false);
  /** The note open in the panel. */
  const [editingId, setEditingId] = useState<string | null>(null);
  // An empty note shows only while it is open, as it is being written.
  const shownNotes = useMemo(() => notes.filter((n) => n.text.trim() !== "" || n.id === editingId), [notes, editingId]);
  const capacity = box.height > 0 ? Math.floor(box.height / (cutPx * LINE_EM)) : Infinity;

  const views = useMemo((): View[] => {
    if (missing) return [{ kind: "unavailable" }, ...breaks.map((label): View => ({ kind: "break", label }))];
    const slides = stageSlides(content, {
      mode,
      capacity,
      notes: shownNotes,
      columnsOf: (part) => columns[part] ?? 1,
      // Characters across a column at the size the song is cut at: longer lines wrap onto more rows.
      widthOf: (n) => (box.width > 0 ? Math.floor(columnWidth(box.width, n) / (cutPx * box.charEm)) : Infinity),
      // Fitted to the screen, a part is taken in beside a two-column part only if the text stays as big. A chosen
      // size doesn't change, so it needs no such check.
      sizeOf: textSize === null ? (cols) => fitSize(cols, 2, box) : undefined,
      // Fitted to the screen, a long note pushes a line onto the next slide rather than make the text smaller.
      roomAt:
        textSize === null && box.height > 0 && box.width > 0
          ? (cols) => {
              const px = fitSize(cols, cols.length, box);
              return {
                rows: Math.floor(box.height / (px * LINE_EM) + 1e-6),
                width: Math.floor(columnWidth(box.width, cols.length) / (px * box.charEm) + 1e-6),
              };
            }
          : undefined,
    });
    const out: View[] = slides.map((slide) => ({ kind: "song", slide }));
    if (out.length === 0) out.push({ kind: "empty" });
    for (const label of breaks) out.push({ kind: "break", label });
    return out;
  }, [missing, content, mode, capacity, columns, breaks, box, cutPx, textSize, shownNotes]);

  const [pos, setPos] = useState<number | "end">(props.startAtEnd ? "end" : 0);
  const index = pos === "end" ? views.length - 1 : Math.min(pos, views.length - 1);
  const view = views[index];

  // When the slides are cut again (a new text size, columns or mode), stay on the lines that were showing, not on
  // the same slide number, which may now hold another part of the song.
  const showing = useRef<LineRef | null>(null);
  useLayoutEffect(() => {
    const was = showing.current;
    // Opened on the last slide (back from the next song): it stays on the last slide, whatever comes in.
    if (!was || pos === "end") return;
    // Song slides come first in views, so a slide's place among them is its place in views.
    const i = slideShowing(was, views.flatMap((v) => (v.kind === "song" ? [v.slide] : [])));
    if (i >= 0 && i !== index) setPos(i);
    // Only a new cut moves the slide; turning a slide is the reader's own doing.
  }, [views]);
  useLayoutEffect(() => {
    if (view.kind !== "song") {
      showing.current = null;
      return;
    }
    const rows = view.slide.columns.flat();
    const first = rows.find((r) => r.sourceIndex >= 0) ?? rows[0];
    showing.current = first ? { part: first.part, sourceIndex: first.sourceIndex } : null;
  }, [view]);

  // Made afresh each render, so the clicker, swipes and taps always see the slide showing now.
  const nav = {
    next: () => {
      if (index < views.length - 1) setPos(index + 1);
      else onNextSong?.();
    },
    prev: () => {
      if (index > 0) setPos(index - 1);
      else onPrevSong?.();
    },
  };
  useStageNav(rootRef, { ...nav, exit: onExit });

  // The controls show on a mouse move or a tap in the middle, and hide (with the pointer) when left alone.
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepControls = choosingColours || writingNotes;
  function wake() {
    setIdle(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setIdle(true), STAGE_IDLE_MS);
  }
  useEffect(() => {
    wake();
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, []);

  function onTap(e: ReactMouseEvent) {
    if ((e.target as HTMLElement).closest("button, textarea, input, .stage-toolbar, .stage-panel")) return;
    if (writingNotes) {
      tapForNote(e.target as HTMLElement);
      return;
    }
    if (performance.now() - swallowedAt.current < TAP_MS) return;
    const turn = tapTurn(e.clientX);
    if (turn) nav[turn]();
    else wake();
  }

  const slide = view.kind === "song" ? view.slide : null;
  const fontSize = textSize ?? (slide ? fitSize(slide.columns, slide.columns.length, box) : MAX_PX);
  const slideColumns = slide ? (columns[slide.part] ?? 1) : 1;
  function chooseColumns(n: 1 | 2) {
    if (!slide) return;
    const next = { ...columns };
    if (n === 2) next[slide.part] = 2;
    else delete next[slide.part];
    setColumns(next);
  }
  /** `list` without the open note when it was left empty: an empty note is thrown away. */
  function withoutEmpty(list: StageNote[]): StageNote[] {
    return list.filter((n) => n.id !== editingId || n.text.trim() !== "");
  }
  function closeNote() {
    setNotes(withoutEmpty(notes));
    setEditingId(null);
  }
  function openNote(id: string) {
    setNotes(withoutEmpty(notes.filter((n) => n.id !== id)).concat(notes.filter((n) => n.id === id)));
    setEditingId(id);
  }
  function changeNote(text: string) {
    setNotes(notes.map((n) => (n.id === editingId ? { ...n, text } : n)));
  }
  /** Done (or Enter) and Delete finish with the note and turn Notes off, so the next tap turns the slide again. */
  function finishNote() {
    closeNote();
    setWritingNotes(false);
  }
  function deleteNote() {
    setNotes(notes.filter((n) => n.id !== editingId));
    setEditingId(null);
    setWritingNotes(false);
  }
  function toggleNotes() {
    if (writingNotes) closeNote();
    setChoosingColours(false);
    setWritingNotes(!writingNotes);
  }
  /** With Notes on: a tap on a note opens it, a tap on a line opens the line's note or starts one there. */
  function tapForNote(target: HTMLElement) {
    const noteEl = target.closest<HTMLElement>("[data-note]");
    if (noteEl?.dataset.note) return openNote(noteEl.dataset.note);
    const [c, r] = (target.closest<HTMLElement>("[data-row]")?.dataset.row ?? "").split(":").map(Number);
    const row = slide?.columns[c]?.[r];
    if (!row) return closeNote();
    if (isNoteRow(row)) return openNote(row.notes![0].id);
    if (!holdsNote(row)) return closeNote();
    // One note a line: a tap on a line that has one opens it.
    const at = lineOfRow(row);
    const own = noteOn(content, notes, at);
    if (own) return openNote(own.id);
    const note = newNote(content, at, randomId());
    setNotes([...withoutEmpty(notes), note]);
    setEditingId(note.id);
  }
  const editingNote = notes.find((n) => n.id === editingId) ?? null;

  // A− and A+ step from the size showing now, so every press changes it, even from a fitted slide.
  const bigger = STAGE_TEXT_SIZES.find((px) => px > fontSize * 1.02) ?? null;
  const smaller = [...STAGE_TEXT_SIZES].reverse().find((px) => px < fontSize / 1.02) ?? null;

  // A press outside the open panel closes it, and that press does nothing else: it doesn't turn the slide. The
  // panel's own button is part of the panel, so it still toggles it.
  const swallowedAt = useRef(-Infinity);
  useEffect(() => {
    if (!choosingColours) return;
    function onDown(e: PointerEvent) {
      const t = e.target as Element | null;
      if (t?.closest?.(".stage-panel, [data-panel-toggle]")) return;
      // Only a press on the slide itself is swallowed; a toolbar button still does what it does.
      if (!t?.closest?.("button")) swallowedAt.current = performance.now();
      setChoosingColours(false);
    }
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [choosingColours]);

  const style: Record<string, string> = {};
  if (picks.lyrics) style["--stage-lyrics"] = picks.lyrics;
  if (picks.chords) style["--stage-chords"] = picks.chords;

  return (
    <div
      className={`stage-view stage-on-${scheme}${writingNotes ? " stage-writing-notes" : ""}${idle && !keepControls ? " stage-idle" : ""}`}
      data-testid="stage"
      ref={rootRef}
      onClick={onTap}
      onPointerMove={(e) => {
        // A touch screen reports a move with every tap: only a mouse moving brings the controls back.
        if (e.pointerType !== "touch") wake();
      }}
      style={style}
    >
      {/* The toolbar and its panel share one box at the bottom, so the panel opens above the toolbar however many rows it wraps
          onto. The box lets taps through: only the controls catch them, and a tap between them reaches the slide. */}
      <div className="stage-controls">
        <div className="stage-toolbar">
          <span className="stage-count">{`${index + 1} / ${views.length}`}</span>
          <div className="pill pill-split" role="group" aria-label="Columns">
            {([1, 2] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-label={n === 1 ? "1 column" : "2 columns"}
                aria-pressed={slideColumns === n}
                disabled={!slide}
                onClick={() => chooseColumns(n)}
              >
                {`${n} col`}
              </button>
            ))}
          </div>
          <div className="pill pill-split" role="group" aria-label="Show">
            {STAGE_MODES.map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
                {MODE_NAMES[m]}
              </button>
            ))}
          </div>
          <button type="button" className="pill" aria-pressed={writingNotes} disabled={!slide && !writingNotes} onClick={toggleNotes}>
            Notes
          </button>
          <button
            type="button"
            className="pill"
            aria-expanded={choosingColours}
            data-panel-toggle
            onClick={() => {
              if (writingNotes) toggleNotes();
              setChoosingColours(!choosingColours);
            }}
          >
            Colours
          </button>
          <div className="pill pill-split" role="group" aria-label="Text size">
            <button type="button" aria-label="Smaller text" disabled={smaller === null} onClick={() => setTextSize(smaller)}>
              {"A\u2212"}
            </button>
            <button
              type="button"
              aria-label="Fit text to the screen"
              aria-pressed={textSize === null}
              onClick={() => setTextSize(null)}
            >
              Fit
            </button>
            <button type="button" aria-label="Bigger text" disabled={bigger === null} onClick={() => setTextSize(bigger)}>
              A+
            </button>
          </div>
          <button type="button" className="pill" aria-label="Exit stage" onClick={onExit}>
            Exit
          </button>
        </div>
        {writingNotes && (
          <div className="stage-panel stage-note-panel">
            {editingNote ? (
              <>
                <input
                  type="text"
                  aria-label="Note"
                  autoFocus
                  maxLength={STAGE_NOTE_MAX}
                  value={editingNote.text}
                  placeholder="A short reminder"
                  onChange={(e) => changeNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") finishNote();
                  }}
                />
                <button type="button" className="pill" onClick={deleteNote}>
                  Delete
                </button>
                <button type="button" className="pill pill-yellow" onClick={finishNote}>
                  Done
                </button>
              </>
            ) : (
              <p>Tap a line to write a note at its end, or a note to change it.</p>
            )}
          </div>
        )}
        {choosingColours && (
          <div className="stage-panel">
            <div className="stage-swatches">
              <span>Background</span>
              <div className="pill pill-split" role="group" aria-label="Background">
                {STAGE_BACKGROUNDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    aria-pressed={colours.background === b}
                    onClick={() => setColours({ ...colours, background: b })}
                  >
                    {BACKGROUND_NAMES[b]}
                  </button>
                ))}
              </div>
            </div>
            {(["lyrics", "chords"] as const).map((which) => (
              <div key={which} className="stage-swatches" role="group" aria-label={which === "lyrics" ? "Lyrics colour" : "Chords colour"}>
                <span>{which === "lyrics" ? "Lyrics" : "Chords"}</span>
                {STAGE_COLOURS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    className="stage-swatch"
                    aria-label={c.name}
                    aria-pressed={picks[which] === c.value}
                    style={{ background: c.value }}
                    onClick={() => setColours(pickStageColour(colours, scheme, which, c.value))}
                  />
                ))}
              </div>
            ))}
            <button type="button" className="pill" onClick={() => setColours(clearStageColours(colours, scheme))}>
              Automatic
            </button>
          </div>
        )}
      </div>
      {title !== null && (
        <header className="stage-header">
          <h1 className="stage-title">{title}</h1>
        </header>
      )}
      <div className="stage-body" ref={bodyRef}>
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
          {view.kind === "unavailable" && unavailable && (
            <div className="stage-break stage-unavailable">
              {unavailable.place && <p>{`Song ${unavailable.place.at} of ${unavailable.place.of}`}</p>}
              {unavailable.error === null ? (
                <p>Loading...</p>
              ) : (
                <p role="alert">{online ? unavailable.error : "Not available offline"}</p>
              )}
              {(onPrevSong || index < views.length - 1 || onNextSong) && (
                <p className="stage-unavailable-hint">
                  {[onPrevSong && "\u2190 Previous song", (index < views.length - 1 || onNextSong) && "Next \u2192"]
                    .filter(Boolean)
                    .join(" \u00b7 ")}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
