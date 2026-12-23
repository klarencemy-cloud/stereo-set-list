import {
  hasChord,
  isBlankLine,
  isChordRow,
  isTabLine,
  keepChords,
  keepLyrics,
  parseSheet,
  plainOfLine,
  plainOfParts,
  songParts,
} from "./sheet.js";
import type { KeptLine, SheetLine, SheetPart } from "./sheet.js";
import { isLyricLine } from "./chordPairs.js";
import { cutTabBlock } from "./tabLayout.js";
import { NOTE_GAP, heightOf, rowLength, shownLength, wrapLine, wrapPair } from "./stageWrap.js";

/** What a stage slide shows of the sheet: the lyrics only, both, or the chords only. */
export const STAGE_MODES = ["lyrics", "both", "chords"] as const;
export type StageMode = (typeof STAGE_MODES)[number];

/**
 * One line on a slide. `part` names the part it comes from; `sourceIndex` is the line's place in that part as the
 * sheet writes it (-1 for the part's label), so the same line can be found again whatever the mode or size.
 */
/** A line of a song: its part, and its place in the part as the sheet writes it (-1 for the part's label). */
export interface LineRef {
  part: string;
  sourceIndex: number;
}

export interface StageRow extends LineRef {
  line: SheetLine;
  /** For a string row of a tab block: the strings of one piece stay together in a column. */
  tab?: true;
  /** The stage notes shown at the end of the row, in order. */
  notes?: NotePiece[];
}

/**
 * A personal reminder written at the end of one line of a song (or after a part's label), kept on this device only.
 * It remembers its line by the part, the line's place in the part as the sheet writes it (-1 for the label) and the
 * line's words, so it can find its line again after a bandmate edits the sheet.
 */
export interface StageNote extends LineRef {
  id: string;
  /** The words of the line, as `plainOfLine` gives them, trimmed. */
  line: string;
  text: string;
}

/** A note, or the piece of one carried onto a row of its own, as one row shows it. */
export interface NotePiece {
  id: string;
  text: string;
}

/** One screen of a song in stage: one column, or two read left then right. */
export interface Slide {
  /** The part the slide starts with. */
  part: string;
  /** True when the slide carries on a part the slide before started. */
  continued: boolean;
  columns: StageRow[][];
}

interface StagePart {
  /** The label, told apart from an earlier part with the same label ("Chorus", then "Chorus 2"). */
  key: string;
  label: string | null;
  lines: SheetLine[];
}

/**
 * The sheet's parts, each with its key. Blank lines before the first label are no part at all. A repeated label counts
 * up ("Chorus 2"), past any number the sheet itself writes on another part, so no two parts share notes or columns.
 */
function partsOf(lines: SheetLine[]): StagePart[] {
  const parts = songParts(lines).filter((p) => p.label !== null || p.lines.some((l) => !isBlankLine(l)));
  const written = new Set(parts.map((p) => p.label));
  const used = new Set<string>();
  return parts.map((p) => {
    if (p.label === null) return { ...p, key: "" };
    let key = p.label;
    for (let n = 2; used.has(key) || (key !== p.label && written.has(key)); n++) key = `${p.label} ${n}`;
    used.add(key);
    return { ...p, key };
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
  if (line.kind !== "line" || !hasChord(line)) return k;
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
  return hasChord(kept[i].line) && next !== undefined && isTabLine(next.line);
}

/**
 * A tab block (the string rows from `kept[from]`, and the chord row at `header` above them or none) as rows no wider
 * than `width`, cut the way the song page cuts it so the strings stay stacked. Each piece keeps the place of the line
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
    const head: StageRow[] = top ? [{ line: top.line, part, sourceIndex: top.src }] : [];
    return { rows: [...head, ...strings.map((k): StageRow => ({ line: k.line, part, sourceIndex: k.src, tab: true }))], end };
  }
  const rows: StageRow[] = [];
  for (const piece of pieces) {
    if (piece.header && top) rows.push({ line: piece.header, part, sourceIndex: top.src });
    for (const s of piece.strings) rows.push({ line: s.line, part, sourceIndex: strings[s.index].src, tab: true });
  }
  return { rows, end };
}

/** True when `line` is a chord line that goes with the lyric `next` under it: they wrap, and share notes, together. */
function pairsWith(line: SheetLine, next: SheetLine | undefined): next is Extract<SheetLine, { kind: "line" }> {
  return line.kind === "line" && isChordRow(line) && isLyricLine(next);
}

/** A part's rows in the chosen mode: its label, then its lines, with the part's notes put in. */
function rowsOf(part: StagePart, mode: StageMode, width: number, notes: StageNote[]): StageRow[] {
  return withNotes(part, sheetRows(part, mode, width), notes.filter((n) => n.part === part.key), width);
}

/** The words a note keeps of its line, to find the line again: what `StageNote.line` holds. */
function noteWords(line: SheetLine): string {
  return line.kind === "line" ? plainOfLine(line).trim() : "";
}

/**
 * The line of `part` a note was written on, after any edits to the sheet: the line with its words (the nearest to its
 * place, when several have them); else the line in its place; else the label (-1), as also for a note on the label.
 */
function writtenOn(part: StagePart, note: StageNote): number {
  if (note.sourceIndex < 0) return -1;
  let best = -1;
  part.lines.forEach((l, i) => {
    if (!isBlankLine(l) && noteWords(l) === note.line && (best < 0 || Math.abs(i - note.sourceIndex) < Math.abs(best - note.sourceIndex))) best = i;
  });
  if (best >= 0) return best;
  const there = part.lines[note.sourceIndex];
  return there && !isBlankLine(there) ? note.sourceIndex : -1;
}

/**
 * The line of `part` a note on line `at` shows on, given the lines `shown`: its own; when the mode hides it, the
 * line paired with it (a chord line and the lyric under it); failing that the label (-1), so it never leaves its part.
 */
function shownOn(part: StagePart, at: number, shown: Set<number>): number {
  if (shown.has(at)) return at;
  const { lines } = part;
  const partner = pairsWith(lines[at], lines[at + 1]) ? at + 1 : at > 0 && pairsWith(lines[at - 1], lines[at]) ? at - 1 : null;
  return partner !== null && shown.has(partner) ? partner : -1;
}

/**
 * A new, empty note on the line of `content` at `at` (sourceIndex -1 for the part's label), remembering the line's
 * words as the sheet writes them, whatever the slide shows of it.
 */
export function newNote(content: string, at: LineRef, id: string): StageNote {
  const line = partsOf(parseSheet(content)).find((p) => p.key === at.part)?.lines[at.sourceIndex];
  return { id, part: at.part, sourceIndex: at.sourceIndex, line: line ? noteWords(line) : "", text: "" };
}

/**
 * True when a tap on `row` may write a note there: a part's label, or a line with words. A blank line, the gap before a
 * part taken in beside a two-column part, or a row of a carried-on note holds none.
 */
export function holdsNote(row: StageRow): boolean {
  if (row.line.kind === "section") return true;
  return row.sourceIndex >= 0 && rowLength(row) > 0 && !isNoteRow(row);
}

/** The line a note written on `row` belongs to: the row's own line, or the part's label. */
export function lineOfRow(row: StageRow): LineRef {
  return { part: row.part, sourceIndex: row.line.kind === "section" ? -1 : row.sourceIndex };
}

/**
 * The note written on the line `at` of `content`, after any edits to the sheet; null when it has none. One line holds
 * one note. A note showing on the line only because Lyrics or Chords hides its own line belongs to that other line:
 * a tap on the note itself opens it.
 */
export function noteOn(content: string, notes: StageNote[], at: LineRef): StageNote | null {
  const part = partsOf(parseSheet(content)).find((p) => p.key === at.part);
  if (!part) return null;
  const mine = (n: StageNote) => (at.sourceIndex < 0 ? n.sourceIndex < 0 : writtenOn(part, n) === at.sourceIndex);
  return notes.find((n) => n.part === at.part && mine(n)) ?? null;
}

/** A row of nothing but (the rest of) a note, under the line `host` it belongs to. */
function noteRow(host: StageRow, note: NotePiece): StageRow {
  return { line: { kind: "line", parts: [] }, part: host.part, sourceIndex: host.sourceIndex, notes: [note] };
}

/** True when `row` holds nothing but a note carried on from the line above. */
export function isNoteRow(row: StageRow): boolean {
  return (row.notes?.length ?? 0) > 0 && row.line.kind === "line" && row.line.parts.length === 0;
}

/** How many of `words`, from the first, fit on one row `width` characters wide, a space between each two. */
function wordsThatFit(words: string[], width: number): number {
  let k = 0;
  let used = -1;
  while (k < words.length && used + 1 + words[k].length <= width) used += 1 + words[k++].length;
  return k;
}

/** The words of `text` packed into rows at most `width` characters wide; a word too long gets a row of its own. */
function packWords(text: string, width: number): string[] {
  const rows: string[] = [];
  let words = text.split(/\s+/).filter(Boolean);
  while (words.length > 0) {
    const k = Math.max(1, wordsThatFit(words, width));
    rows.push(words.slice(0, k).join(" "));
    words = words.slice(k);
  }
  return rows;
}

/**
 * The index after which a note too long for row `h` carries on: straight under it, but under a chord line's lyric
 * (or tab) so the two are never parted, and after any note already carried on there.
 */
function belowOf(rows: StageRow[], h: number): number {
  const host = rows[h];
  let b = h;
  if (isChordRow(host.line)) {
    const next = rows[b + 1];
    if (next && next.sourceIndex !== host.sourceIndex && pairsWith(host.line, next.line)) b++;
    while (rows[b + 1]?.tab) b++;
  }
  return b;
}

/**
 * `rows` with each note at the end of the last row of the line it shows on, in sheet order. One too long to fit
 * beside it in `width` carries on below: the words that fit stay beside a lyric or a label, but a chord line's note
 * goes whole under its lyric, so no row comes between a chord line and its lyric.
 */
function withNotes(part: StagePart, rows: StageRow[], notes: StageNote[], width: number): StageRow[] {
  if (rows.length === 0) return rows;
  const out = rows.map((r) => ({ ...r }));
  const shown = new Set(out.filter((r) => r.line.kind === "line" && r.sourceIndex >= 0).map((r) => r.sourceIndex));
  /** Rows of carried-on notes, by the index of the row they go after. */
  const below = new Map<number, StageRow[]>();
  const placed = notes.map((n) => ({ n, on: writtenOn(part, n) })).sort((a, b) => a.on - b.on);
  for (const { n, on } of placed) {
    const at = on < 0 ? -1 : shownOn(part, on, shown);
    // Before any label (a sheet that starts without one), a note goes on the part's first row.
    const h = at < 0 ? Math.max(0, out.findIndex((r) => r.line.kind === "section")) : out.map((r) => r.sourceIndex).lastIndexOf(at);
    const host = out[h];
    const room = width - shownLength(host) - NOTE_GAP.length;
    let beside = n.text;
    let rest = "";
    if (n.text.length > room) {
      const words = n.text.split(/\s+/).filter(Boolean);
      const k = isChordRow(host.line) ? 0 : wordsThatFit(words, room);
      beside = words.slice(0, k).join(" ");
      rest = words.slice(k).join(" ");
    }
    if (beside || !rest) host.notes = [...(host.notes ?? []), { id: n.id, text: beside }];
    if (rest) {
      const after = belowOf(out, h);
      below.set(after, [...(below.get(after) ?? []), ...packWords(rest, width).map((t) => noteRow(host, { id: n.id, text: t }))]);
    }
  }
  return out.flatMap((r, i) => [r, ...(below.get(i) ?? [])]);
}

/** A part's rows in the chosen mode, as the sheet writes them: its label, then its lines. */
function sheetRows(part: StagePart, mode: StageMode, width: number): StageRow[] {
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
    } else if (line.kind === "line" && next && pairsWith(line, next.line)) {
      rows.push(...wrapPair(line.parts, plainOfParts(next.line.parts), part.key, src, next.src, width));
      i++;
    } else if (line.kind === "line") {
      rows.push(...wrapLine(line.parts, part.key, src, width));
    } else {
      rows.push({ line, part: part.key, sourceIndex: src });
    }
  }
  return trimRows(rows);
}

function labelRow(part: StagePart): StageRow {
  return { line: { kind: "section", label: part.label ?? "" }, part: part.key, sourceIndex: -1 };
}

/** True when a row shows nothing: a blank line with no note on it. */
function isBlankRow(row: StageRow): boolean {
  return isBlankLine(row.line) && !row.notes?.length;
}

/** Blank lines dropped from both ends: a slide or column never starts or ends on empty space. */
function trimRows(rows: StageRow[]): StageRow[] {
  let a = 0;
  let b = rows.length;
  while (a < b && isBlankRow(rows[a])) a++;
  while (b > a && isBlankRow(rows[b - 1])) b--;
  return rows.slice(a, b);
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

/** True when `b` is the tab string under `a` in the same piece of a tab block (its line comes after `a`'s). */
function sameTabPiece(a: StageRow, b: StageRow): boolean {
  return a.tab === true && b.tab === true && a.part === b.part && b.sourceIndex > a.sourceIndex;
}

/**
 * How many of `rows` to put in a column with room for `space` (fewer than all of them fit). A blank line in the
 * second half of the room is the best place to stop; failing that, never straight after a chord line (it belongs
 * with the lyric under it) or a label, nor between the strings of one piece of tab, nor before a note carried on
 * from its line.
 */
function breakAt(rows: StageRow[], space: number): number {
  // A label always takes a line with it, or a slide of nothing but the label would repeat for ever.
  const least = rows[0].line.kind === "section" && rows.length > 1 ? 2 : 1;
  const max = Math.max(least, space);
  if (max >= rows.length) return rows.length;
  for (let k = max; k >= Math.max(least, Math.ceil(max / 2)); k--) {
    if ((isBlankRow(rows[k]) || isBlankRow(rows[k - 1])) && !isNoteRow(rows[k])) return k;
  }
  for (let k = max; k >= least; k--) {
    const before = rows[k - 1].line;
    if (before.kind === "line" && !isChordRow(before) && !sameTabPiece(rows[k - 1], rows[k]) && !isNoteRow(rows[k])) return k;
  }
  return max;
}

/**
 * `rows` filled into at most `columnCount` columns of `lines` screen lines each, `width` characters wide, cut at a good
 * place (never between a chord line and its lyric); `rest` is what didn't fit.
 */
function fillColumns(rows: StageRow[], lines: number, columnCount: number, width: number): { columns: StageRow[][]; rest: StageRow[] } {
  const height = (rs: StageRow[]) => heightOf(rs, width);
  const columns: StageRow[][] = [[]];
  let left = rows;
  for (;;) {
    const col = columns[columns.length - 1];
    const room = lines - height(col);
    if (height(left) <= room) {
      col.push(...left);
      left = [];
      break;
    }
    const k = breakAt(left, fitCount(left, room, width));
    col.push(...trimRows(left.slice(0, k)));
    left = trimRows(left.slice(k));
    if (left.length === 0 || columns.length >= columnCount) break;
    columns.push([]);
  }
  return { columns, rest: left };
}

/** `rows` as they would be with no notes: no notes at their ends, and no rows of carried-on notes. */
function withoutNotes(rows: StageRow[]): StageRow[] {
  return rows.filter((r) => !isNoteRow(r)).map(({ notes: _notes, ...r }) => r);
}

/**
 * A song cut into stage slides. Every part starts a new slide; a part longer than the screen carries on onto the
 * next slide, its label shown again. With two columns a slide fills the left column, then the right. When the slide's
 * own part ends with room left over, it takes in the whole parts after it: the next one starts the right column, and
 * more go under it, after a blank line, while that column stays no taller than the tallest one already there. A part
 * is taken in only when it fits whole in the lines left and, given `sizeOf`, the text doesn't come out smaller.
 * `capacity` is how many lines one column holds at the smallest readable size. Given `roomAt`, a note never makes the
 * text smaller either: a slide keeps only the lines that fit, notes and all, at the size its words would get without
 * notes, and the rest carries on onto the next slide.
 */
export function stageSlides(
  content: string,
  opts: {
    mode: StageMode;
    capacity: number;
    columnsOf: (part: string) => 1 | 2;
    /** How many characters fit across one column, for one or two columns; a longer line wraps. */
    widthOf?: (columns: 1 | 2) => number;
    /** This device's stage notes on the song. */
    notes?: StageNote[];
    /**
     * The text size a two-column slide with these columns shows at, when it is fitted to the screen. Left out when the
     * text size is fixed, so a part taken in can't change it.
     */
    sizeOf?: (columns: StageRow[][]) => number;
    /**
     * With the text fitted to the screen: how many lines fit in a column, and how many characters across it, at the
     * size a slide with these columns (and no notes) shows at. Left out when the text size is fixed: there a note
     * already only takes lines.
     */
    roomAt?: (columns: StageRow[][]) => { rows: number; width: number };
  },
): Slide[] {
  // Room for at least a label and one line, so every slide moves the song on.
  const capacity = Math.max(2, opts.capacity);
  const parts = partsOf(parseSheet(content));
  const notes = opts.notes ?? [];
  const slides: Slide[] = [];
  let p = 0;
  let rest: StageRow[] | null = null;
  while (p < parts.length) {
    const part = parts[p];
    const columnCount = opts.columnsOf(part.key);
    const cutWidth = Math.max(1, opts.widthOf?.(columnCount) ?? Infinity);
    const continued = rest !== null;
    let rows: StageRow[] = rest ?? rowsOf(part, opts.mode, cutWidth, notes);
    // Fitted to the screen, a note never makes the text smaller: the slide is laid out as it would be without notes,
    // and keeps only the lines that fit at that slide's size, notes and all, in as many columns.
    let room: { lines: number; columns: number; width: number } = { lines: capacity, columns: columnCount, width: cutWidth };
    if (opts.roomAt && rows.some((r) => r.notes?.length)) {
      const bare = fillColumns(withoutNotes(rows), capacity, columnCount, cutWidth).columns;
      const at = opts.roomAt(bare);
      room = { lines: Math.max(2, Math.min(capacity, at.rows)), columns: bare.length, width: Math.max(1, Math.min(cutWidth, at.width)) };
    }
    const { width } = room;
    const height = (rs: StageRow[]) => heightOf(rs, width);
    const filled = fillColumns(rows, room.lines, room.columns, width);
    const { columns } = filled;
    rows = filled.rest;
    if (rows.length > 0) {
      rest = part.label !== null ? [labelRow(part), ...rows] : rows;
      slides.push({ part: part.key, continued, columns });
      continue;
    }
    rest = null;
    p++;
    // Room left over takes in whole parts: the next one starts the right column (so two columns always show side by
    // side) if it fits in a column, and more go under it, after a blank line, while the column stays no taller than
    // the tallest one already there. With the text fitted to the screen, a part is taken in only if the slide's text
    // stays as big as it was (a wider line or more rows would shrink it).
    const noSmaller = (after: StageRow[][]) => !opts.sizeOf || opts.sizeOf(after) >= opts.sizeOf(columns);
    while (columnCount === 2 && p < parts.length) {
      const next = rowsOf(parts[p], opts.mode, cutWidth, notes);
      const col = columns[columns.length - 1];
      const under: StageRow[] = [...col, { line: { kind: "line", parts: [] }, part: parts[p].key, sourceIndex: -1 }, ...next];
      if (columns.length < columnCount && height(next) <= room.lines && noSmaller([...columns, next])) {
        columns.push(next);
      } else if (
        columns.length === columnCount &&
        height(col) + 1 + height(next) <= Math.min(room.lines, Math.max(...columns.map(height))) &&
        noSmaller([...columns.slice(0, -1), under])
      ) {
        columns[columns.length - 1] = under;
      } else {
        break;
      }
      p++;
    }
    slides.push({ part: part.key, continued, columns });
  }
  return slides;
}

/** A line of the sheet on a slide, not a label or a blank. */
function isSheetLine(row: StageRow): boolean {
  return row.sourceIndex >= 0 && row.line.kind === "line" && !isBlankLine(row.line);
}

/**
 * The slide to stay on when the slides are cut again (a new text size, columns or mode), given the line that was
 * first on the slide showing: the slide holding that same line; else, when this cut hides it, the slide with its
 * part's nearest line shown (the one below on a tie); else the part's first slide. -1 when its part is gone, or there
 * are no slides.
 */
export function slideShowing(at: LineRef, slides: Slide[]): number {
  const holds = (slide: Slide, match: (r: StageRow) => boolean) => slide.columns.some((col) => col.some(match));
  const same = slides.findIndex((s) => holds(s, (r) => r.part === at.part && r.sourceIndex === at.sourceIndex));
  if (same >= 0) return same;
  // Rows come in sheet order, so on a tie the later one, the line below, wins: a chord line belongs to the lyric under it.
  let nearest = -1;
  let best = Infinity;
  slides.forEach((slide, s) => {
    for (const row of slide.columns.flat()) {
      if (row.part !== at.part || !isSheetLine(row)) continue;
      const distance = Math.abs(row.sourceIndex - at.sourceIndex);
      if (distance <= best) {
        best = distance;
        nearest = s;
      }
    }
  });
  if (nearest >= 0) return nearest;
  return slides.findIndex((s) => holds(s, (r) => r.part === at.part));
}
