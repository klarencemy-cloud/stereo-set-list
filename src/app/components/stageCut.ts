import { stageSlides } from "../../shared/stage";
import { heightOf, rowLength } from "../../shared/stageWrap";
import type { Slide, StageMode, StageNote, StageRow } from "../../shared/stage";

/*
 * How stage cuts a song into what each screen shows, for a slide area of a given size. Stage on the screen and the
 * stage PDF both cut through here, so a PDF page is exactly the slide stage showed.
 */

/** The sizes a slide fitted to the screen stays between, in px, and the line height as a multiple of the text size. */
export const MIN_PX = 18;
export const MAX_PX = 56;
export const LINE_EM = 1.3;
/** A monospace character is about this wide for its height, until the real width is measured. */
export const CHAR_EM_GUESS = 0.6;

/** The size of the slide area, and how wide one monospace character is for its height. */
export interface StageBox {
  width: number;
  height: number;
  charEm: number;
}

export const NO_BOX: StageBox = { width: 0, height: 0, charEm: CHAR_EM_GUESS };

/** Measures the slide area `el` (stage's .stage-body): its size inside the padding and its monospace character width. */
export function measureBox(el: HTMLElement): StageBox {
  const probe = document.createElement("span");
  probe.textContent = "0".repeat(50);
  probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font-size:100px";
  el.appendChild(probe);
  const w = probe.getBoundingClientRect().width;
  el.removeChild(probe);
  const cs = getComputedStyle(el);
  const px = (v: string) => parseFloat(v) || 0;
  return {
    width: Math.max(0, el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight)),
    height: Math.max(0, el.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom)),
    charEm: w > 0 ? w / 5000 : CHAR_EM_GUESS,
  };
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
function fitSize(columns: StageRow[][], across: number, box: StageBox): number {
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

/** The notes that show: an empty one only while it is open (`openId`), as it is being written. */
export function shownStageNotes(notes: StageNote[], openId: string | null): StageNote[] {
  return notes.filter((n) => n.text.trim() !== "" || n.id === openId);
}

/** One screen of stage: a slide of the song, a break, a song with no sheet, or a song that isn't there to show. */
export type StageView = { kind: "song"; slide: Slide } | { kind: "break"; label: string } | { kind: "empty" } | { kind: "unavailable" };

/** Everything that decides how one song is cut into screens. */
export interface StageCut {
  /** The sheet in the band key and this device's spelling. */
  content: string;
  /** The song isn't there to show (loading, or failed to load). */
  missing: boolean;
  /** The breaks after the song, each a screen of its own. */
  breaks: string[];
  mode: StageMode;
  /** The parts set to two columns. */
  columns: Record<string, 2>;
  /** The stage notes to show. */
  notes: StageNote[];
  /** The text size chosen with A− and A+; null fits each slide to the screen. */
  textSize: number | null;
  box: StageBox;
}

/** The screens a song shows in stage, in order: its slides (or why there are none), then the breaks after it. */
export function cutStage({ content, missing, breaks, mode, columns, notes, textSize, box }: StageCut): StageView[] {
  if (missing) return [{ kind: "unavailable" }, ...breaks.map((label): StageView => ({ kind: "break", label }))];
  /** The size the song is cut into slides at: the chosen one, or the smallest a fitted slide can be. */
  const cutPx = textSize ?? MIN_PX;
  const slides = stageSlides(content, {
    mode,
    capacity: box.height > 0 ? Math.floor(box.height / (cutPx * LINE_EM)) : Infinity,
    notes,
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
  const out: StageView[] = slides.map((slide) => ({ kind: "song", slide }));
  if (out.length === 0) out.push({ kind: "empty" });
  for (const label of breaks) out.push({ kind: "break", label });
  return out;
}

/** The text size a screen shows at: the chosen one, or a slide fitted to the area. */
export function viewFontSize(view: StageView, textSize: number | null, box: StageBox): number {
  if (textSize !== null) return textSize;
  return view.kind === "song" ? fitSize(view.slide.columns, view.slide.columns.length, box) : MAX_PX;
}
