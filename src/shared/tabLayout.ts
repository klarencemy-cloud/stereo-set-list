import { isTabLine, plainOfLine } from "./sheet";
import type { SheetLine } from "./sheet";
import { sliceParts } from "./chordPairs";

type Line = Extract<SheetLine, { kind: "line" }>;

/** One piece of a cut tab block: a slice of the chord row above (if it has a chord there), then a slice of each string. */
export interface TabPiece {
  header: Line | null;
  /** `index` is the string's place in the block, so a caller can tell which written line a slice comes from. */
  strings: { line: Line; index: number }[];
}

/** The line above a tab block that goes along with it when the block is cut: one with a chord on it. */
export function isTabHeader(line: SheetLine | undefined): line is Line {
  return line !== undefined && line.kind === "line" && line.parts.some((p) => p.type === "chord");
}

/**
 * A tab block (its string rows, and the chord row above them or null) cut into pieces at most `cols` columns wide the
 * way Ultimate Guitar does: first piece of every string, then the next piece of every string, so the strings stay
 * stacked; each chord goes with the piece it starts in. Null when there is nothing to cut: the block fits, it is a
 * single row, or the width is unknown.
 */
export function cutTabBlock(header: Line | null, strings: Line[], cols: number): TabPiece[] | null {
  if (!Number.isFinite(cols) || cols < 1 || strings.length < 2) return null;
  const width = Math.floor(cols);
  const longest = Math.max(...strings.map((s) => plainOfLine(s).length), header ? plainOfLine(header).length : 0);
  if (longest <= width) return null;
  const pieces: TabPiece[] = [];
  for (let start = 0; start < longest; start += width) {
    const end = start + width;
    let top: Line | null = null;
    if (header) {
      const parts = sliceParts(header.parts, start, end);
      if (parts.some((p) => p.type === "chord")) top = { kind: "line", parts };
    }
    const cut: TabPiece["strings"] = [];
    strings.forEach((s, index) => {
      const text = plainOfLine(s).slice(start, end);
      if (text.length > 0) cut.push({ line: { kind: "line", parts: [{ type: "text", text }] }, index });
    });
    pieces.push({ header: top, strings: cut });
  }
  return pieces;
}

/**
 * Wraps each guitar-tab block (the string rows plus the chord row above them) to `cols` columns with cutTabBlock.
 * Every other line is returned untouched.
 */
export function layoutTabs(lines: SheetLine[], cols: number): SheetLine[] {
  const out: SheetLine[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!isTabLine(lines[i])) {
      out.push(lines[i++]);
      continue;
    }
    let j = i;
    while (j < lines.length && isTabLine(lines[j])) j++;
    const strings = lines.slice(i, j) as Line[];
    i = j;
    const prev = out[out.length - 1];
    const header = isTabHeader(prev) ? prev : null;
    const pieces = cutTabBlock(header, strings, cols);
    if (!pieces) {
      out.push(...strings);
      continue;
    }
    if (header) out.pop();
    for (const piece of pieces) {
      if (piece.header) out.push(piece.header);
      out.push(...piece.strings.map((s) => s.line));
    }
  }
  return out;
}
