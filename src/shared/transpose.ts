/**
 * Whether a song's notes are written as sharps (F#) or flats (Gb). Where a phone hasn't chosen one for a song it is
 * null: a transposed song then gets DEFAULT_SPELLING, and a song in its original key is shown as written.
 */
export type Spelling = "sharps" | "flats";
export const DEFAULT_SPELLING: Spelling = "sharps";

/** Whether notes are written as flats: a spelling not yet chosen counts as DEFAULT_SPELLING. */
export function usesFlats(spelling: Spelling | null): boolean {
  return (spelling ?? DEFAULT_SPELLING) === "flats";
}

export const KEYS: string[] = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

const FLAT_MAJOR = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb"]);
const FLAT_MINOR = new Set(["Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"]);

// Suffix is an allow-list of chord-quality parts so ordinary words are not chords.
const CHORD_RE =
  /^(\(?)([A-G][#b]?)((?:maj|min|dim|aug|sus|add|m|M|\+|\u00b0|\u00f8|b|#|-|\d|\((?:maj|min|dim|aug|sus|add|omit|no|m|M|\+|b|#|-|,|\/|\d)+\))*)(?:\/([A-G][#b]?))?(\)?)$/;

function noteIndex(note: string): number {
  const i = SHARP_NAMES.indexOf(note);
  return i >= 0 ? i : FLAT_NAMES.indexOf(note);
}

/** The other names of four notes. A chord can be written with one (C#/E# in F#, Cb in Gb); no key here is. */
const OTHER_NAMES: Record<string, number> = { Cb: 11, "B#": 0, Fb: 4, "E#": 5 };

/** A chord's note, which can have a name no key has; -1 when it is no note at all. */
function chordNoteIndex(note: string): number {
  return OTHER_NAMES[note] ?? noteIndex(note);
}

function rootOf(key: string): string {
  const m = /^([A-G][#b]?)/.exec(key);
  if (!m || noteIndex(m[1]) < 0) throw new Error(`Unknown key: ${key}`);
  return m[1];
}

export function semitonesBetween(fromKey: string, toKey: string): number {
  return (noteIndex(rootOf(toKey)) - noteIndex(rootOf(fromKey)) + 12) % 12;
}

export function prefersFlats(key: string): boolean {
  const root = rootOf(key);
  return key.endsWith("m") ? FLAT_MINOR.has(root + "m") : FLAT_MAJOR.has(root);
}

export function transposeKey(key: string, semitones: number): string {
  const minor = key.endsWith("m") ? "m" : "";
  const idx = (((noteIndex(rootOf(key)) + semitones) % 12) + 12) % 12;
  // F#/Gb is spelled F# to match KEYS.
  const flats = idx !== 6 && prefersFlats(FLAT_NAMES[idx] + minor);
  return (flats ? FLAT_NAMES[idx] : SHARP_NAMES[idx]) + minor;
}

function shiftNote(note: string, semitones: number, useFlats: boolean): string {
  const idx = (((chordNoteIndex(note) + semitones) % 12) + 12) % 12;
  return (useFlats ? FLAT_NAMES : SHARP_NAMES)[idx];
}

export function isChord(token: string): boolean {
  return CHORD_RE.test(token);
}

/** True for a key the app can transpose: a note name with an optional trailing "m" (e.g. "F#m", "Bb"). */
export function isValidKey(key: string): boolean {
  const m = /^([A-G][#b]?)m?$/.exec(key);
  return m !== null && noteIndex(m[1]) >= 0;
}

// Loose pattern for chords already marked with [ch] tags: any suffix is kept as-is.
// "/X" is a slash bass only when X is a note, so "6/9" stays part of the suffix.
const LOOSE_CHORD_RE = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/;

export function transposeChord(chord: string, semitones: number, useFlats: boolean): string {
  // Brackets around the chord, or just one of them ("(G" and "D)" in "(G  D)"). A ")" that closes a bracket inside the
  // chord is part of it, so "C7(b9)" keeps its suffix intact.
  const open = chord.startsWith("(") ? "(" : "";
  const rest = chord.slice(open.length);
  const close = rest.endsWith(")") && rest.split(")").length > rest.split("(").length ? ")" : "";
  const inner = close ? rest.slice(0, -1) : rest;
  const m = LOOSE_CHORD_RE.exec(inner);
  if (!m) return chord;
  const [, root, suffix, bass] = m;
  if (chordNoteIndex(root) < 0 || (bass && chordNoteIndex(bass) < 0)) return chord;
  const newBass = bass ? "/" + shiftNote(bass, semitones, useFlats) : "";
  return open + shiftNote(root, semitones, useFlats) + suffix + newBass + close;
}

/** A key as it is shown: "?" while it isn't known. */
export const keyText = (key: string): string => key || "?";

/**
 * How this phone writes a song's band key. In its original key, with no spelling chosen, the song shows that key as
 * written; otherwise the key takes the spelling (sharps when none is chosen). A key that can't be read is unchanged.
 */
export function spellKey(bandKey: string, originalKey: string, spelling: Spelling | null): string {
  const m = /^([A-G][#b]?)(.*)$/.exec(bandKey);
  if (!m || noteIndex(m[1]) < 0) return bandKey;
  if (showsAsWritten(originalKey, bandKey, spelling)) return originalKey;
  return shiftNote(m[1], 0, usesFlats(spelling)) + m[2];
}

/**
 * True when two keys are the same key, whatever their names: same note, same major or minor (Gb and F#). Transposing
 * stores its own name for a key, so comparing names isn't enough. Keys that can't be read are the same only when they
 * are the same text.
 */
export function isSameKey(a: string, b: string): boolean {
  if (a === b) return true;
  return isValidKey(a) && isValidKey(b) && semitonesBetween(a, b) === 0 && a.endsWith("m") === b.endsWith("m");
}

/**
 * True when a song is shown exactly as its sheet is written: it is in its original key (same note, same major or
 * minor) and this phone hasn't chosen a spelling for it. The one rule both the chords and the key name follow.
 */
export function showsAsWritten(originalKey: string, bandKey: string, spelling: Spelling | null): boolean {
  return spelling === null && isValidKey(originalKey) && isSameKey(originalKey, bandKey);
}
