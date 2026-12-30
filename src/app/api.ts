import type { CalendarEvent, Category, CategoryInput, EventInput, NewEvents } from "../shared/calendar";
import type { HqDetails, InviteView, Me, Role } from "../shared/hq";
import type { PlaylistResult, PlaylistTrack } from "../shared/playlist";
import type { Gig, GigInput, NewGigInput, ImportedSong, Song, SongInput, SongSummary, Track } from "../shared/types";
import type { VideoLookup } from "../shared/youtube";
import { coverUrl } from "./cover";
import { addressIn, hqAddress } from "./hq";

export class ApiError extends Error {
  status: number;
  /** On a 409 (someone else saved first): the record as it is stored now. */
  current?: unknown;
  /** The server's own word for what went wrong ("login", "not-member"), for the ones a screen acts on. */
  code?: string;
  /** What else the server said about it: when a deleted HQ goes for good, say. */
  details?: Record<string, unknown>;
  constructor(status: number, message: string, current?: unknown, more: { code?: string; details?: Record<string, unknown> } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.current = current;
    this.code = more.code;
    this.details = more.details;
  }
}

/** The stored record from a 409, i.e. someone else changed it since this page loaded it; else null. */
export function conflictOf<T>(e: unknown): T | null {
  return e instanceof ApiError && e.status === 409 && e.current ? (e.current as T) : null;
}

/** What to tell the user when something failed: the server's reason, else `fallback`. */
export function messageOf(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

/** The site was reached and has no such record. */
export function saysNotFound(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

/** The one answer that logs a phone out. Any other failure, another 401 included, says nothing about who is logged in. */
export function saysLoggedOut(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401 && e.code === "login";
}

/** An answer that says this person is out: of the site, or of one HQ. */
export type AccessLost =
  | { why: "login" }
  | { why: "not-member"; hqId: string }
  | { why: "deleted"; hqId: string; until: string; canRestore: boolean };

const accessListeners = new Set<(lost: AccessLost) => void>();

/** Tells `fn` of every answer that says access is lost, besides the error its caller gets. Returns a function that stops it. */
export function onAccessLost(fn: (lost: AccessLost) => void): () => void {
  accessListeners.add(fn);
  return () => accessListeners.delete(fn);
}

/**
 * What a refusal says about access, by its status and code together: a role that isn't enough is a 403 too, and an ended
 * invite a 410. The HQ is the one asked for, which need not be the open one. The offline worker has the same rule for its
 * copies (copiesToForget in src/sw/strategy.ts).
 */
function accessLost(path: string, error: ApiError): AccessLost | null {
  const { status, code, details } = error;
  if (saysLoggedOut(error)) return { why: "login" };
  const asked = /^\/api\/hq\/([^/]+)/.exec(path);
  if (!asked) return null;
  const hqId = decodeURIComponent(asked[1]);
  if (status === 403 && code === "not-member") return { why: "not-member", hqId };
  if (status === 410 && code === "deleted") {
    return { why: "deleted", hqId, until: String(details?.until ?? ""), canRestore: details?.canRestore === true };
  }
  return null;
}

async function errorOf(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null);
  const { message, current, code, ...details } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  return new ApiError(
    res.status,
    typeof message === "string" ? message : `Something went wrong (${res.status})`,
    typeof current === "object" ? current : undefined,
    { code: typeof code === "string" ? code : undefined, details },
  );
}

/** One listener that fails must not keep the others, or the caller, from knowing. */
function tell(listener: (lost: AccessLost) => void, lost: AccessLost): void {
  try {
    listener(lost);
  } catch (error) {
    console.error(error);
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  if (!res.ok) {
    const error = await errorOf(res);
    const lost = accessLost(path, error);
    if (lost) for (const l of accessListeners) tell(l, lost);
    throw error;
  }
  return res;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>;
}

/** For an answer with nothing in it. */
async function done(path: string, init?: RequestInit): Promise<void> {
  await request(path, init);
}

// The same for band data: `path` is within the open HQ. Async, so that having none open fails like any other request.
const hqRequest = async (path: string, init?: RequestInit) => request(hqAddress(path), init);
const hqJson = async <T>(path: string, init?: RequestInit) => json<T>(hqAddress(path), init);

// Tells the offline service worker to wait for the server rather than answer from its saved
// copy after a timeout. Same value as FRESH_HEADER in src/sw/strategy.ts (not imported, so the
// worker build stays a single file; tests/app/api.test.ts checks they match).
const FRESH_HEADER = "X-Fresh";

function send(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/**
 * What a change on the server made stale: the ids of songs, gigs (their setlists), band recordings, events and
 * categories, or "all". `deleted` names the ones that no longer exist at all.
 */
export interface Change {
  songs?: string[] | "all";
  setlists?: string[] | "all";
  tracks?: string[] | "all";
  events?: string[] | "all";
  categories?: string[] | "all";
  deleted?: { songs?: string[]; gigs?: string[]; tracks?: string[]; events?: string[]; categories?: string[] };
}

const listeners = new Set<(change: Change) => void>();

/**
 * Tells the client-side caches (songCache, listCache) what each change made stale, or showed to be, so pages never
 * have to remember to clear it. Returns a function that stops listening.
 */
export function onChange(listener: (change: Change) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What is stale once a record no longer exists, by its kind: whether this phone deleted it or finds it gone. */
const gone = {
  // The server also takes the song out of every setlist.
  song: (id: string): Change => ({ songs: [id], setlists: "all", deleted: { songs: [id] } }),
  gig: (id: string): Change => ({ setlists: [id], deleted: { gigs: [id] } }),
  event: (id: string): Change => ({ events: [id], deleted: { events: [id] } }),
  // Its events moved to another one.
  category: (id: string): Change => ({ categories: [id], events: "all", deleted: { categories: [id] } }),
  // The server also deletes the linked song (whose id isn't known here) and takes it out of setlists.
  track: (id: string): Change => ({ songs: "all", setlists: "all", tracks: [id], deleted: { tracks: [id] } }),
};

const report = (change: Change) => {
  for (const l of listeners) l(change);
};

/** Does `run` and tells the caches. `ifGone` is what to tell them when the record it names turns out not to exist (404). */
async function changing<T>(change: Change | ((result: T) => Change), run: () => Promise<T>, ifGone?: Change): Promise<T> {
  let result: T;
  try {
    result = await run();
  } catch (e) {
    // A conflict means the saved copy is out of date too.
    if (e instanceof ApiError && e.status === 409 && typeof change !== "function") report(change);
    if (ifGone && saysNotFound(e)) report(ifGone);
    throw e;
  }
  report(typeof change === "function" ? change(result) : change);
  return result;
}

const deleting = (change: Change, path: string): Promise<void> =>
  changing(change, async () => void (await hqRequest(path, { method: "DELETE" })), change);

const memberAddress = (hqId: string, personId: string) => addressIn(hqId, `/members/${encodeURIComponent(personId)}`);

/** Where "Continue with Google" leads: a page to open, not a request. `join` is the invite code someone came with. */
export const googleLoginUrl = (join?: string) => `/api/auth/google${join ? `?join=${encodeURIComponent(join)}` : ""}`;

const freshly = (opts?: { fresh?: boolean }): RequestInit | undefined => (opts?.fresh ? { headers: { [FRESH_HEADER]: "1" } } : undefined);

export const api = {
  listSongs: () => hqJson<SongSummary[]>("/songs"),
  getSong: (id: string, opts?: { fresh?: boolean }) =>
    hqJson<Song>(`/songs/${id}`, freshly(opts)),
  createSong: (input: SongInput) =>
    changing((s: Song) => ({ songs: [s.id] }), () => hqJson<Song>("/songs", send("POST", input))),
  // Reusing a song can give it its Spotify link, so saved copies of the songs it returns are stale.
  // `form`: a random id that stays the same when a form sends its tracks again, so that no song is made twice.
  importSongs: (tracks: PlaylistTrack[], form?: string) =>
    changing(
      (songs: Song[]) => ({ songs: songs.map((s) => s.id) }),
      () => hqJson<Song[]>("/songs/batch", send("POST", { tracks, form })),
    ),
  /** `baseVersion`: the `updatedAt` this page loaded. The server refuses (409) if the song changed since. */
  updateSong: (id: string, patch: Partial<SongInput>, baseVersion?: string) =>
    changing({ songs: [id] }, () => hqJson<Song>(`/songs/${id}`, send("PUT", { ...patch, baseVersion })), gone.song(id)),
  deleteSong: (id: string): Promise<void> => deleting(gone.song(id), `/songs/${id}`),

  lookupVideo: (videoId: string) => json<VideoLookup>(`/api/video/${encodeURIComponent(videoId)}`),

  listGigs: () => hqJson<Gig[]>("/gigs"),
  getGig: (id: string) => hqJson<Gig>(`/gigs/${id}`),
  createGig: (input: NewGigInput) =>
    changing((g: Gig) => ({ setlists: [g.id] }), () => hqJson<Gig>("/gigs", send("POST", input))),
  /** `baseVersion`: the `updatedAt` this page loaded. The server refuses (409) if the gig changed since. */
  updateGig: (id: string, patch: Partial<GigInput>, baseVersion?: string) =>
    changing({ setlists: [id] }, () => hqJson<Gig>(`/gigs/${id}`, send("PUT", { ...patch, baseVersion })), gone.gig(id)),
  deleteGig: (id: string): Promise<void> => deleting(gone.gig(id), `/gigs/${id}`),

  listEvents: (opts?: { fresh?: boolean }) => hqJson<CalendarEvent[]>("/events", freshly(opts)),
  /** The event, and with `weeks` the same one for that many more weeks: all the events it made. */
  createEvents: (input: NewEvents) =>
    changing((made: CalendarEvent[]) => ({ events: made.map((e) => e.id) }), () => hqJson<CalendarEvent[]>("/events", send("POST", input))),
  /** `baseVersion`: the `updatedAt` this page loaded. The server refuses (409) if the event changed since. */
  updateEvent: (id: string, patch: Partial<EventInput>, baseVersion?: string) =>
    changing({ events: [id] }, () => hqJson<CalendarEvent>(`/events/${id}`, send("PUT", { ...patch, baseVersion })), gone.event(id)),
  deleteEvent: (id: string): Promise<void> => deleting(gone.event(id), `/events/${id}`),

  listCategories: (opts?: { fresh?: boolean }) => hqJson<Category[]>("/categories", freshly(opts)),
  createCategory: (input: CategoryInput) =>
    changing((c: Category) => ({ categories: [c.id] }), () => hqJson<Category>("/categories", send("POST", input))),
  updateCategory: (id: string, patch: Partial<CategoryInput>, baseVersion?: string) =>
    changing({ categories: [id] }, () => hqJson<Category>(`/categories/${id}`, send("PUT", { ...patch, baseVersion })), gone.category(id)),
  /** Its events move to the category `moveTo`; the server refuses when events use it and none is given. */
  deleteCategory: (id: string, moveTo?: string): Promise<void> =>
    deleting(gone.category(id), `/categories/${id}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ""}`),
  /**
   * Stores a (shrunk) cover photo and resolves its id, for a gig save's `cover`. Upload it again for each save:
   * the server deletes a photo whose save failed. For the band photo of an HQ that need not be open: `hqId`.
   */
  uploadCover: async (photo: Blob, hqId?: string): Promise<string> =>
    (
      await json<{ id: string }>(hqId ? addressIn(hqId, "/covers") : hqAddress("/covers"), {
        method: "POST",
        headers: { "Content-Type": photo.type || "application/octet-stream" },
        body: photo,
      })
    ).id,
  /** Loads a cover photo, so the offline service worker keeps a copy. */
  getCover: async (id: string): Promise<void> => {
    await (await request(coverUrl(id))).blob();
  },

  listTracks: () => hqJson<Track[]>("/tracks"),
  getTrack: (id: string) => hqJson<Track>(`/tracks/${id}`),
  // May make the band recording its own song, and records the song on the band recording.
  linkTrackSong: (id: string) =>
    changing(
      (s: Song) => ({ songs: [s.id], tracks: [id] }),
      () => hqJson<Song>(`/tracks/${id}/song`, { method: "POST" }),
      gone.track(id),
    ),
  createTrack: (title: string, size: number) =>
    changing((t: Track) => ({ tracks: [t.id] }), () => hqJson<Track>("/tracks", send("POST", { title, size }))),
  // The server renames the linked song too.
  updateTrack: (id: string, title: string) =>
    changing(
      (t: Track) => ({ songs: t.songId ? [t.songId] : [], tracks: [id] }),
      () => hqJson<Track>(`/tracks/${id}`, send("PUT", { title })),
      gone.track(id),
    ),
  // Each part changes the band recording's upload progress in the Original Songs list.
  putTrackPart: (id: string, n: number, bytes: Blob | ArrayBuffer): Promise<void> =>
    changing({ tracks: [id] }, async () => {
      await hqRequest(`/tracks/${id}/parts/${n}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
      });
    }, gone.track(id)),
  getTrackPart: async (id: string, n: number): Promise<ArrayBuffer> =>
    (await hqRequest(`/tracks/${id}/parts/${n}`)).arrayBuffer(),
  deleteTrack: (id: string): Promise<void> => deleting(gone.track(id), `/tracks/${id}`),

  importSong: (url: string) => json<ImportedSong>("/api/import", send("POST", { url })),
  readPlaylist: (url: string) => json<PlaylistResult>("/api/playlist", send("POST", { url })),

  me: () => json<Me>("/api/me"),
  saveMe: (displayName: string) => json<Me>("/api/me", send("PUT", { displayName })),
  /** Refused (409, "owner") while this person owns an HQ. */
  deleteMe: () => done("/api/me", { method: "DELETE" }),

  /** `join` is the invite code someone came with: the link in the email brings them back to it. */
  auth: {
    signup: (input: { email: string; password: string; displayName: string; join?: string }) => done("/api/auth/signup", send("POST", input)),
    login: (email: string, password: string) => done("/api/auth/login", send("POST", { email, password })),
    /** `tokenHash` is from the link in the email, as in `reset`. */
    confirm: (tokenHash: string, password: string) => done("/api/auth/confirm", send("POST", { tokenHash, password })),
    resend: (email: string, join?: string) => done("/api/auth/resend", send("POST", { email, join })),
    forgot: (email: string) => done("/api/auth/forgot", send("POST", { email })),
    reset: (tokenHash: string, password: string) => done("/api/auth/reset", send("POST", { tokenHash, password })),
    logout: () => done("/api/auth/logout", { method: "POST" }),
  },

  hq: {
    create: (name: string) => json<HqDetails>("/api/hq", send("POST", { name })),
    get: (id: string) => json<HqDetails>(addressIn(id, "")),
    /** Resolves when that HQ, which need not be the open one, has the gig or song; fails (404) when it doesn't. */
    has: (id: string, kind: "gigs" | "songs", recordId: string) => done(addressIn(id, `/${kind}/${encodeURIComponent(recordId)}`)),
    /** `cover` is an uploaded photo's id, or "" to remove the band's photo. */
    update: (id: string, patch: { name?: string; cover?: string }) => json<HqDetails>(addressIn(id, ""), send("PUT", patch)),
    /** `name` is the HQ's name, typed to confirm. */
    delete: (id: string, name: string) => done(addressIn(id, ""), send("DELETE", { name })),
    restore: (id: string) => json<HqDetails>(addressIn(id, "/restore"), { method: "POST" }),
    leave: (id: string) => done(addressIn(id, "/leave"), { method: "POST" }),
    makeOwner: (id: string, personId: string) => json<HqDetails>(addressIn(id, "/owner"), send("POST", { personId })),
    newInvite: (id: string) => json<HqDetails>(addressIn(id, "/invite"), { method: "POST" }),
    endInvite: (id: string) => json<HqDetails>(addressIn(id, "/invite"), { method: "DELETE" }),
    setRole: (id: string, personId: string, role: Exclude<Role, "owner">) => json<HqDetails>(memberAddress(id, personId), send("PUT", { role })),
    removeMember: (id: string, personId: string) => json<HqDetails>(memberAddress(id, personId), { method: "DELETE" }),
  },

  invites: {
    get: (code: string) => json<InviteView>(`/api/invites/${encodeURIComponent(code)}`),
    join: (code: string) => json<HqDetails>(`/api/invites/${encodeURIComponent(code)}/join`, { method: "POST" }),
  },
};
