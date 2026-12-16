import { isTabLine } from "./sheet";
import type { SheetLine, SheetPart } from "./sheet";

/*
 * A chord line and the lyric line under it, cut into pieces that can wrap: the printed sheet and stage both break a
 * long pair between pieces, so the two lines break at the same word and every chord stays over its word.
 */

/** A piece of a chord line with the lyric under it. */
export interface PairSegment {
  chord: SheetPart[];
  lyric: string;
}

export function plainOfParts(parts: SheetPart[]): string {
  return parts.map((p) => (p.type === "chord" ? p.chord : p.text)).join("");
}

/** The parts that fall in columns [start, end). A chord belongs to the piece it starts in. */
export function sliceParts(parts: SheetPart[], start: number, end: number): SheetPart[] {
  const out: SheetPart[] = [];
  let pos = 0;
  for (const p of parts) {
    const len = p.type === "chord" ? p.chord.length : p.text.length;
    if (p.type === "chord") {
      if (pos >= start && pos < end) out.push(p);
    } else {
      const from = Math.max(pos, start);
      const to = Math.min(pos + len, end);
      if (to > from) out.push({ type: "text", text: p.text.slice(from - pos, to - pos) });
    }
    pos += len;
  }
  return out;
}

/**
 * Cuts a line (`top`) and the lyric under it into segments, each starting where a lyric word (or, past the lyric, a
 * chord or word of `top`) starts. Never cuts through a chord or a word of `top`. With no lyric, `top` alone is cut
 * at the start of each of its chords and words.
 */
export function pairSegments(top: SheetPart[], lyric: string | null): PairSegment[] {
  const line = plainOfParts(top);
  const words = lyric ?? "";
  const len = Math.max(line.length, words.length);
  const isMark = (i: number) => i < line.length && line[i] !== " ";
  const cuts = [0];
  for (let i = 1; i < len; i++) {
    if (isMark(i - 1) && isMark(i)) continue;
    const starts = i < words.length ? words[i - 1] === " " && words[i] !== " " : isMark(i) && !isMark(i - 1);
    if (starts) cuts.push(i);
  }
  cuts.push(len);
  const segments: PairSegment[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const [start, end] = [cuts[k], cuts[k + 1]];
    segments.push({ chord: sliceParts(top, start, end), lyric: words.slice(start, end) });
  }
  return segments;
}

export function hasChord(line: SheetLine): boolean {
  return line.kind === "line" && line.parts.some((p) => p.type === "chord");
}

/** A line of words that can sit under a chord line: not blank, not a chord line, not guitar tab. */
export function isLyricLine(line: SheetLine | undefined): line is Extract<SheetLine, { kind: "line" }> {
  if (line === undefined || line.kind !== "line" || hasChord(line)) return false;
  return plainOfParts(line.parts).trim() !== "" && !isTabLine(line);
}
