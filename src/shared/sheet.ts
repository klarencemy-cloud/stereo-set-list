import { isChord, semitonesBetween, showsAsWritten, transposeChord, usesFlats } from "./transpose";
import type { Spelling } from "./transpose";

export type SheetPart = { type: "text"; text: string } | { type: "chord"; chord: string };
export type SheetLine =
  | { kind: "section"; label: string }
  | { kind: "line"; parts: SheetPart[] };

const SECTION_RE = /^\s*\[([^\]]+)\]\s*$/;

function parseLine(line: string): SheetPart[] {
  const parts: SheetPart[] = [];
  const re = /\[ch\](.*?)\[\/ch\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) parts.push({ type: "text", text: line.slice(last, m.index) });
    parts.push({ type: "chord", chord: m[1] });
    last = m.index + m[0].length;
  }
  if (last < line.length) parts.push({ type: "text", text: line.slice(last) });
  return parts;
}

export function parseSheet(content: string): SheetLine[] {
  const lines = content.replace(/\r\n?/g, "\n").replace(/\[\/?tab\]/g, "").split("\n");
  return lines.map((line): SheetLine => {
    const s = SECTION_RE.exec(line);
    if (s && s[1] !== "ch" && s[1] !== "/ch") return { kind: "section", label: s[1] };
    return { kind: "line", parts: parseLine(line) };
  });
}

/**
 * The sheet in the band key and spelling (sharps when none is chosen). A sheet in its original key with no spelling
 * chosen is returned exactly as written.
 */
export function transposeContent(content: string, fromKey: string, toKey: string, spelling: Spelling | null): string {
  const semitones = semitonesBetween(fromKey, toKey);
  if (showsAsWritten(fromKey, toKey, spelling)) return content;
  const useFlats = usesFlats(spelling);
  return content
    .split("\n")
    .map((line) =>
      line.replace(
        /\[ch\](.*?)\[\/ch\]( *)/g,
        (match: string, chord: string, spaces: string, offset: number) => {
          const next = transposeChord(chord, semitones, useFlats);
          const delta = next.length - chord.length;
          let pad = spaces;
          // Never remove the last space, or neighbouring chords would merge.
          if (delta > 0) pad = spaces.slice(Math.min(delta, Math.max(spaces.length - 1, 0)));
          else if (delta < 0 && line.slice(offset + match.length).replace(/\r$/, "").length > 0) {
            pad = spaces + " ".repeat(-delta);
          }
          return `[ch]${next}[/ch]${pad}`;
        },
      ),
    )
    .join("\n");
}

function isFillerToken(token: string): boolean {
  return /^x\d+$/i.test(token) || token === "|" || token === "-";
}

export function markupFromPlainText(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const tokens = line.split(/\s+/).filter((t) => t.length > 0);
      const isChordLine =
        tokens.some(isChord) && tokens.every((t) => isChord(t) || isFillerToken(t));
      if (!isChordLine) return line;
      return line.replace(/\S+/g, (t) => (isChord(t) ? `[ch]${t}[/ch]` : t));
    })
    .join("\n");
}

/**
 * Re-applies an edit made in the plain-text view to the stored markup. Lines the user did not change keep
 * their original markup (inline chords, [tab] tags); only changed or new lines go through markupFromPlainText.
 */
export function mergeEditedText(originalMarkup: string, editedPlain: string): string {
  const origLines = originalMarkup.replace(/\r\n?/g, "\n").split("\n");
  const origPlain = origLines.map((l) => plainTextFromMarkup(l));
  const edited = editedPlain.replace(/\r\n?/g, "\n").split("\n");
  const n = origPlain.length;
  const m = edited.length;
  // Longest common subsequence of unchanged lines.
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = origPlain[i] === edited[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (j < m) {
    if (i < n && origPlain[i] === edited[j]) {
      out.push(origLines[i]);
      i++;
      j++;
    } else if (i < n && lcs[i + 1][j] >= lcs[i][j + 1]) {
      i++;
    } else {
      out.push(markupFromPlainText(edited[j]));
      j++;
    }
  }
  return out.join("\n");
}

type Line = Extract<SheetLine, { kind: "line" }>;

const TAB_LINE_RE = /^[a-gA-G][#b]?\|.*-/;
/** Repeat marks, bar lines and brackets that sit on a chord line: x2, (x4), |, ||, -, /, %, ( ). */
const CHORD_FILLER_RE = /^(\(?x\d+\)?|\|+|-+|\/+|%|[()]+)$/i;

/** Parts as read aloud: their chords and words in order, the markup taken out. */
export function plainOfParts(parts: SheetPart[]): string {
  return parts.map((p) => (p.type === "chord" ? p.chord : p.text)).join("");
}

/** A line as read aloud: its chords and words in order, the markup taken out. */
export function plainOfLine(line: Line): string {
  return plainOfParts(line.parts);
}

/** Parts with at least one chord among them. */
export function hasChordPart(parts: SheetPart[]): boolean {
  return parts.some((p) => p.type === "chord");
}

/** A line (not a section label) with at least one chord on it. */
export function hasChord(line: SheetLine): boolean {
  return line.kind === "line" && hasChordPart(line.parts);
}

/** A guitar-string row such as `e|--0--2--|`. Chord rows and lyrics never match. */
export function isTabLine(line: SheetLine): line is Line {
  return line.kind === "line" && isTabRow(line);
}

function isTabRow(line: Line): boolean {
  return line.parts.every((p) => p.type === "text") && TAB_LINE_RE.test(plainOfLine(line));
}

/** An empty line, or one of spaces only. */
export function isBlankLine(line: SheetLine): boolean {
  return line.kind === "line" && line.parts.every((p) => p.type === "text" && p.text.trim() === "");
}

/** The words of a line with chords, the chords taken out. */
function wordsBesideChords(line: Line): string[] {
  const text = line.parts.map((p) => (p.type === "text" ? p.text : " ")).join("");
  return text.split(/\s+/).filter((w) => w.length > 0);
}

/** A line of chords with nothing to sing: at most repeat marks and bar lines between them. */
export function isChordRow(line: SheetLine): boolean {
  return (
    line.kind === "line" &&
    hasChord(line) &&
    wordsBesideChords(line).every((w) => CHORD_FILLER_RE.test(w))
  );
}

/** A part of a song: its label and the lines under it, up to the next label. */
export interface SongPart {
  /** Null for lines written before the first label. */
  label: string | null;
  lines: SheetLine[];
}

/** The sheet's parts in order. Lines before the first label are a part with no label, if there are any. */
export function songParts(lines: SheetLine[]): SongPart[] {
  const parts: SongPart[] = [];
  for (const line of lines) {
    if (line.kind === "section") parts.push({ label: line.label, lines: [] });
    else if (parts.length === 0) parts.push({ label: null, lines: [line] });
    else parts[parts.length - 1].lines.push(line);
  }
  return parts;
}

/** A line kept from a sheet, with its place in the lines it was kept from. */
export interface KeptLine {
  line: SheetLine;
  src: number;
}

/** At most one blank line in a row, none at the start or end, none straight after a section label. */
function closeUp(kept: KeptLine[]): KeptLine[] {
  const out: KeptLine[] = [];
  for (const k of kept) {
    if (isBlankLine(k.line)) {
      const prev = out[out.length - 1];
      if (!prev || prev.line.kind === "section" || isBlankLine(prev.line)) continue;
      out.push({ line: { kind: "line", parts: [] }, src: k.src });
    } else {
      out.push(k);
    }
  }
  while (out.length > 0 && isBlankLine(out[out.length - 1].line)) out.pop();
  return out;
}

/** The lines `lyricsOnly` keeps, each with its place in `lines`. */
export function keepLyrics(lines: SheetLine[]): KeptLine[] {
  const kept: KeptLine[] = [];
  lines.forEach((line, src) => {
    if (line.kind === "section" || !hasChord(line)) {
      if (line.kind === "section" || !isTabRow(line)) kept.push({ line, src });
      return;
    }
    if (isChordRow(line)) return;
    kept.push({ line: { kind: "line", parts: [{ type: "text", text: wordsBesideChords(line).join(" ") }] }, src });
  });
  return closeUp(kept);
}

/**
 * The sheet with the chords taken out, for singing from or printing. Chord-only lines and tab rows go, inline
 * chords are cut from mixed lines, and the blank space left behind closes up: at most one blank line in a row,
 * none at the start or end, none straight after a section label. Every section label stays, even one whose body
 * was all chords, so "[Instrumental]" still shows.
 */
export function lyricsOnly(lines: SheetLine[]): SheetLine[] {
  return keepLyrics(lines).map((k) => k.line);
}

/**
 * The sheet with the words taken out, for playing from: chord lines as written, tab rows, section labels, and the
 * chords alone from a line that has words between them, each with its place in `lines`. The gaps close up as in
 * `lyricsOnly`.
 */
export function keepChords(lines: SheetLine[]): KeptLine[] {
  const kept: KeptLine[] = [];
  lines.forEach((line, src) => {
    if (line.kind === "section" || isTabRow(line) || isChordRow(line) || isBlankLine(line)) {
      kept.push({ line, src });
      return;
    }
    const chords = line.parts.filter((p) => p.type === "chord");
    if (chords.length === 0) return;
    const parts: SheetPart[] = [];
    chords.forEach((c, i) => {
      if (i > 0) parts.push({ type: "text", text: "  " });
      parts.push(c);
    });
    kept.push({ line: { kind: "line", parts }, src });
  });
  return closeUp(kept);
}

/** The reverse of markupFromPlainText: strips [ch]/[tab] tags, leaves [Section] lines alone. */
export function plainTextFromMarkup(markup: string): string {
  return markup
    .replace(/\r\n?/g, "\n")
    .replace(/\[\/?tab\]/g, "")
    .replace(/\[ch\](.*?)\[\/ch\]/g, "$1");
}
