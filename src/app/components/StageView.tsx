import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { STAGE_MODES, holdsNote, isNoteRow, lineOfRow, newNote, noteOn, slideShowing } from "../../shared/stage";
import type { LineRef, StageMode } from "../../shared/stage";
import { NO_BOX, cutStage, measureBox, shownStageNotes, viewFontSize } from "./stageCut";
import type { StageBox } from "./stageCut";
import StageSlide, { StageCount, StageScreen } from "./StageSlide";
import StageDownload from "./StageDownload";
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
  stageColourVars,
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

/** The controls and the pointer hide after this long without a mouse move or a tap. */
export const STAGE_IDLE_MS = 3000;

/** Everything on stage a tap belongs to, rather than to the slide. */
const CONTROLS = "button, textarea, input, .stage-toolbar, .stage-panel";

/** A click this soon after the press that closed a panel belongs to that press, so it doesn't turn the slide. */
const TAP_MS = 1000;

const MODE_NAMES: Record<StageMode, string> = { lyrics: "Lyrics", both: "Both", chords: "Chords" };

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

/** The size of the slide area, measured again whenever it changes size. */
function useBox(ref: React.RefObject<HTMLElement>): StageBox {
  const [box, setBox] = useState(NO_BOX);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setBox(measureBox(el));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** The controls never take more than this much of the screen from the lines. */
const MOST_ROOM = 0.6;

/**
 * How much of the bottom of the screen the controls cover while `on`, in px (0 when off), measured again when they or
 * the screen change size.
 */
function useControlsRoom(root: React.RefObject<HTMLElement>, on: boolean): number {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const screen = root.current;
    const controls = screen?.querySelector<HTMLElement>(".stage-controls");
    if (!on || !screen || !controls) {
      setRoom(0);
      return;
    }
    const measure = () => {
      const { bottom, height } = screen.getBoundingClientRect();
      setRoom(Math.round(Math.min(bottom - controls.getBoundingClientRect().top, height * MOST_ROOM)));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(screen);
    ro.observe(controls);
    return () => ro.disconnect();
  }, [root, on]);
  return room;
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
  const [colours, setColours] = useStageColours();
  const phoneDark = usePhoneDark();
  /** The background showing now, and the colours picked for it. */
  const scheme = shownBackground(colours.background, phoneDark);
  const picks = colours[scheme];
  const [columns, setColumns] = useStageColumns(songId);
  const [mode, setMode] = useSongStageMode(songId, gigId);
  const [choosingColours, setChoosingColours] = useState(false);
  /** The Save panel stays open until its button (or another panel) closes it. */
  const [choosingDownload, setChoosingDownload] = useState(false);
  /** Once opened, the panel is only hidden, never removed, so a PDF being made carries on behind another panel. */
  const [downloadOpened, setDownloadOpened] = useState(false);
  const [notes, setNotes] = useStageNotes(songId);
  /** Notes on: a tap on a line writes or opens its note instead of turning the slide. */
  const [writingNotes, setWritingNotes] = useState(false);
  // The lines move clear of the controls meanwhile: every line has to be there to tap. (Otherwise the controls lie over
  // the slide and hide by themselves.)
  const roomBelow = useControlsRoom(rootRef, writingNotes);
  /** The note open in the panel. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const shownNotes = useMemo(() => shownStageNotes(notes, editingId), [notes, editingId]);

  const views = useMemo(
    () => cutStage({ content, missing, breaks, mode, columns, notes: shownNotes, textSize, box }),
    [missing, content, mode, columns, breaks, box, textSize, shownNotes],
  );

  const [pos, setPos] = useState<number | "end">(props.startAtEnd ? "end" : 0);
  const index = pos === "end" ? views.length - 1 : Math.min(pos, views.length - 1);
  const view = views[index];

  // When the slides are cut again (a new text size, columns or mode), stay on the lines that were showing, not on
  // the same slide number, which may now hold another part of the song.
  // The line stays the same one through every new cut, until the reader turns the slide: taken again from each cut, it
  // would creep back up the song (Notes cuts the song twice, on the way in and out).
  const showing = useRef<LineRef | null>(null);
  const cut = useRef(views);
  /** The new cut has the line on another slide, which shows next: not a slide the reader turned to. */
  const following = useRef(false);
  useLayoutEffect(() => {
    const newCut = cut.current !== views;
    cut.current = views;
    const was = showing.current;
    // Opened on the last slide (back from the next song): it stays on the last slide, whatever comes in.
    if (newCut && was && pos !== "end") {
      // Song slides come first in views, so a slide's place among them is its place in views.
      const i = slideShowing(was, views.flatMap((v) => (v.kind === "song" ? [v.slide] : [])));
      following.current = i >= 0 && i !== index;
      if (following.current) setPos(i);
      if (i >= 0) return;
    }
    if (following.current) {
      following.current = false;
      return;
    }
    if (view.kind !== "song") {
      showing.current = null;
      return;
    }
    const rows = view.slide.columns.flat();
    const first = rows.find((r) => r.sourceIndex >= 0) ?? rows[0];
    showing.current = first ? { part: first.part, sourceIndex: first.sourceIndex } : null;
  }, [views, index]);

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
  const keepControls = choosingColours || writingNotes || choosingDownload;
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
  // A closed panel leaves the controls up for as long again: they may have gone idle behind it.
  useEffect(() => {
    if (!keepControls) wake();
  }, [keepControls]);

  function onTap(e: ReactMouseEvent) {
    // A tap on the controls keeps them up. Hidden mid-use, they would let the next tap through to turn the slide.
    if ((e.target as HTMLElement).closest(CONTROLS)) {
      wake();
      return;
    }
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
  const fontSize = viewFontSize(view, textSize, box);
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
    setChoosingDownload(false);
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

  const style = stageColourVars(picks);

  return (
    <StageScreen
      scheme={scheme}
      className={`${writingNotes ? "stage-writing-notes" : ""}${idle && !keepControls ? " stage-idle" : ""}`.trim()}
      data-testid="stage"
      ref={rootRef}
      onClick={onTap}
      onFocus={(e) => {
        if ((e.target as HTMLElement).closest(CONTROLS)) wake();
      }}
      onPointerMove={(e) => {
        // A touch screen reports a move with every tap: only a mouse moving brings the controls back.
        if (e.pointerType !== "touch") wake();
      }}
      style={style}
      title={title}
      bodyRef={bodyRef}
      roomBelow={roomBelow}
      toolbar={
        <>
          <StageCount at={index + 1} of={views.length} />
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
              setChoosingDownload(false);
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
          <button
            type="button"
            className="pill"
            aria-expanded={choosingDownload}
            // A song that didn't load, opened on its own, has nothing to download.
            disabled={missing && !gigId}
            onClick={() => {
              if (writingNotes) toggleNotes();
              setChoosingColours(false);
              setDownloadOpened(true);
              setChoosingDownload(!choosingDownload);
            }}
          >
            Save
          </button>
          <button type="button" className="pill" aria-label="Exit stage" onClick={onExit}>
            Exit
          </button>
        </>
      }
      panels={
        <>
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
        {downloadOpened && <StageDownload hidden={!choosingDownload} gigId={gigId} songId={songId} title={title ?? ""} />}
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
        </>
      }
    >
        <StageSlide
          view={view}
          mode={mode}
          fontSize={fontSize}
          unavailable={
            unavailable && (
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
            )
          }
        />
    </StageScreen>
  );
}
