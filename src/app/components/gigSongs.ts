import { setlistOf, songIdsOf } from "../../shared/setlist";
import type { SetlistItem } from "../../shared/types";

/**
 * Navigation state the song page reads on arrival. `stageAt: "end"` opens stage on the song's last slide (moving
 * back from the song after it); `openStage` opens the song straight in stage mode (a gig's "Stage mode" button).
 */
export interface StageState {
  stageAt?: "end";
  openStage?: true;
}

type GigLike = { id: string; songIds?: string[]; setlist?: SetlistItem[] };

/** The songs in a gig's setlist, in order (set breaks left out). */
export const gigSongIds = (gig: GigLike) => songIdsOf(setlistOf(gig));

/** Where a gig's "Stage mode" button goes: its first song, in stage, inside the gig. null when it has no songs. */
export function stageEntry(gig: GigLike): { to: string; state: StageState } | null {
  const first = gigSongIds(gig)[0];
  return first ? { to: `/songs/${first}?gig=${gig.id}`, state: { openStage: true } } : null;
}

/** "3 songs", "1 song", or "No songs yet" (set breaks not counted). */
export function songCountText(n: number): string {
  return n === 0 ? "No songs yet" : n === 1 ? "1 song" : `${n} songs`;
}
