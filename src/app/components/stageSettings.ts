import { useEffect, useState } from "react";
import { useSetting } from "./deviceSetting";
import { STAGE_MODES } from "../../shared/stage";
import type { StageMode, StageNote } from "../../shared/stage";

/*
 * Everything changed in stage is kept on this device only, never sent to the server or seen by bandmates
 * (docs/adr/0002-stage-settings-stay-on-the-device.md).
 */

const PREFIX = "stereo-set:stage-";

/** The text sizes A− and A+ step through, in px, each about 15% bigger than the one before. */
export const STAGE_TEXT_SIZES = [16, 18, 21, 24, 28, 32, 37, 42, 48, 56, 64, 74, 85, 98, 112] as const;

/** The colours a tap gives the lyrics or the chords. */
export const STAGE_COLOURS = [
  { name: "White", value: "#ffffff" },
  { name: "Black", value: "#000000" },
  { name: "Yellow", value: "#fff200" },
  { name: "Red", value: "#ff3b30" },
  { name: "Orange", value: "#ff9500" },
  { name: "Green", value: "#34c759" },
  { name: "Blue", value: "#00a2e8" },
] as const;

/** The stage background chosen in the Colours panel: "auto" follows the phone's light or dark look. */
export const STAGE_BACKGROUNDS = ["auto", "white", "black"] as const;
export type StageBackground = (typeof STAGE_BACKGROUNDS)[number];
/** The background showing now: the one chosen, or on Auto the one the phone's look gives. */
export type ShownBackground = "white" | "black";

/** The colours chosen for one background; null is that background's automatic colour. */
export interface StagePicks {
  lyrics: string | null;
  chords: string | null;
}

/** The chosen background, and the colours kept apart for each background, so a pick made on one never shows on the other. */
export interface StageColours {
  background: StageBackground;
  white: StagePicks;
  black: StagePicks;
}

const NO_PICKS: StagePicks = { lyrics: null, chords: null };
export const DEFAULT_STAGE_COLOURS: StageColours = { background: "auto", white: NO_PICKS, black: NO_PICKS };

/** The background showing: the chosen one, or on Auto the phone's look now. */
export function shownBackground(background: StageBackground, phoneDark: boolean): ShownBackground {
  if (background === "auto") return phoneDark ? "black" : "white";
  return background;
}

/** A swatch tap: the colour applies to the background showing now, and only to it. */
export function pickStageColour(
  colours: StageColours,
  scheme: ShownBackground,
  which: keyof StagePicks,
  value: string,
): StageColours {
  return { ...colours, [scheme]: { ...colours[scheme], [which]: value } };
}

/** Automatic: the background showing now goes back to its automatic colours; the other keeps its picks. */
export function clearStageColours(colours: StageColours, scheme: ShownBackground): StageColours {
  return { ...colours, [scheme]: NO_PICKS };
}

/** A stage setting kept on this device under `key` (stored with the stage prefix). */
function useStored<T>(key: string, fallback: T, valid: (v: unknown) => boolean): [T, (next: T) => void] {
  return useSetting(PREFIX + key, fallback, valid);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isColour = (v: unknown) => v === null || (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v));
const isMode = (v: unknown) => (STAGE_MODES as readonly unknown[]).includes(v);

const isPicks = (v: unknown) => isObject(v) && isColour(v.lyrics) && isColour(v.chords);

/**
 * The background and the lyric and chord colours, the same for every song on this device. A value saved before
 * colours were kept per background ({ lyrics, chords }) doesn't say which background it was picked on, so it reads
 * as automatic rather than risk black on black.
 */
export function useStageColours() {
  return useStored<StageColours>(
    "colours",
    DEFAULT_STAGE_COLOURS,
    (v) =>
      isObject(v) && (STAGE_BACKGROUNDS as readonly unknown[]).includes(v.background) && isPicks(v.white) && isPicks(v.black),
  );
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function darkQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;
}

/** Whether the phone is in dark mode now, following it live when it switches (at sunset, say). */
export function usePhoneDark(): boolean {
  const [dark, setDark] = useState(() => darkQuery()?.matches ?? false);
  useEffect(() => {
    const mq = darkQuery();
    if (!mq) return;
    const onChange = () => setDark(mq.matches);
    onChange();
    // Safari before 14 has only the older addListener.
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);
  return dark;
}

/** The text size chosen with A− and A+, the same for every song on this device; null fits each slide to the screen. */
export function useStageTextSize() {
  return useStored<number | null>("text-size", null, (v) => v === null || (STAGE_TEXT_SIZES as readonly unknown[]).includes(v));
}

/** Which parts of a song start a two-column slide, the same in every gig. */
export function useStageColumns(songId: string) {
  return useStored<Record<string, 2>>(`columns:${songId}`, {}, (v) => isObject(v) && Object.values(v).every((n) => n === 2));
}

/** The most characters a stage note holds: one short line. */
export const STAGE_NOTE_MAX = 80;

const isNote = (v: unknown) =>
  isObject(v) &&
  typeof v.id === "string" &&
  typeof v.part === "string" &&
  Number.isInteger(v.sourceIndex) &&
  (v.sourceIndex as number) >= -1 &&
  typeof v.line === "string" &&
  typeof v.text === "string";

/** The song's stage notes, the same in every gig. */
export function useStageNotes(songId: string) {
  return useStored<StageNote[]>(`notes:${songId}`, [], (v) => Array.isArray(v) && v.every(isNote));
}

function modeKey(songId: string, gigId: string | null): string {
  return gigId ? `mode:gig:${gigId}:${songId}` : `mode:song:${songId}`;
}

/** Lyrics, both or chords for a song: chosen per gig, and apart for the song opened on its own. */
export function useSongStageMode(songId: string, gigId: string | null) {
  return useStored<StageMode>(modeKey(songId, gigId), "both", isMode);
}
