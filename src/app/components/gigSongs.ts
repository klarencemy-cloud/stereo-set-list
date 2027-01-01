import { setlistOf, songIdsOf } from "../../shared/setlist";
import type { SetlistItem } from "../../shared/types";

export type GigLike = { id: string; songIds?: string[]; setlist?: SetlistItem[] };

/** The songs in a gig's setlist, in order (set breaks left out). */
export const gigSongIds = (gig: GigLike) => songIdsOf(setlistOf(gig));

/** Goes with the way to a gig's page from Import Playlist, once the songs are in its setlist. */
export const SONGS_ADDED = { songsAdded: true };
export const justAddedSongs = (state: unknown) => !!(state as Partial<typeof SONGS_ADDED> | null)?.songsAdded;

/** "3 songs", "1 song", or "No songs yet" (set breaks not counted). */
export function songCountText(n: number): string {
  return n === 0 ? "No songs yet" : n === 1 ? "1 song" : `${n} songs`;
}
