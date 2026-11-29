import type { PlaylistResult, PlaylistTrack } from "../shared/playlist";
import type { MetroAnswer, MetroChange } from "../shared/metronome";
import type { Gig, GigInput, ImportedSong, Song, SongInput, SongSummary, Track } from "../shared/types";
import type { VideoLookup } from "../shared/youtube";
import { coverUrl } from "./cover";

export class ApiError extends Error {
  status: number;
  /** On a 409 (someone else saved first): the record as it is stored now. */
  current?: unknown;
  constructor(status: number, message: string, current?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.current = current;
  }
}

/** The stored record from a 409, i.e. someone else changed it since this page loaded it; else null. */
export function conflictOf<T>(e: unknown): T | null {
  return e instanceof ApiError && e.status === 409 && e.current ? (e.current as T) : null;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  if (!res.ok) {
    let message = `Something went wrong (${res.status})`;
    let current: unknown;
    try {
      const body = await res.json();
      if (body && typeof body.message === "string") message = body.message;
      if (body && typeof body.current === "object") current = body.current;
    } catch {
      /* keep default message */
    }
    throw new ApiError(res.status, message, current);
  }
  return res;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>;
}

/**
 * How long a synced-metronome call (METRONOME_TIMEOUT_MS) or a server-clock call (TIME_TIMEOUT_MS) waits for its
 * answer: a request that never answers must not freeze a phone (H22).
 */
export const METRONOME_TIMEOUT_MS = 2500;
export const TIME_TIMEOUT_MS = 2000;

/** As json, but gives up after `timeoutMs` with an ApiError (status 0), as if the server couldn't be reached. */
async function jsonWithin<T>(timeoutMs: number, path: string, init?: RequestInit): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    return await json<T>(path, { ...init, signal: ac.signal });
  } catch (e) {
    if (ac.signal.aborted) throw new ApiError(0, "The server didn't answer in time. Check your connection.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Tells the offline service worker to wait for the server rather than answer from its saved
// copy after a timeout. Same value as FRESH_HEADER in src/sw/strategy.ts (not imported, so the
// worker build stays a single file; tests/app/api.test.ts checks they match).
const FRESH_HEADER = "X-Fresh";

function send(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/**
 * What a change on the server made stale: song ids, gig ids (their setlists) and band recording
 * ids, or "all". `deleted` names the ones that no longer exist at all.
 */
export interface Change {
  songs?: string[] | "all";
  setlists?: string[] | "all";
  tracks?: string[] | "all";
  deleted?: { songs?: string[]; gigs?: string[]; tracks?: string[] };
}

const listeners = new Set<(change: Change) => void>();

/**
 * Tells the client-side caches (songCache, listCache) what each successful change made stale, so pages never
 * have to remember to clear it. Returns a function that stops listening.
 */
export function onChange(listener: (change: Change) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Runs a change and then tells the listeners what it touched. */
async function changing<T>(change: Change | ((result: T) => Change), run: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await run();
  } catch (e) {
    // A conflict means the saved copy is out of date too.
    if (e instanceof ApiError && e.status === 409 && typeof change !== "function") {
      for (const l of listeners) l(change);
    }
    throw e;
  }
  const touched = typeof change === "function" ? change(result) : change;
  for (const l of listeners) l(touched);
  return result;
}

export const api = {
  listSongs: () => json<SongSummary[]>("/api/songs"),
  getSong: (id: string, opts?: { fresh?: boolean }) =>
    json<Song>(`/api/songs/${id}`, opts?.fresh ? { headers: { [FRESH_HEADER]: "1" } } : undefined),
  createSong: (input: SongInput) =>
    changing((s: Song) => ({ songs: [s.id] }), () => json<Song>("/api/songs", send("POST", input))),
  // Reusing a song can give it its Spotify link, so saved copies of the songs it returns are stale.
  importSongs: (tracks: PlaylistTrack[]) =>
    changing(
      (songs: Song[]) => ({ songs: songs.map((s) => s.id) }),
      () => json<Song[]>("/api/songs/batch", send("POST", { tracks })),
    ),
  /** `baseVersion`: the `updatedAt` this page loaded. The server refuses (409) if the song changed since. */
  updateSong: (id: string, patch: Partial<SongInput>, baseVersion?: string) =>
    changing({ songs: [id] }, () => json<Song>(`/api/songs/${id}`, send("PUT", { ...patch, baseVersion }))),
  // The server also takes the song out of every setlist.
  deleteSong: (id: string): Promise<void> =>
    changing({ songs: [id], setlists: "all", deleted: { songs: [id] } }, async () => {
      await request(`/api/songs/${id}`, { method: "DELETE" });
    }),

  /** What YouTube says about a reference video: its title, and whether it plays in the page. */
  lookupVideo: (videoId: string) => json<VideoLookup>(`/api/video/${encodeURIComponent(videoId)}`),

  listGigs: () => json<Gig[]>("/api/gigs"),
  getGig: (id: string) => json<Gig>(`/api/gigs/${id}`),
  createGig: (input: GigInput) =>
    changing((g: Gig) => ({ setlists: [g.id] }), () => json<Gig>("/api/gigs", send("POST", input))),
  /** `baseVersion`: the `updatedAt` this page loaded. The server refuses (409) if the gig changed since. */
  updateGig: (id: string, patch: Partial<GigInput>, baseVersion?: string) =>
    changing({ setlists: [id] }, () => json<Gig>(`/api/gigs/${id}`, send("PUT", { ...patch, baseVersion }))),
  deleteGig: (id: string): Promise<void> =>
    changing({ setlists: [id], deleted: { gigs: [id] } }, async () => {
      await request(`/api/gigs/${id}`, { method: "DELETE" });
    }),
  /**
   * Stores a (shrunk) cover photo and resolves its id, for a gig save's `cover`. Upload it again for each save:
   * the server deletes a photo whose save failed.
   */
  uploadCover: async (photo: Blob): Promise<string> =>
    (
      await json<{ id: string }>("/api/covers", {
        method: "POST",
        headers: { "Content-Type": photo.type || "application/octet-stream" },
        body: photo,
      })
    ).id,
  /** Loads a cover photo, so the offline service worker keeps a copy. */
  getCover: async (id: string): Promise<void> => {
    await (await request(coverUrl(id))).blob();
  },

  listTracks: () => json<Track[]>("/api/tracks"),
  getTrack: (id: string) => json<Track>(`/api/tracks/${id}`),
  // May make the band recording its own song, and records the song on the band recording.
  linkTrackSong: (id: string) =>
    changing(
      (s: Song) => ({ songs: [s.id], tracks: [id] }),
      () => json<Song>(`/api/tracks/${id}/song`, { method: "POST" }),
    ),
  createTrack: (title: string, size: number) =>
    changing((t: Track) => ({ tracks: [t.id] }), () => json<Track>("/api/tracks", send("POST", { title, size }))),
  // The server renames the linked song too.
  updateTrack: (id: string, title: string) =>
    changing(
      (t: Track) => ({ songs: t.songId ? [t.songId] : [], tracks: [id] }),
      () => json<Track>(`/api/tracks/${id}`, send("PUT", { title })),
    ),
  // Each part changes the band recording's upload progress in the Original Songs list.
  putTrackPart: (id: string, n: number, bytes: Blob | ArrayBuffer): Promise<void> =>
    changing({ tracks: [id] }, async () => {
      await request(`/api/tracks/${id}/parts/${n}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
      });
    }),
  getTrackPart: async (id: string, n: number): Promise<ArrayBuffer> =>
    (await request(`/api/tracks/${id}/parts/${n}`)).arrayBuffer(),
  // The server also deletes the linked song (whose id isn't known here) and takes it out of setlists.
  deleteTrack: (id: string): Promise<void> =>
    changing({ songs: "all", setlists: "all", tracks: [id], deleted: { tracks: [id] } }, async () => {
      await request(`/api/tracks/${id}`, { method: "DELETE" });
    }),

  /** The server's clock (ms), for the synced metronome. */
  getTime: () => jsonWithin<{ now: number }>(TIME_TIMEOUT_MS, "/api/time", { cache: "no-store" }),
  /**
   * The song's shared metronome (null when nobody has started one), and the server's time when it answered.
   * `seen`: a joined phone's check, which tells the server the session is still in use.
   */
  getMetronome: (songId: string, seen = false) =>
    jsonWithin<MetroAnswer>(METRONOME_TIMEOUT_MS, `/api/metronome/${encodeURIComponent(songId)}${seen ? "?seen=1" : ""}`, {
      cache: "no-store",
    }),
  /**
   * Starts, changes or stops the song's metronome for everyone; the server picks when it takes effect. Answers
   * like getMetronome.
   */
  putMetronome: (songId: string, change: MetroChange) =>
    jsonWithin<MetroAnswer>(METRONOME_TIMEOUT_MS, `/api/metronome/${encodeURIComponent(songId)}`, send("PUT", change)),

  importSong: (url: string) => json<ImportedSong>("/api/import", send("POST", { url })),
  readPlaylist: (url: string) => json<PlaylistResult>("/api/playlist", send("POST", { url })),
};
