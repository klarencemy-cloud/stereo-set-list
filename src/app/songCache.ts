import { api, onChange } from "./api";
import { createStore, forEachId, isOlder } from "./cache";
import { loadList, peekList, refreshList, changeList, withRowIfThere } from "./listCache";
import { setlistOf, songIdsOf } from "../shared/setlist";
import { toSongSummary } from "../shared/song";
import type { Gig, Song, SongSummary } from "../shared/types";

/**
 * Songs and gigs opened before, kept while the app is open. An old copy is still shown (peekSong,
 * peekGig) until the new one arrives, so coming back to a page never shows a loading screen just
 * because time passed.
 */
export interface LoadedSetlist {
  /** Song ids in setlist order, skipping songs deleted after they were added. */
  ids: string[];
  /** The gig's note for a song, by song id. */
  notes: Record<string, string>;
  /**
   * The labels of the breaks between a song and the next one, by song id (in stage each shows as a slide). A break
   * before the first song has no song to follow and is left out.
   */
  breaksAfter: Record<string, string[]>;
  /** Each song's title from the songs list, by song id: stage shows it even when the song itself can't load. */
  titles: Record<string, string>;
}

const songs = createStore<string, Song>((id) => api.getSong(id));
const gigs = createStore<string, Gig>((id) => api.getGig(id));

// api.ts reports every change that made copies out of date; forget exactly those. Pages don't clear
// this cache themselves, so a new feature that saves through api.ts can't forget to. (A forgotten
// song or gig may have been deleted, so unlike a list it isn't kept on show.)
onChange((change) => {
  forEachId(change.songs, songs.forget, songs.clear);
  forEachId(change.setlists, gigs.forget, gigs.clear);
});

export function loadSong(id: string): Promise<Song> {
  return songs.load(id);
}

/** The song, if it has arrived, even when it is old: loadSong then fetches a newer one. */
export function peekSong(id: string): Song | undefined {
  return songs.peek(id);
}

/** The song's row in the Songs list, if this phone has that, however old: all but its sheet. */
export function peekSongRow(id: string): SongSummary | undefined {
  return peekList("songs")?.find((s) => s.id === id);
}

/**
 * Brings a song to this phone ahead of time, unless its copy is as new as the songs list says the song is, however long
 * ago it was fetched. Resolves whether the song is here; never fails.
 */
export async function prefetchSong(id: string): Promise<boolean> {
  const have = peekSong(id);
  const listed = peekSongRow(id);
  if (have && !(listed && isOlder(have, listed))) return true;
  return songs.refresh(id).then(
    () => true,
    () => !!have,
  );
}

/** Keeps the song a save sent back, and puts it in the Songs list too. */
export function rememberSong(song: Song): void {
  songs.remember(song.id, song);
  changeList("songs", (rows) => withRowIfThere(rows, toSongSummary(song)));
}

export function loadGig(id: string): Promise<Gig> {
  return gigs.load(id);
}

/**
 * The gig, if this phone has it, even when it is old: opened before, or else its row in the Gigs list (the same
 * gig, from the same server read). loadGig then fetches a newer one.
 */
export function peekGig(id: string): Gig | undefined {
  return gigs.peek(id) ?? peekList("gigs")?.find((g) => g.id === id);
}

/** Keeps the gig a save sent back, and puts it in the Gigs list too. */
export function rememberGig(gig: Gig): void {
  gigs.remember(gig.id, gig);
  changeList("gigs", (rows) => withRowIfThere(rows, gig));
}

/** Songs a gig named that a songs list asked for since didn't have: gone, so there is no use asking for them again. */
const notInList = new Set<string>();

/**
 * The gig and the songs list to show it with. The two are saved apart, so the gig can hold a song a bandmate added
 * after this phone last loaded the list (the server has already taken deleted songs out): then the list is asked for
 * again (once), or the song would be missing from the setlist and from stage. The list is the newest on this phone by
 * the time both are here: another may have arrived while the gig was loading.
 */
export async function loadGigAndSongs(gigId: string): Promise<[Gig, SongSummary[]]> {
  const before = peekList("songs");
  const [gig, all] = await Promise.all([loadGig(gigId), loadList("songs")]);
  const unknownIn = (list: SongSummary[]) => {
    const known = new Set(list.map((s) => s.id));
    return songIdsOf(setlistOf(gig)).filter((id) => !known.has(id) && !notInList.has(id));
  };
  let list = all;
  // Only a list from before can be behind: one that has just arrived is as new as the gig.
  if (all === before && unknownIn(all).length > 0) {
    try {
      list = await refreshList("songs");
    } catch {
      return [gig, peekList("songs") ?? all];
    }
  }
  for (const id of unknownIn(list)) notInList.add(id);
  return [gig, peekList("songs") ?? list];
}

/** The gig's songs in order (and their notes), skipping songs deleted after they were added. */
export async function loadSetlist(gigId: string): Promise<LoadedSetlist> {
  return setlistFrom(...(await loadGigAndSongs(gigId)));
}

/** What loadGigAndSongs last brought, however old; undefined if either is missing: the setlist would look empty. */
export function peekGigAndSongs(gigId: string): [Gig, SongSummary[]] | undefined {
  const gig = peekGig(gigId);
  const all = peekList("songs");
  return gig && all ? [gig, all] : undefined;
}

/**
 * The setlist from the gig and songs list already on this phone, however old; undefined if either is missing.
 * Moving between a gig's songs shows this at once, so the bar never empties while loadSetlist asks again.
 */
export function peekSetlist(gigId: string): LoadedSetlist | undefined {
  const seen = peekGigAndSongs(gigId);
  return seen && setlistFrom(...seen);
}

function setlistFrom(gig: Gig, all: SongSummary[]): LoadedSetlist {
  const titleOf = new Map(all.map((s) => [s.id, s.title]));
  const ids: string[] = [];
  const titles: Record<string, string> = {};
  const notes: Record<string, string> = {};
  // setlistOf also reads gigs cached before breaks and notes existed (songIds only).
  const breaksAfter: Record<string, string[]> = {};
  for (const item of setlistOf(gig)) {
    if (item.type === "break") {
      const last = ids[ids.length - 1];
      if (last) (breaksAfter[last] ??= []).push(item.label);
      continue;
    }
    const title = titleOf.get(item.songId);
    if (title === undefined) continue;
    ids.push(item.songId);
    titles[item.songId] = title;
    if (item.note) notes[item.songId] = item.note;
  }
  return { ids, notes, breaksAfter, titles };
}

export function clearSongCache(): void {
  songs.clear();
  gigs.clear();
  notInList.clear();
}
