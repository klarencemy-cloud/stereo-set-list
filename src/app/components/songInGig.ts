import { useEffect, useMemo, useState } from "react";
import { showThenRefresh } from "../cache";
import { loadSetlist, peekSetlist, prefetchSong } from "../songCache";
import type { LoadedSetlist } from "../songCache";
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

/** Navigation state the song form reads on arrival: the tab a phone shows first. */
export interface SongFormState {
  tab?: "details" | "chords" | "links";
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

/** Where a song sits in the setlist of the gig it was opened from. */
export interface Place {
  /** "2 of 3": counted in songs, breaks left out. */
  at: number;
  of: number;
  /** The song's title in the songs list, for stage to show when the song itself can't load. */
  title: string;
  note: string | null;
  /** The labels of the breaks between this song and the next. */
  breaks: string[];
  /** The song before; null at the start of the set. */
  prev: { id: string; title: string; to: string } | null;
  /** The song after; null at the end of the set. */
  next: { id: string; title: string; to: string } | null;
}

/** null when the song isn't in the setlist. */
function placeIn({ ids, notes, breaksAfter, titles }: LoadedSetlist, songId: string, gigId: string): Place | null {
  const i = ids.indexOf(songId);
  if (i === -1) return null;
  const prev = ids[i - 1];
  const next = ids[i + 1];
  return {
    at: i + 1,
    of: ids.length,
    title: titles[songId],
    note: notes[songId] ?? null,
    breaks: breaksAfter[songId] ?? [],
    prev: prev ? { id: prev, title: titles[prev], to: songPath(prev, gigId) } : null,
    next: next ? { id: next, title: titles[next], to: songPath(next, gigId) } : null,
  };
}

/**
 * A song's place in the gig it was opened from. null: outside a gig, not in its setlist, or the setlist can't load
 * (the song itself still works without it). `waiting`: no answer yet, so nothing can be said about the start or end
 * of the set.
 *
 * A setlist already on this phone, however old, answers at once while a newer one is fetched, and a failed fetch (a
 * weak signal at the gig) leaves that answer in place. The songs on either side are fetched ahead, so they open at
 * once.
 */
export function useSongPlace(songId: string, gigId: string | null): { place: Place | null; waiting: boolean } {
  // Kept with the gig it belongs to, so one gig's setlist never answers for another. A null setlist: it can't load.
  const [answer, setAnswer] = useState<{ gigId: string; setlist: LoadedSetlist | null } | null>(null);

  useEffect(() => {
    if (!gigId) return;
    const seen = peekSetlist(gigId);
    // This phone may have forgotten the setlist since the last answer (a slow delete that has only now gone
    // through, say): wait for the new one.
    if (!seen) setAnswer(null);
    return showThenRefresh(
      seen,
      () => loadSetlist(gigId),
      (setlist) => setAnswer({ gigId, setlist }),
      () => setAnswer({ gigId, setlist: null }),
    );
  }, [songId, gigId]);

  const known = gigId && answer?.gigId === gigId ? answer : null;
  // The same place until the next answer or song: stage cuts its slides again when it is handed a new list of breaks.
  const place = useMemo(
    () => (known?.setlist ? placeIn(known.setlist, songId, known.gigId) : null),
    [known, songId],
  );

  useEffect(() => {
    if (place?.next) void prefetchSong(place.next.id);
    if (place?.prev) void prefetchSong(place.prev.id);
  }, [place]);

  return { place, waiting: !!gigId && !known };
}
