import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { holdsNote, isNoteRow, lineOfRow, newNote, noteOn, slideShowing } from "../../shared/stage";
import type { LineRef, StageNote } from "../../shared/stage";
import { NO_BOX, cutStage, measureBox, shownStageNotes, viewFontSize } from "./stageCut";
import type { StageBox } from "./stageCut";
import StageColoursPanel from "./StageColoursPanel";
import StageControls, { STAGE_CONTROLS, TOOLS_IN_BAR } from "./StageControls";
import type { StageOpen } from "./StageControls";
import StageSavePanel from "./StageSavePanel";
import StageNotePanel from "./StageNotePanel";
import StageSlide, { StageScreen } from "./StageSlide";
import { randomId } from "../device";
import { useMedia } from "./useMedia";
import { useStageIdle } from "./useStageIdle";
import { tapTurn, useStageNav } from "./useStageNav";
import { useOnline } from "./useOnline";
import {
  STAGE_TEXT_SIZES,
  shownBackground,
  stageColourVars,
  usePhoneDark,
  useSongStageMode,
  useStageColours,
  useStageColumns,
  useStageNotes,
  useStageTextSize,
} from "./stageSettings";

/** A click this soon after the press that closed a panel belongs to that press, so it doesn't turn the slide. */
const TAP_MS = 1000;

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
  /** Whether Stage tools is open: kept outside, as every song has a stage of its own and they stay open into the next. */
  toolsOpen: React.MutableRefObject<boolean>;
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
    const controls = screen?.querySelector<HTMLElement>(STAGE_CONTROLS);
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
  const { songId, title, gigId, content, breaks, onNextSong, onPrevSong, onExit, toolsOpen, unavailable = null } = props;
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
  const [open, setOpen] = useState<StageOpen | null>(toolsOpen.current ? "tools" : null);
  useEffect(() => {
    toolsOpen.current = open === "tools";
  }, [open]);
  const toolsInBar = useMedia(TOOLS_IN_BAR);
  /** Once opened, the Save panel is only hidden, never removed, so a PDF being made carries on behind another panel. */
  const [saveOpened, setSaveOpened] = useState(false);
  const [notes, setNotes] = useStageNotes(songId);
  /** Notes on: a tap on a line writes or opens its note instead of turning the slide. */
  const writingNotes = open === "notes";
  // The lines move clear of the controls meanwhile: every line has to be there to tap. (Otherwise the controls lie over
  // the slide and hide by themselves.)
  const roomBelow = useControlsRoom(rootRef, writingNotes);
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

  // The controls show on a mouse move or a tap in the middle, and hide (with the pointer) when left alone.
  const { idle, wake, letGo } = useStageIdle(rootRef, open !== null && !(open === "tools" && toolsInBar));

  // Made afresh each render, so the clicker, swipes and taps always see the slide showing now.
  const nav = {
    next: () => {
      letGo();
      if (index < views.length - 1) setPos(index + 1);
      else onNextSong?.();
    },
    prev: () => {
      letGo();
      if (index > 0) setPos(index - 1);
      else onPrevSong?.();
    },
  };
  useStageNav(rootRef, { ...nav, exit: onExit });

  function onTap(e: ReactMouseEvent) {
    // A tap on the controls keeps them up. Hidden mid-use, they would let the next tap through to turn the slide.
    if ((e.target as HTMLElement).closest(STAGE_CONTROLS)) {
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
    setOpen(null);
  }
  function deleteNote() {
    setNotes(notes.filter((n) => n.id !== editingId));
    setEditingId(null);
    setOpen(null);
  }
  /** Opens Stage tools, a panel or Notes in the place of what was open; null closes it. */
  function openOnly(next: StageOpen | null) {
    if (writingNotes) closeNote();
    if (next === "save") setSaveOpened(true);
    setOpen(next);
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

  // A press outside the Colours panel closes it, and that press does nothing else: it doesn't turn the slide. The
  // panel's own button is part of the panel, so it still toggles it.
  const swallowedAt = useRef(-Infinity);
  useEffect(() => {
    if (open !== "colours") return;
    function onDown(e: PointerEvent) {
      const t = e.target as Element | null;
      if (t?.closest?.(".stage-panel, [data-panel-toggle]")) return;
      // Only a press on the slide itself is swallowed; a button still does what it does.
      if (!t?.closest?.("button")) swallowedAt.current = performance.now();
      setOpen(null);
    }
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  const style = stageColourVars(picks);

  return (
    <StageScreen
      scheme={scheme}
      className={`${writingNotes ? "stage-writing-notes" : ""}${idle ? " stage-idle" : ""}`.trim()}
      data-testid="stage"
      ref={rootRef}
      onClick={onTap}
      onFocus={(e) => {
        if ((e.target as HTMLElement).closest(STAGE_CONTROLS)) wake();
      }}
      onPointerMove={(e) => {
        // A touch screen reports a move with every tap: only a mouse moving brings the controls back.
        if (e.pointerType !== "touch") wake();
      }}
      style={style}
      title={title}
      bodyRef={bodyRef}
      roomBelow={roomBelow}
      controls={
        <StageControls
          at={index + 1}
          of={views.length}
          open={open}
          onOpen={openOnly}
          canWriteNotes={slide !== null || writingNotes}
          onExit={onExit}
          toolsInBar={toolsInBar}
          tools={{
            mode,
            onMode: setMode,
            columns: (slide && columns[slide.part]) ?? 1,
            canChooseColumns: slide !== null,
            onColumns: chooseColumns,
            textSize,
            smaller,
            bigger,
            onTextSize: setTextSize,
            // A song that didn't load, opened on its own, has nothing to save.
            canSave: !missing || gigId !== null,
          }}
        >
          {open === "colours" && <StageColoursPanel colours={colours} scheme={scheme} onChange={setColours} />}
          {saveOpened && <StageSavePanel hidden={open !== "save"} gigId={gigId} songId={songId} title={title ?? ""} />}
          {writingNotes && <StageNotePanel note={editingNote} onChange={changeNote} onDelete={deleteNote} onDone={finishNote} />}
        </StageControls>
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
