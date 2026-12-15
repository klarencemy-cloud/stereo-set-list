import { isBlankLine, isChordRow, keepChords, keepLyrics, parseSheet, plainOfLine, songParts } from "./sheet";
import type { KeptLine, SheetLine } from "./sheet";

/** What a stage slide shows of the sheet: the lyrics only, both, or the chords only. */
export const STAGE_MODES = ["lyrics", "both", "chords"] as const;
export type StageMode = (typeof STAGE_MODES)[number];

/**
 * One line on a slide. `part` names the part it comes from; `src` is the line's place in that part as the sheet
 * writes it (-1 for the part's label), so a stage note can find its line again whatever the mode.
 */
export interface StageRow {
  line: SheetLine;
  part: string;
  src: number;
}

/** One screen of a song in stage: one column, or two read left then right. */
export interface Slide {
  /** The part the slide starts with. */
  part: string;
  /** True when the slide carries on a part the slide before started. */
  cont: boolean;
  columns: StageRow[][];
}

interface Part {
  /** The label, told apart from an earlier part with the same label ("Chorus", then "Chorus 2"). */
  key: string;
  label: string | null;
  lines: SheetLine[];
}

/** The sheet's parts, each with its key. Blank lines before the first label are no part at all. */
function partsOf(lines: SheetLine[]): Part[] {
  const seen = new Map<string, number>();
  return songParts(lines)
    .filter((p) => p.label !== null || p.lines.some((l) => !isBlankLine(l)))
    .map((p) => {
      if (p.label === null) return { ...p, key: "" };
      const n = (seen.get(p.label) ?? 0) + 1;
      seen.set(p.label, n);
      return { ...p, key: n === 1 ? p.label : `${p.label} ${n}` };
    });
}

function keptLines(lines: SheetLine[], mode: StageMode): KeptLine[] {
  if (mode === "lyrics") return keepLyrics(lines);
  if (mode === "chords") return keepChords(lines);
  return lines.map((line, src) => ({ line, src }));
}

/** A part's rows in the chosen mode: its label, then its lines. */
function rowsOf(part: Part, mode: StageMode): StageRow[] {
  const rows: StageRow[] = [];
  if (part.label !== null) rows.push(labelRow(part));
  for (const { line, src } of keptLines(part.lines, mode)) rows.push({ line, part: part.key, src });
  return trimRows(rows);
}

function labelRow(part: Part): StageRow {
  return { line: { kind: "section", label: part.label ?? "" }, part: part.key, src: -1 };
}

/** Blank lines dropped from both ends: a slide or column never starts or ends on empty space. */
function trimRows(rows: StageRow[]): StageRow[] {
  let a = 0;
  let b = rows.length;
  while (a < b && isBlankLine(rows[a].line)) a++;
  while (b > a && isBlankLine(rows[b - 1].line)) b--;
  return rows.slice(a, b);
}

/** How many characters a row takes across: its words and chords, or its label in brackets. */
export function rowLength(row: StageRow): number {
  return row.line.kind === "section" ? row.line.label.length + 2 : plainOfLine(row.line).length;
}

/** The screen lines `rows` take in a column `width` characters wide: a longer line wraps onto more than one. */
function heightOf(rows: StageRow[], width: number): number {
  return rows.reduce((n, r) => n + Math.max(1, Math.ceil(rowLength(r) / width)), 0);
}

/** How many of the first `rows` fit in `room` screen lines; always at least one, so the song moves on. */
function fitCount(rows: StageRow[], room: number, width: number): number {
  let used = 0;
  for (let i = 0; i < rows.length; i++) {
    used += heightOf([rows[i]], width);
    if (used > room) return Math.max(1, i);
  }
  return rows.length;
}

/**
 * How many of `rows` to put in a column with room for `space` (fewer than all of them fit). A blank line in the
 * second half of the room is the best place to stop; failing that, never straight after a chord line (it belongs
 * with the lyric under it) or a label.
 */
function breakAt(rows: StageRow[], space: number): number {
  // A label always takes a line with it, or a slide of nothing but the label would repeat for ever.
  const least = rows[0].line.kind === "section" && rows.length > 1 ? 2 : 1;
  const max = Math.max(least, space);
  if (max >= rows.length) return rows.length;
  for (let k = max; k >= Math.max(least, Math.ceil(max / 2)); k--) {
    if (isBlankLine(rows[k].line) || isBlankLine(rows[k - 1].line)) return k;
  }
  for (let k = max; k >= least; k--) {
    const before = rows[k - 1].line;
    if (before.kind === "line" && !isChordRow(before)) return k;
  }
  return max;
}

/**
 * A song cut into stage slides. Every part starts a new slide; a part longer than the screen carries on onto the
 * next slide, its label shown again. With two columns a slide fills the left column, then the right; room left
 * over takes in the parts after it while they fit whole without making the text smaller, starting with the right
 * column. `capacity` is how many lines one column holds at the smallest readable
 * size.
 */
export function stageSlides(
  content: string,
  opts: {
    mode: StageMode;
    capacity: number;
    columnsOf: (part: string) => 1 | 2;
    /** How many characters fit across one column, for one or two columns; a longer line wraps. */
    widthOf?: (columns: 1 | 2) => number;
  },
): Slide[] {
  // Room for at least a label and one line, so every slide moves the song on.
  const capacity = Math.max(2, opts.capacity);
  const parts = partsOf(parseSheet(content));
  const slides: Slide[] = [];
  let p = 0;
  let rest: StageRow[] | null = null;
  while (p < parts.length) {
    const part = parts[p];
    const columnCount = opts.columnsOf(part.key);
    const width = Math.max(1, opts.widthOf?.(columnCount) ?? Infinity);
    const height = (rs: StageRow[]) => heightOf(rs, width);
    const cont = rest !== null;
    let rows: StageRow[] = rest ?? rowsOf(part, opts.mode);
    const columns: StageRow[][] = [[]];
    for (;;) {
      const col = columns[columns.length - 1];
      const room = capacity - height(col);
      if (height(rows) <= room) {
        col.push(...rows);
        rows = [];
        break;
      }
      const k = breakAt(rows, fitCount(rows, room, width));
      col.push(...trimRows(rows.slice(0, k)));
      rows = trimRows(rows.slice(k));
      if (rows.length === 0 || columns.length >= columnCount) break;
      columns.push([]);
    }
    if (rows.length > 0) {
      rest = part.label !== null ? [labelRow(part), ...rows] : rows;
      slides.push({ part: part.key, cont, columns });
      continue;
    }
    rest = null;
    p++;
    // Room left over takes in whole parts: the next one starts the right column (so two columns always show side by
    // side), and more go under it, after a blank line, while the column stays no taller than the tallest one already
    // there. The tallest column sets the text size, so a part taken in never makes the slide's text smaller.
    while (columnCount === 2 && p < parts.length) {
      const next = rowsOf(parts[p], opts.mode);
      const col = columns[columns.length - 1];
      if (columns.length < columnCount && height(next) <= capacity) {
        columns.push(next);
      } else if (
        columns.length === columnCount &&
        height(col) + 1 + height(next) <= Math.min(capacity, Math.max(...columns.map(height)))
      ) {
        col.push({ line: { kind: "line", parts: [] }, part: parts[p].key, src: -1 }, ...next);
      } else {
        break;
      }
      p++;
    }
    slides.push({ part: part.key, cont, columns });
  }
  return slides;
}

/** Where a stage note is pinned: a line of one part, by its place in the part and its text. */
export interface NoteAnchor {
  part: string;
  src: number;
  line: string;
}

/** Where a note shows: on a row of a slide. `moved` when its part is gone from the sheet. */
export interface NotePlace {
  slide: number;
  column: number;
  row: number;
  moved: boolean;
}

/** A note can sit beside a line of the sheet, not a label or a blank. */
function canPin(row: StageRow): boolean {
  return row.src >= 0 && row.line.kind === "line" && !isBlankLine(row.line);
}

/** The anchor for a note dropped beside `row`, or null for a row a note can't be pinned to. */
export function anchorOf(row: StageRow): NoteAnchor | null {
  if (!canPin(row) || row.line.kind !== "line") return null;
  return { part: row.part, src: row.src, line: plainOfLine(row.line) };
}

/**
 * The row a note shows beside. Its own line if it is still there, even moved up or down by a bandmate's edit;
 * otherwise the nearest line of its part shown (its line was edited, or this mode hides it). When the part itself is
 * gone the note goes to the first line of the first slide, marked moved. Null only for a song with no slides.
 */
export function placeNote(anchor: NoteAnchor, slides: Slide[]): NotePlace | null {
  if (slides.length === 0) return null;
  const candidates: { place: NotePlace; src: number; text: string }[] = [];
  slides.forEach((slide, s) =>
    slide.columns.forEach((col, c) =>
      col.forEach((row, r) => {
        const a = row.part === anchor.part ? anchorOf(row) : null;
        if (a) candidates.push({ place: { slide: s, column: c, row: r, moved: false }, src: a.src, text: a.line });
      }),
    ),
  );
  if (candidates.length === 0) {
    const first = slides[0].columns[0];
    const r = Math.max(0, first.findIndex(canPin));
    return { slide: 0, column: 0, row: r, moved: true };
  }
  const nearest = (list: typeof candidates) =>
    list.reduce((best, c) => (Math.abs(c.src - anchor.src) < Math.abs(best.src - anchor.src) ? c : best));
  const sameText = candidates.filter((c) => c.text === anchor.line);
  return (sameText.length > 0 ? nearest(sameText) : nearest(candidates)).place;
}
