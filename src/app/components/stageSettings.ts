import { useState } from "react";
import { STAGE_MODES } from "../../shared/stage";
import type { NoteAnchor, StageMode } from "../../shared/stage";

/*
 * Everything changed in stage is kept on this device only, never sent to the server or seen by bandmates
 * (docs/adr/0002-stage-settings-stay-on-the-device.md).
 */

const PREFIX = "stereo-set:stage-";

/** The text size steps, as a multiple of the size that fits the screen. */
export const STAGE_SIZES = [0.7, 0.85, 1, 1.2, 1.45, 1.75] as const;

/** The colours a tap gives the lyrics, the chords or a note. */
export const STAGE_COLOURS = [
  { name: "White", value: "#ffffff" },
  { name: "Black", value: "#000000" },
  { name: "Yellow", value: "#fff200" },
  { name: "Red", value: "#ff3b30" },
  { name: "Orange", value: "#ff9500" },
  { name: "Green", value: "#34c759" },
  { name: "Blue", value: "#00a2e8" },
] as const;

/** Chosen colours; null follows the system's light or dark look. */
export interface StageColours {
  lyrics: string | null;
  chords: string | null;
}

/** A note's text size: small, medium or large. */
export const NOTE_SIZES = ["s", "m", "l"] as const;
export type NoteSize = (typeof NOTE_SIZES)[number];

/** A personal reminder on a slide, beside the line it is pinned to. */
export interface StageNote {
  id: string;
  text: string;
  anchor: NoteAnchor;
  /** How far across the line it sits, from 0 (the left edge) to 1. */
  x: number;
  /** Null takes the chord colour. */
  colour: string | null;
  size: NoteSize;
}

function read<T>(key: string, fallback: T, valid: (v: unknown) => boolean): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw !== null) {
      const v: unknown = JSON.parse(raw);
      if (valid(v)) return v as T;
    }
  } catch {
    // Storage blocked (private mode) or a damaged value: the default.
  }
  return fallback;
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Not saved, but the change still applies for this visit.
  }
}

/** A stage setting kept on this device under `key`. */
function useStored<T>(key: string, fallback: T, valid: (v: unknown) => boolean): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback, valid));
  return [
    value,
    (next: T) => {
      setValue(next);
      write(key, next);
    },
  ];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isColour = (v: unknown) => v === null || (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v));
const isMode = (v: unknown) => (STAGE_MODES as readonly unknown[]).includes(v);

function isNote(v: unknown): boolean {
  if (!isObject(v) || !isObject(v.anchor)) return false;
  return (
    typeof v.id === "string" &&
    typeof v.text === "string" &&
    typeof v.anchor.part === "string" &&
    typeof v.anchor.src === "number" &&
    typeof v.anchor.line === "string" &&
    typeof v.x === "number" &&
    isColour(v.colour) &&
    (NOTE_SIZES as readonly unknown[]).includes(v.size)
  );
}

/** The lyric and chord colours, the same for every song on this device. */
export function useStageColours() {
  return useStored<StageColours>(
    "colours",
    { lyrics: null, chords: null },
    (v) => isObject(v) && isColour(v.lyrics) && isColour(v.chords),
  );
}

/** The text size step, the same for every song on this device. */
export function useStageSize() {
  return useStored<number>("size", 1, (v) => (STAGE_SIZES as readonly unknown[]).includes(v));
}

/** Which parts of a song start a two-column slide, the same in every gig. */
export function useStageColumns(songId: string) {
  return useStored<Record<string, 2>>(`columns:${songId}`, {}, (v) => isObject(v) && Object.values(v).every((n) => n === 2));
}

function modeKey(songId: string, gigId: string | null): string {
  return gigId ? `mode:gig:${gigId}:${songId}` : `mode:song:${songId}`;
}

/** Lyrics, both or chords for a song: chosen per gig, and apart for the song opened on its own. */
export function useSlideMode(songId: string, gigId: string | null) {
  return useStored<StageMode>(modeKey(songId, gigId), "both", isMode);
}

/** Gives every song of the gig this mode, in this gig only; songs added later keep the default. */
export function applyModeToGig(gigId: string, songIds: string[], mode: StageMode): void {
  for (const id of songIds) write(modeKey(id, gigId), mode);
}

/** The song's stage notes, the same in every gig. */
export function useStageNotes(songId: string) {
  return useStored<StageNote[]>(`notes:${songId}`, [], (v) => Array.isArray(v) && v.every(isNote));
}
