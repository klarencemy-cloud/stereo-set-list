import { useState } from "react";
import { spellKey, usesFlats } from "../../shared/transpose";
import type { Spelling } from "../../shared/transpose";

/** One map of song id to spelling, for the songs this phone has changed. */
const SPELLING_KEY = "stereo-set:spelling";

function readAll(): Record<string, Spelling> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SPELLING_KEY) ?? "{}");
    if (saved && typeof saved === "object") return saved as Record<string, Spelling>;
  } catch {
    // Storage blocked or damaged: every song falls back to the default.
  }
  return {};
}

/** This phone's spelling for a song, or null when it has never been chosen here. */
export function readSpelling(songId: string): Spelling | null {
  const s = readAll()[songId];
  return s === "flats" || s === "sharps" ? s : null;
}

function saveSpelling(songId: string, spelling: Spelling): void {
  try {
    localStorage.setItem(SPELLING_KEY, JSON.stringify({ ...readAll(), [songId]: spelling }));
  } catch {
    // Not saved, but the change still applies for this visit.
  }
}

/** A song's spelling on this phone, and a switch between sharps and flats that is remembered between visits. */
export function useSpelling(songId: string): { spelling: Spelling | null; toggle: () => void } {
  // Only a change made on this page is held here; otherwise the saved value is read, so moving to another song
  // shows that song's spelling.
  const [changed, setChanged] = useState<{ songId: string; spelling: Spelling } | null>(null);
  const spelling = changed?.songId === songId ? changed.spelling : readSpelling(songId);

  function toggle() {
    // Not yet chosen reads as the default (sharps), so the first press gives flats.
    const next: Spelling = usesFlats(spelling) ? "sharps" : "flats";
    setChanged({ songId, spelling: next });
    saveSpelling(songId, next);
  }

  return { spelling, toggle };
}

/** A song's band key as this phone writes it: what every list shows, so they agree with the song page. */
export function shownBandKey(song: { id: string; bandKey: string; originalKey: string }): string {
  return spellKey(song.bandKey, song.originalKey, readSpelling(song.id));
}
