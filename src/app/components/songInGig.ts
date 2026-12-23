import { gigSongIds } from "./gigSongs";
import type { GigLike } from "./gigSongs";

/**
 * Navigation state the song page reads on arrival. `stageAt: "end"` opens stage on the song's last slide (moving
 * back from the song after it); `openStage` opens the song straight in stage mode (a gig's "Stage mode" button).
 */
export interface StageState {
  stageAt?: "end";
  openStage?: true;
}

const inGig = (path: string, gigId: string | null) => (gigId ? `${path}?gig=${encodeURIComponent(gigId)}` : path);

/** A song's page, inside the gig it is opened from (null: outside any gig). */
export const songPath = (songId: string, gigId: string | null) => inGig(`/songs/${songId}`, gigId);

/** A song's edit form, which goes back to the song inside the same gig. */
export const editSongPath = (songId: string, gigId: string | null) => inGig(`/songs/${songId}/edit`, gigId);

/** The gig those two addresses carry; null outside a gig. */
export const gigIdFrom = (searchParams: URLSearchParams) => searchParams.get("gig");

/** Where a gig's "Stage mode" button goes: its first song, in stage, inside the gig. null when it has no songs. */
export function stageEntry(gig: GigLike): { to: string; state: StageState } | null {
  const first = gigSongIds(gig)[0];
  return first ? { to: songPath(first, gig.id), state: { openStage: true } } : null;
}
