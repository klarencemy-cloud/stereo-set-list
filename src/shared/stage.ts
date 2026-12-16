import { isBlankLine, isChordRow, isTabLine, keepChords, keepLyrics, parseSheet, plainOfLine, songParts } from "./sheet";
import type { KeptLine, SheetLine, SheetPart } from "./sheet";
import { isLyricLine, pairSegments, plainOfParts } from "./chordPairs";
import type { PairSegment } from "./chordPairs";
import { cutTabBlock, isTabHeader } from "./tabLayout";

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
  /** For a piece of a line too wide for the screen: the whole line as written, which a note pinned to it remembers. */
  whole?: string;
  /** For a string row of a tab block: the strings of one piece stay together in a column. */
  tab?: true;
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

/** A lyric line with the space at its ends taken off: indents only lined words up under chords that are gone. */
function trimmedLyric(k: KeptLine): KeptLine {
  const { line } = k;
  if (line.kind !== "line" || !line.parts.every((p) => p.type === "text")) return k;
  return { ...k, line: { kind: "line", parts: [{ type: "text", text: plainOfLine(line).trim() }] } };
}

/** What goes between two chords on a chords-only line. */
const CHORD_BAR = "  |  ";

/**
 * A chord line with its spacing replaced by bars: "G | A7". The spacing only placed chords over words that are not
 * shown. Bar lines already written are dropped (the bars stand in for them); brackets stay against their chord, and
 * marks such as x2 get a bar of their own.
 */
function chordsInBars(k: KeptLine): KeptLine {
  const { line } = k;
  if (line.kind !== "line" || !line.parts.some((p) => p.type === "chord")) return k;
  const tokens: SheetPart[] = [];
  for (const p of line.parts) {
    if (p.type === "chord") tokens.push(p);
    else for (const w of p.text.split(/\s+/)) if (w && !/^\|+$/.test(w)) tokens.push({ type: "text", text: w });
  }
  const parts: SheetPart[] = [];
  tokens.forEach((t, i) => {
    const prev = tokens[i - 1];
    const hugs = (prev?.type === "text" && prev.text.endsWith("(")) || (t.type === "text" && t.text.startsWith(")"));
    if (i > 0 && !hugs) parts.push({ type: "text", text: CHORD_BAR });
    parts.push(t);
  });
  return { ...k, line: { kind: "line", parts } };
}

function keptLines(lines: SheetLine[], mode: StageMode): KeptLine[] {
  if (mode === "lyrics") return keepLyrics(lines).map(trimmedLyric);
  // The chord row above a tab block stays as written: its spacing places each chord over the tab.
  if (mode === "chords") return keepChords(lines).map((k, i, all) => (startsTab(all, i) ? k : chordsInBars(k)));
  return lines.map((line, src) => ({ line, src }));
}

/** True when `kept[i]` is the chord row that heads a tab block: it has a chord and a tab string comes next. */
function startsTab(kept: KeptLine[], i: number): boolean {
  const next = kept[i + 1];
  return isTabHeader(kept[i].line) && next !== undefined && isTabLine(next.line);
}

/**
 * A tab block (the string rows from `kept[from]`, and the chord row at `header` above them or none) as rows no wider
 * than `width`, cut the way the song page cuts it so the strings stay stacked. Each piece keeps the src of the line
 * it is cut from. Also returns where the block ends.
 */
function tabRows(kept: KeptLine[], header: number | null, from: number, part: string, width: number): { rows: StageRow[]; end: number } {
  let end = from;
  while (end < kept.length && isTabLine(kept[end].line)) end++;
  const strings = kept.slice(from, end);
  const lineOf = (k: KeptLine) => k.line as Extract<SheetLine, { kind: "line" }>;
  const top = header === null ? null : kept[header];
  const pieces = cutTabBlock(top && lineOf(top), strings.map(lineOf), width);
  if (!pieces) {
    const head: StageRow[] = top ? [{ line: top.line, part, src: top.src }] : [];
    return { rows: [...head, ...strings.map((k): StageRow => ({ line: k.line, part, src: k.src, tab: true }))], end };
  }
  const rows: StageRow[] = [];
  for (const piece of pieces) {
    if (piece.header && top) rows.push({ line: piece.header, part, src: top.src, whole: plainOfLine(lineOf(top)) });
    for (const s of piece.strings) {
      const k = strings[s.index];
      rows.push({ line: s.line, part, src: k.src, whole: plainOfLine(lineOf(k)), tab: true });
    }
  }
  return { rows, end };
}

/** A part's rows in the chosen mode: its label, then its lines. */
function rowsOf(part: Part, mode: StageMode, width: number): StageRow[] {
  const rows: StageRow[] = [];
  if (part.label !== null) rows.push(labelRow(part));
  const kept = keptLines(part.lines, mode);
  for (let i = 0; i < kept.length; i++) {
    const { line, src } = kept[i];
    const next = kept[i + 1];
    // A tab block is cut with all its strings at the same place, the chord row above going along.
    const atTab: boolean = isTabLine(line);
    if (atTab || startsTab(kept, i)) {
      const header = atTab ? null : i;
      const tab = tabRows(kept, header, header === null ? i : i + 1, part.key, width);
      rows.push(...tab.rows);
      i = tab.end - 1;
    // A chord line breaks together with the lyric under it, at the same word, so every chord stays over its word.
    } else if (line.kind === "line" && isChordRow(line) && isLyricLine(next?.line)) {
      rows.push(...wrapPair(line.parts, plainOfParts(next.line.parts), part.key, src, next.src, width));
      i++;
    } else if (line.kind === "line") {
      rows.push(...wrapLine(line.parts, part.key, src, width));
    } else {
      rows.push({ line, part: part.key, src });
    }
  }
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

/** How wide a segment shows: its chords or its words, whichever is longer, without the space after them. */
function segmentWidth(seg: PairSegment): number {
  return Math.max(plainOfParts(seg.chord).trimEnd().length, seg.lyric.trimEnd().length);
}

/**
 * Segments packed into rows at most `width` characters wide, as many to a row as fit. A segment wider than the row on
 * its own gets a row of its own (and the screen wraps it).
 */
function packSegments(segments: PairSegment[], width: number): PairSegment[][] {
  const rows: PairSegment[][] = [];
  let row: PairSegment[] = [];
  let used = 0;
  for (const seg of segments) {
    if (row.length > 0 && used + segmentWidth(seg) > width) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(seg);
    used += Math.max(plainOfParts(seg.chord).length, seg.lyric.length);
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

/** Merges neighbouring text parts, and drops the space at the end of a piece. */
function tidyParts(parts: SheetPart[]): SheetPart[] {
  const out: SheetPart[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (p.type === "text" && last?.type === "text") out[out.length - 1] = { type: "text", text: last.text + p.text };
    else out.push(p);
  }
  const last = out[out.length - 1];
  if (last?.type === "text") {
    const text = last.text.trimEnd();
    if (text) out[out.length - 1] = { type: "text", text };
    else out.pop();
  }
  return out;
}

/** A chord line and the lyric under it, as rows no wider than `width`: a piece of chords, then the words under them. */
function wrapPair(chord: SheetPart[], lyric: string, part: string, chordSrc: number, lyricSrc: number, width: number): StageRow[] {
  const top: StageRow = { line: { kind: "line", parts: chord }, part, src: chordSrc };
  const under: StageRow = { line: { kind: "line", parts: [{ type: "text", text: lyric }] }, part, src: lyricSrc };
  if (Math.max(plainOfParts(chord).trimEnd().length, lyric.trimEnd().length) <= width) return [top, under];
  const chordWhole = plainOfParts(chord);
  return packSegments(pairSegments(chord, lyric), width).flatMap((row) => [
    { line: { kind: "line", parts: tidyParts(row.flatMap((s) => s.chord)) }, part, src: chordSrc, whole: chordWhole },
    { line: { kind: "line", parts: tidyParts([{ type: "text", text: row.map((s) => s.lyric).join("") }]) }, part, src: lyricSrc, whole: lyric },
  ]);
}

/** A line as rows no wider than `width`, broken between words (or chords). */
function wrapLine(parts: SheetPart[], part: string, src: number, width: number): StageRow[] {
  const whole = plainOfParts(parts);
  if (whole.trimEnd().length <= width) return [{ line: { kind: "line", parts }, part, src }];
  return packSegments(pairSegments(parts, null), width).map((row) => ({
    line: { kind: "line", parts: tidyParts(row.flatMap((s) => s.chord)) },
    part,
    src,
    whole,
  }));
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

/** True when `b` is the tab string under `a` in the same piece of a tab block (its src comes after `a`'s). */
function sameTabPiece(a: StageRow, b: StageRow): boolean {
  return a.tab === true && b.tab === true && a.part === b.part && b.src > a.src;
}

/**
 * How many of `rows` to put in a column with room for `space` (fewer than all of them fit). A blank line in the
 * second half of the room is the best place to stop; failing that, never straight after a chord line (it belongs
 * with the lyric under it) or a label, nor between the strings of one piece of tab.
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
    if (before.kind === "line" && !isChordRow(before) && !sameTabPiece(rows[k - 1], rows[k])) return k;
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
    let rows: StageRow[] = rest ?? rowsOf(part, opts.mode, width);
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
      const next = rowsOf(parts[p], opts.mode, width);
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
  return { part: row.part, src: row.src, line: row.whole ?? plainOfLine(row.line) };
}

/**
 * The row a note shows beside. Its own line if it is still there, even moved up or down by a bandmate's edit;
 * otherwise the nearest line of its part shown (its line was edited, or this mode hides it), the one below on a tie. When the part itself is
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
  // On a tie the line below wins: a chord line belongs to the lyric under it. Candidates come in sheet order.
  const nearest = (list: typeof candidates) =>
    list.reduce((best, c) => (Math.abs(c.src - anchor.src) <= Math.abs(best.src - anchor.src) ? c : best));
  const sameText = candidates.filter((c) => c.text === anchor.line);
  return (sameText.length > 0 ? nearest(sameText) : nearest(candidates)).place;
}

/**
 * The slide to stay on when the slides are cut again (a new text size, columns or mode), given the line that was
 * first on the slide showing: the slide holding that same line; else, when this cut hides it, the slide with its
 * part's nearest line shown; else the part's first slide. -1 when its part is gone, or there are no slides.
 */
export function slideShowing(at: { part: string; src: number }, slides: Slide[]): number {
  const holds = (slide: Slide, match: (r: StageRow) => boolean) => slide.columns.some((col) => col.some(match));
  const same = slides.findIndex((s) => holds(s, (r) => r.part === at.part && r.src === at.src));
  if (same >= 0) return same;
  // No text, so the nearest line of the part wins, by its place alone.
  const near = placeNote({ part: at.part, src: at.src, line: "" }, slides);
  if (near && !near.moved) return near.slide;
  return slides.findIndex((s) => holds(s, (r) => r.part === at.part));
}
