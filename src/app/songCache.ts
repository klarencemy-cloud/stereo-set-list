import { api, onChange } from "./api";
import { setlistOf } from "../shared/setlist";
import type { Gig, Song } from "../shared/types";

/**
 * Cached songs, gigs and setlists are refetched after this long, so other band members' edits show up.
 * Until the new copy arrives the old one is still shown (peekSong, peekGig), so coming back to a page
 * never shows a loading screen just because time passed.
 */
export const CACHE_TTL_MS = 60_000;

interface Entry<T> {
  at: number;
  promise: Promise<T>;
  /** The last copy that arrived: this load's, or while it is on its way, the one before. */
  value?: T;
}

export interface LoadedSetlist {
  /** Song ids in setlist order, skipping songs deleted after they were added. */
  ids: string[];
  /** The gig's note for a song, by song id. */
  notes: Record<string, string>;
}

const songs = new Map<string, Entry<Song>>();
const gigs = new Map<string, Entry<Gig>>();
const setlists = new Map<string, Entry<LoadedSetlist>>();

// api.ts reports every successful change; forget exactly what it made stale. Pages don't clear
// this cache themselves, so a new feature that saves through api.ts can't forget to.
onChange((change) => {
  forget(songs, change.songs);
  forget(gigs, change.setlists);
  forget(setlists, change.setlists);
});

function forget<T>(map: Map<string, Entry<T>>, keys: string[] | "all" | undefined) {
  if (keys === "all") map.clear();
  else for (const k of keys ?? []) map.delete(k);
}

function fresh<T>(entry: Entry<T> | undefined): boolean {
  return !!entry && Date.now() - entry.at <= CACHE_TTL_MS;
}

function load<T>(map: Map<string, Entry<T>>, key: string, fetch: () => Promise<T>): Promise<T> {
  const existing = map.get(key);
  if (existing && fresh(existing)) return existing.promise;
  const entry: Entry<T> = { at: Date.now(), promise: fetch(), value: existing?.value };
  entry.promise.then(
    (value) => {
      entry.value = value;
    },
    () => {
      // A failed load must not stick: the next call tries again. An older copy stays on show.
      if (map.get(key) !== entry) return;
      if (existing?.value !== undefined) map.set(key, existing);
      else map.delete(key);
    },
  );
  map.set(key, entry);
  return entry.promise;
}

export function loadSong(id: string): Promise<Song> {
  return load(songs, id, () => api.getSong(id));
}

/** The song, if it has arrived, even when it is old: loadSong then fetches a newer one. */
export function peekSong(id: string): Song | undefined {
  return songs.get(id)?.value;
}

export function prefetchSong(id: string): void {
  loadSong(id).catch(() => {});
}

export function rememberSong(song: Song): void {
  songs.set(song.id, { at: Date.now(), promise: Promise.resolve(song), value: song });
}

export function loadGig(id: string): Promise<Gig> {
  return load(gigs, id, () => api.getGig(id));
}

/** The gig, if it has arrived, even when it is old: loadGig then fetches a newer one. */
export function peekGig(id: string): Gig | undefined {
  return gigs.get(id)?.value;
}

export function rememberGig(gig: Gig): void {
  gigs.set(gig.id, { at: Date.now(), promise: Promise.resolve(gig), value: gig });
}

/** The gig's songs in order (and their notes), skipping songs deleted after they were added. */
export function loadSetlist(gigId: string): Promise<LoadedSetlist> {
  return load(setlists, gigId, async () => {
    const [gig, all] = await Promise.all([api.getGig(gigId), api.listSongs()]);
    const exists = new Set(all.map((s) => s.id));
    const ids: string[] = [];
    const notes: Record<string, string> = {};
    // setlistOf also reads gigs cached before breaks and notes existed (songIds only).
    for (const item of setlistOf(gig)) {
      if (item.type !== "song" || !exists.has(item.songId)) continue;
      ids.push(item.songId);
      if (item.note) notes[item.songId] = item.note;
    }
    return { ids, notes };
  });
}

export function clearSongCache(): void {
  songs.clear();
  gigs.clear();
  setlists.clear();
}
