import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { STAGE_MODES, anchorOf, placeNote, rowLength, stageSlides } from "../../shared/stage";
import type { NotePlace, Slide, StageMode, StageRow } from "../../shared/stage";
import { useSwipe } from "./useSwipe";
import {
  NOTE_SIZES,
  STAGE_COLOURS,
  STAGE_SIZES,
  applyModeToGig,
  useSlideMode,
  useStageColours,
  useStageColumns,
  useStageNotes,
  useStageSize,
} from "./stageSettings";
import type { NoteSize, StageNote } from "./stageSettings";

/** Text size limits for a slide, in px at size 1, and the line height as a multiple of the text size. */
const MIN_PX = 18;
const MAX_PX = 56;
const LINE_EM = 1.3;
/** A monospace character is about this wide for its height, until the real width is measured. */
const CHAR_EM_GUESS = 0.6;
/** The controls and the pointer hide after this long without a mouse move or a tap. */
export const STAGE_IDLE_MS = 3000;

/** A press that moves less than this is a tap (open the note), not a drag. */
const DRAG_MIN_PX = 5;

const NOTE_SIZE_NAMES: Record<NoteSize, string> = { s: "Small", m: "Medium", l: "Large" };
const MODE_NAMES: Record<StageMode, string> = { lyrics: "Lyrics", both: "Both", chords: "Chords" };

type View = { kind: "song"; slide: Slide } | { kind: "break"; label: string } | { kind: "empty" };

export interface StageViewProps {
  songId: string;
  title: string;
  /** The gig stage was opened from, and its songs in order; null from the Songs list. */
  gigId: string | null;
  gigSongIds: string[];
  /** The sheet in the band key and this device's spelling. */
  content: string;
  /** The gig's note on this song, shown on its first slide. */
  setlistNote: string | null;
  /** The breaks between this song and the next in the gig, each a slide of its own. */
  breaks: string[];
  /** Open on the last slide (coming back from the next song). */
  startAtEnd: boolean;
  onNextSong: (() => void) | null;
  onPrevSong: (() => void) | null;
  onExit: () => void;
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

/** The biggest text size at which the slide fits the area, kept between the readable limits. */
function fitSize(slide: Slide, box: { width: number; height: number; charEm: number }, scale: number): number {
  const min = MIN_PX * scale;
  const max = MAX_PX * scale;
  if (box.height <= 0 || box.width <= 0) return max;
  const rows = Math.max(1, ...slide.columns.map((c) => c.length));
  const chars = Math.max(1, ...slide.columns.flat().map(rowLength));
  const colWidth = columnWidth(box.width, slide.columns.length);
  const fit = Math.min(box.height / (rows * LINE_EM), colWidth / (chars * box.charEm));
  return Math.min(max, Math.max(min, fit));
}

function RowLine({ row, cont, at, children }: { row: StageRow; cont: boolean; at: string; children?: ReactNode }) {
  const { line } = row;
  if (line.kind === "section") {
    return (
      <div className="stage-row stage-label" data-row={at}>
        {`[${line.label}]${cont ? " (cont.)" : ""}`}
        {children}
      </div>
    );
  }
  return (
    <div className="stage-row" data-row={at}>
      {line.parts.map((p, j) =>
        p.type === "chord" ? (
          <span key={j} className="stage-chord">{p.chord}</span>
        ) : (
          <span key={j}>{p.text}</span>
        ),
      )}
      {children}
    </div>
  );
}

/** A note being dragged: where the press began, and how far into the note it was. */
interface Drag {
  id: string;
  startX: number;
  startY: number;
  grabX: number;
  dx: number;
  dy: number;
  moved: boolean;
}

/** Stage: the song full screen as slides, to read from while playing live. */
export default function StageView(props: StageViewProps) {
  const { songId, title, gigId, gigSongIds, content, setlistNote, breaks, onNextSong, onPrevSong, onExit } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const box = useBox(bodyRef);
  const [scale, setScale] = useStageSize();
  const [colours, setColours] = useStageColours();
  const [columns, setColumns] = useStageColumns(songId);
  const [mode, setMode] = useSlideMode(songId, gigId);
  const [choosingColours, setChoosingColours] = useState(false);
  const capacity = box.height > 0 ? Math.floor(box.height / (MIN_PX * scale * LINE_EM)) : Infinity;

  const views = useMemo((): View[] => {
    const minPx = MIN_PX * scale;
    const slides = stageSlides(content, {
      mode,
      capacity,
      columnsOf: (part) => columns[part] ?? 1,
      // Characters across a column at the smallest size: longer lines wrap and take more of the screen.
      widthOf: (n) => (box.width > 0 ? Math.floor(columnWidth(box.width, n) / (minPx * box.charEm)) : Infinity),
    });
    const out: View[] = slides.map((slide) => ({ kind: "song", slide }));
    if (out.length === 0) out.push({ kind: "empty" });
    for (const label of breaks) out.push({ kind: "break", label });
    return out;
  }, [content, mode, capacity, columns, breaks, box.width, box.charEm, scale]);

  const [notes, setNotes] = useStageNotes(songId);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const places = useMemo(() => {
    const slides = views.flatMap((v) => (v.kind === "song" ? [v.slide] : []));
    const out = new Map<string, NotePlace>();
    for (const n of notes) {
      const place = placeNote(n.anchor, slides);
      if (place) out.set(n.id, place);
    }
    return out;
  }, [notes, views]);

  const [pos, setPos] = useState<number | "end">(props.startAtEnd ? "end" : 0);
  const index = pos === "end" ? views.length - 1 : Math.min(pos, views.length - 1);
  const view = views[index];

  // Read through a ref so the key and swipe handlers always see the slide showing now.
  const nav = useRef({ next: () => {}, prev: () => {} });
  nav.current = {
    next: () => {
      if (index < views.length - 1) setPos(index + 1);
      else onNextSong?.();
    },
    prev: () => {
      if (index > 0) setPos(index - 1);
      else onPrevSong?.();
    },
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        nav.current.next();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        nav.current.prev();
      } else if (e.key === "Escape") {
        onExit();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  // A finger dragging a note moves the note, not the slides.
  useSwipe(rootRef, { onLeft: () => nav.current.next(), onRight: () => nav.current.prev(), ignore: ".stage-note" });

  // The controls show on a mouse move or a tap in the middle, and hide (with the pointer) when left alone.
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepControls = choosingColours || editing !== null;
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
    if ((e.target as HTMLElement).closest("button, textarea, input, .stage-toolbar, .stage-panel, .stage-note")) return;
    const width = window.innerWidth;
    if (e.clientX < width / 3) nav.current.prev();
    else if (e.clientX > (2 * width) / 3) nav.current.next();
    else wake();
  }

  const slide = view.kind === "song" ? view.slide : null;
  const fontSize = slide ? fitSize(slide, box, scale) : MAX_PX * scale;
  const slideColumns = slide ? (columns[slide.part] ?? 1) : 1;
  function chooseColumns(n: 1 | 2) {
    if (!slide) return;
    const next = { ...columns };
    if (n === 2) next[slide.part] = 2;
    else delete next[slide.part];
    setColumns(next);
  }
  const sizeIndex = (STAGE_SIZES as readonly number[]).indexOf(scale);
  function stepSize(delta: number) {
    setScale(STAGE_SIZES[Math.min(STAGE_SIZES.length - 1, Math.max(0, sizeIndex + delta))]);
  }
  function applyToGig() {
    if (!gigId) return;
    const name = MODE_NAMES[mode];
    if (!window.confirm(`Show every song in this gig as ${name}? Songs you already set in this gig change too.`)) return;
    applyModeToGig(gigId, gigSongIds, mode);
  }

  function updateNote(id: string, change: Partial<StageNote>) {
    setNotes(notes.map((n) => (n.id === id ? { ...n, ...change } : n)));
  }
  function deleteNote(id: string) {
    setNotes(notes.filter((n) => n.id !== id));
    setEditing(null);
  }
  function finishEditing() {
    const note = notes.find((n) => n.id === editing);
    if (note && note.text.trim() === "") deleteNote(note.id);
    else setEditing(null);
  }

  /** The lines of the slide showing that a note can be pinned to, as rendered. */
  function pinnableRows(): { el: HTMLElement; row: StageRow }[] {
    if (!slide || !rootRef.current) return [];
    const out: { el: HTMLElement; row: StageRow }[] = [];
    rootRef.current.querySelectorAll<HTMLElement>("[data-row]").forEach((el) => {
      const [c, r] = (el.dataset.row ?? "").split(":").map(Number);
      const row = slide.columns[c]?.[r];
      if (row && anchorOf(row)) out.push({ el, row });
    });
    return out;
  }

  function addNote() {
    if (!slide) return;
    const rows = slide.columns.flat().filter((r) => anchorOf(r));
    const anchor = rows.length > 0 ? anchorOf(rows[Math.floor(rows.length / 2)]) : null;
    if (!anchor) return;
    const id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    setNotes([...notes, { id, text: "", anchor, x: 0.5, colour: null, size: "m" }]);
    setEditing(id);
  }

  // A press on a note: a tap opens it, a drag moves it to the line nearest where it is let go.
  const dragRef = useRef<Drag | null>(null);
  function onNotePointerDown(e: ReactPointerEvent, note: StageNote) {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const start: Drag = { id: note.id, startX: e.clientX, startY: e.clientY, grabX: e.clientX - rect.left, dx: 0, dy: 0, moved: false };
    dragRef.current = start;
    setDrag(start);
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = ev.clientX - d.startX;
      const dy = ev.clientY - d.startY;
      const next = { ...d, dx, dy, moved: d.moved || Math.hypot(dx, dy) >= DRAG_MIN_PX };
      dragRef.current = next;
      setDrag(next);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < DRAG_MIN_PX) {
        setEditing(d.id);
        return;
      }
      dropNote(d, ev.clientX, ev.clientY);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }
  function dropNote(d: Drag, x: number, y: number) {
    let best: { rect: DOMRect; row: StageRow } | null = null;
    let bestDist = Infinity;
    for (const { el, row } of pinnableRows()) {
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.top + rect.height / 2 - y);
      if (dist < bestDist) {
        bestDist = dist;
        best = { rect, row };
      }
    }
    const anchor = best && anchorOf(best.row);
    if (!best || !anchor) return;
    const across = best.rect.width > 0 ? (x - d.grabX - best.rect.left) / best.rect.width : 0;
    updateNote(d.id, { anchor, x: Math.min(0.95, Math.max(0, across)) });
  }

  function notesAt(c: number, r: number): ReactNode {
    return notes
      .filter((n) => {
        const p = places.get(n.id);
        return p && p.slide === index && p.column === c && p.row === r;
      })
      .map((n) => {
        const moving = drag?.id === n.id && drag.moved;
        return (
          <div
            key={n.id}
            className={`stage-note stage-note-${n.size}${editing === n.id ? " stage-note-editing" : ""}`}
            data-testid="stage-note"
            style={{
              left: `${Math.round(n.x * 1000) / 10}%`,
              color: n.colour ?? undefined,
              transform: moving ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
            }}
            onPointerDown={(e) => onNotePointerDown(e, n)}
          >
            {n.text || "\u2026"}
            {places.get(n.id)?.moved && <span className="stage-note-moved">moved</span>}
          </div>
        );
      });
  }

  const editingNote = notes.find((n) => n.id === editing) ?? null;

  const style: Record<string, string> = {};
  if (colours.lyrics) style["--stage-lyrics"] = colours.lyrics;
  if (colours.chords) style["--stage-chords"] = colours.chords;

  return (
    <div
      className={`stage-view${idle && !keepControls ? " stage-idle" : ""}`}
      data-testid="stage"
      ref={rootRef}
      onClick={onTap}
      onPointerMove={(e) => {
        // A touch screen reports a move with every tap: only a mouse moving brings the controls back.
        if (e.pointerType !== "touch") wake();
      }}
      style={style}
    >
      <div className="stage-toolbar">
        <span className="stage-count">{`${index + 1} / ${views.length}`}</span>
        <div className="pill pill-split" role="group" aria-label="Columns">
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={slideColumns === n}
              disabled={!slide}
              onClick={() => chooseColumns(n)}
            >
              {n === 1 ? "1 column" : "2 columns"}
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
        {/* Shown once the gig's songs are known, so it never applies to none. */}
        {gigId && gigSongIds.length > 0 && (
          <button type="button" className="pill" onClick={applyToGig}>
            Apply to all songs in this gig
          </button>
        )}
        <button
          type="button"
          className="pill"
          aria-expanded={choosingColours}
          onClick={() => setChoosingColours((v) => !v)}
        >
          Colours
        </button>
        <div className="pill pill-split" role="group" aria-label="Text size">
          <button type="button" aria-label="Smaller text" disabled={sizeIndex === 0} onClick={() => stepSize(-1)}>
            {"A\u2212"}
          </button>
          <button
            type="button"
            aria-label="Bigger text"
            disabled={sizeIndex === STAGE_SIZES.length - 1}
            onClick={() => stepSize(1)}
          >
            A+
          </button>
        </div>
        <button type="button" className="pill" disabled={!slide} onClick={addNote}>
          Add note
        </button>
        <button type="button" className="pill" onClick={onExit}>
          Exit stage
        </button>
      </div>
      {editingNote && (
        <div className="stage-panel stage-note-editor">
          <textarea
            aria-label="Note text"
            autoFocus
            rows={2}
            value={editingNote.text}
            onChange={(e) => updateNote(editingNote.id, { text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") finishEditing();
            }}
          />
          <div className="stage-swatches" role="group" aria-label="Note colour">
            <button
              type="button"
              className="pill"
              aria-pressed={editingNote.colour === null}
              onClick={() => updateNote(editingNote.id, { colour: null })}
            >
              Chord colour
            </button>
            {STAGE_COLOURS.map((c) => (
              <button
                key={c.value}
                type="button"
                className="stage-swatch"
                aria-label={c.name}
                aria-pressed={editingNote.colour === c.value}
                style={{ background: c.value }}
                onClick={() => updateNote(editingNote.id, { colour: c.value })}
              />
            ))}
          </div>
          <div className="pill pill-split" role="group" aria-label="Note size">
            {NOTE_SIZES.map((z) => (
              <button
                key={z}
                type="button"
                aria-pressed={editingNote.size === z}
                onClick={() => updateNote(editingNote.id, { size: z })}
              >
                {NOTE_SIZE_NAMES[z]}
              </button>
            ))}
          </div>
          <button type="button" className="pill" onClick={() => deleteNote(editingNote.id)}>
            Delete note
          </button>
          <button type="button" className="pill pill-yellow" onClick={finishEditing}>
            Done
          </button>
        </div>
      )}
      {choosingColours && (
        <div className="stage-panel">
          {(["lyrics", "chords"] as const).map((which) => (
            <div key={which} className="stage-swatches" role="group" aria-label={which === "lyrics" ? "Lyrics colour" : "Chords colour"}>
              <span>{which === "lyrics" ? "Lyrics" : "Chords"}</span>
              {STAGE_COLOURS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className="stage-swatch"
                  aria-label={c.name}
                  aria-pressed={colours[which] === c.value}
                  style={{ background: c.value }}
                  onClick={() => setColours({ ...colours, [which]: c.value })}
                />
              ))}
            </div>
          ))}
          <button type="button" className="pill" onClick={() => setColours({ lyrics: null, chords: null })}>
            Automatic
          </button>
        </div>
      )}
      <header className="stage-header">
        <h1 className="stage-title">{title}</h1>
        {index === 0 && setlistNote && (
          <p className="stage-setlist-note" role="note">
            {setlistNote}
          </p>
        )}
      </header>
      <div className="stage-body" ref={bodyRef}>
        <div className="stage-slide" data-testid="stage-slide" style={{ fontSize }}>
          {view.kind === "song" &&
            view.slide.columns.map((col, c) => (
              <div className="stage-column" key={c}>
                {col.map((row, r) => (
                  <RowLine key={r} row={row} at={`${c}:${r}`} cont={view.slide.cont && c === 0 && r === 0}>
                    {notesAt(c, r)}
                  </RowLine>
                ))}
              </div>
            ))}
          {view.kind === "break" && <div className="stage-break">{view.label}</div>}
          {view.kind === "empty" && <div className="stage-break">No lyrics or chords yet</div>}
        </div>
      </div>
    </div>
  );
}
