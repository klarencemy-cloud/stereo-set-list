import { plainOfLine, plainOfParts } from "./sheet.js";
import type { SheetPart } from "./sheet.js";
import { pairSegments } from "./chordPairs.js";
import type { PairSegment } from "./chordPairs.js";
import type { StageRow } from "./stage.js";

/*
 * Lines too wide for a stage column, broken into rows that fit: a chord line together with the lyric under it, or a
 * line on its own. stage.ts cuts the rows into slides.
 */

/** How wide chords over words show: the longer of the two, without the space after them. */
function shownWidth(chords: string, words: string): number {
  return Math.max(chords.trimEnd().length, words.trimEnd().length);
}

/** How wide a segment shows on its own. */
function segmentWidth(seg: PairSegment): number {
  return shownWidth(plainOfParts(seg.chord), seg.lyric);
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
    // Untrimmed on purpose: a segment's trailing space is the gap before the next one; only the last one's is dropped.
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
export function wrapPair(
  chord: SheetPart[],
  lyric: string,
  part: string,
  chordSource: number,
  lyricSource: number,
  width: number,
): StageRow[] {
  const top: StageRow = { line: { kind: "line", parts: chord }, part, sourceIndex: chordSource };
  const under: StageRow = { line: { kind: "line", parts: [{ type: "text", text: lyric }] }, part, sourceIndex: lyricSource };
  if (shownWidth(plainOfParts(chord), lyric) <= width) return [top, under];
  return packSegments(pairSegments(chord, lyric), width).flatMap((row): StageRow[] => [
    { line: { kind: "line", parts: tidyParts(row.flatMap((s) => s.chord)) }, part, sourceIndex: chordSource },
    { line: { kind: "line", parts: tidyParts([{ type: "text", text: row.map((s) => s.lyric).join("") }]) }, part, sourceIndex: lyricSource },
  ]);
}

/** A line as rows no wider than `width`, broken between words (or chords). */
export function wrapLine(parts: SheetPart[], part: string, sourceIndex: number, width: number): StageRow[] {
  if (shownWidth(plainOfParts(parts), "") <= width) return [{ line: { kind: "line", parts }, part, sourceIndex }];
  return packSegments(pairSegments(parts, null), width).map((row) => ({
    line: { kind: "line", parts: tidyParts(row.flatMap((s) => s.chord)) },
    part,
    sourceIndex,
  }));
}

/**
 * How many characters a row's words take across: its words and chords, or its label in brackets. Its notes don't
 * count, so a note never makes the text smaller: it takes rows instead (see `shownLength`).
 */
export function rowLength(row: StageRow): number {
  return row.line.kind === "section" ? row.line.label.length + 2 : plainOfLine(row.line).length;
}

/** The spaces between a row's words and a note beside them, and between two notes. */
export const NOTE_GAP = "  ";

/** The notes of a row as shown, each after a gap (none before the first on a row of nothing but notes). */
export function notesShown(row: StageRow): string[] {
  const words = rowLength(row) > 0;
  return (row.notes ?? []).map((n, i) => (words || i > 0 ? NOTE_GAP : "") + n.text);
}

/** How many characters a row takes across as shown: its words, then its notes. */
export function shownLength(row: StageRow): number {
  return notesShown(row).reduce((n, s) => n + s.length, rowLength(row));
}

/** The screen lines `rows` take in a column `width` characters wide: a longer line wraps onto more than one. */
export function heightOf(rows: StageRow[], width: number): number {
  return rows.reduce((n, r) => n + Math.max(1, Math.ceil(shownLength(r) / width)), 0);
}
