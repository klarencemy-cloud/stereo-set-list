import { CHUNK_SIZE, COULD_NOT_READ_PHOTO, MAX_AUDIO_BYTES, MAX_COVER_BYTES, MAX_REFERENCE_VIDEOS } from "../../../src/shared/types";
import type { BaseVersion, Gig, GigInput, ReferenceVideo, SetlistItem, Song, SongInput, SongSummary, Track } from "../../../src/shared/types";
import { fromSongIds, setlistOf, songIdsOf } from "../../../src/shared/setlist";
import { toSongSummary } from "../../../src/shared/song";
import { isValidKey } from "../../../src/shared/transpose";
import { applyChange, BEATS_PER_BAR, MAX_BPM, MIN_BPM, type MetroChange, type MetroGrid, type MetroSession } from "../../../src/shared/metronome";
import { songMatchKey, songsByMatchKey, uniqueTracks, type PlaylistTrack } from "../../../src/shared/playlist";
import { isSpotifyTrackId } from "../../../src/shared/spotify";
import { isYoutubeVideoId, MAX_START } from "../../../src/shared/youtube";
import type { KV } from "./kv";
import { fetchSpotifyCover, isSpotifyImageUrl } from "./spotify";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

/**
 * A start "only if stopped" that found the session already running: nothing was written, and `current` is the
 * running session, left as it is.
 */
export class StartNotApplied extends Error {
  current: MetroSession;
  constructor(current: MetroSession) {
    super("The metronome is already playing.");
    this.name = "StartNotApplied";
    this.current = current;
  }
}

/** The record changed since the client loaded it. `current` is what is stored now. */
export class ConflictError extends Error {
  current: unknown;
  constructor(message: string, current: unknown) {
    super(message);
    this.name = "ConflictError";
    this.current = current;
  }
}

export const LIMITS = {
  title: 200,
  artist: 200,
  sourceUrl: 500,
  content: 100_000,
  gigName: 200,
  gigSongs: 100,
  setlistItems: 150,
  note: 200,
  breakLabel: 100,
  videoTitle: 200,
  /** A synced metronome's leader: a device id. */
  metroLeader: 64,
} as const;

const SONG_FIELDS = [
  "title", "artist", "sourceUrl", "originalKey", "bandKey", "capo", "content", "bpm", "beatsPerBar", "spotifyTrackId",
  "referenceVideos",
] as const;
/** Song fields an older client may leave out of a create, and what they are stored as (unknown). */
const OPTIONAL_SONG_FIELDS: Partial<Record<(typeof SONG_FIELDS)[number], unknown>> = {
  bpm: null,
  beatsPerBar: null,
  spotifyTrackId: "",
  referenceVideos: [],
};

function checkReferenceVideos(v: unknown): ReferenceVideo[] {
  if (!Array.isArray(v)) throw new ValidationError("referenceVideos must be a list");
  if (v.length > MAX_REFERENCE_VIDEOS) {
    throw new ValidationError(`a song can have at most ${MAX_REFERENCE_VIDEOS} reference videos`);
  }
  const seen = new Set<string>();
  return v.map((raw) => {
    if (!raw || typeof raw !== "object") throw new ValidationError("each reference video needs a video id");
    const { videoId, start, title } = raw as Record<string, unknown>;
    // The client turns a pasted link into the id and start time.
    if (!isYoutubeVideoId(videoId)) throw new ValidationError("videoId must be a YouTube video id");
    if (seen.has(videoId)) throw new ValidationError("That video has already been added");
    seen.add(videoId);
    if (typeof start !== "number" || !Number.isInteger(start) || start < 0 || start > MAX_START) {
      throw new ValidationError("start must be a whole number of seconds");
    }
    return { videoId, start, title: checkString("video title", title, LIMITS.videoTitle).trim() };
  });
}

function checkString(field: string, v: unknown, max: number): string {
  if (typeof v !== "string") throw new ValidationError(`${field} must be text`);
  if (v.length > max) throw new ValidationError(`${field} is too long (max ${max} characters)`);
  return v;
}

function checkSongField(field: (typeof SONG_FIELDS)[number], v: unknown): unknown {
  switch (field) {
    case "title":
      if (typeof v === "string" && !v.trim()) throw new ValidationError("title is required");
      return checkString(field, v, LIMITS.title);
    case "artist":
      return checkString(field, v, LIMITS.artist);
    case "content":
      return checkString(field, v, LIMITS.content);
    case "sourceUrl":
      return v === null ? null : checkString(field, v, LIMITS.sourceUrl);
    case "originalKey":
    case "bandKey":
      // "" means "no key yet"; withKeys decides whether the song may have no key.
      if (typeof v !== "string" || (v !== "" && !isValidKey(v))) {
        throw new ValidationError(`${field} must be a key like C, F#m or Bb`);
      }
      return v;
    case "capo":
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 12) {
        throw new ValidationError("capo must be a whole number from 0 to 12");
      }
      return v;
    case "bpm":
      if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < MIN_BPM || v > MAX_BPM)) {
        throw new ValidationError(`bpm must be empty or a whole number from ${MIN_BPM} to ${MAX_BPM}`);
      }
      return v;
    case "beatsPerBar":
      if (v !== null && !(BEATS_PER_BAR as readonly unknown[]).includes(v)) {
        throw new ValidationError(`beatsPerBar must be empty or a whole number from ${BEATS_PER_BAR[0]} to ${BEATS_PER_BAR[BEATS_PER_BAR.length - 1]}`);
      }
      return v;
    case "spotifyTrackId":
      // The client turns a pasted link into the id; "" means no original recording yet.
      if (v !== "" && !isSpotifyTrackId(v)) throw new ValidationError("spotifyTrackId must be empty or a Spotify track id");
      return v;
    case "referenceVideos":
      return checkReferenceVideos(v);
  }
}

/** Copies only known song fields, validating each. With `partial`, missing fields are skipped. */
function cleanSong(input: unknown, partial: boolean): Partial<SongInput> {
  const src = (input ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const f of SONG_FIELDS) {
    if (!(f in src)) {
      if (partial) continue;
      if (f in OPTIONAL_SONG_FIELDS) {
        out[f] = OPTIONAL_SONG_FIELDS[f];
        continue;
      }
      throw new ValidationError(`${f} is required`);
    }
    out[f] = checkSongField(f, src[f]);
  }
  return out as Partial<SongInput>;
}

/**
 * Makes the two keys agree. A song may have no key yet (an original nobody has worked out, or a
 * song imported from a playlist before its chords); then the band key is empty too. A song that
 * gets a key but no band key starts in its original key.
 */
function withKeys<T extends Pick<Song, "originalKey" | "bandKey">>(song: T): T {
  if (song.originalKey === "") return { ...song, bandKey: "" };
  return song.bandKey === "" ? { ...song, bandKey: song.originalKey } : song;
}

function checkSongIds(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) {
    throw new ValidationError("songIds must be a list of song ids");
  }
  if (v.length > LIMITS.gigSongs) throw new ValidationError(`a setlist can hold at most ${LIMITS.gigSongs} songs`);
  return [...v];
}

function checkSetlist(v: unknown): SetlistItem[] {
  if (!Array.isArray(v)) throw new ValidationError("setlist must be a list");
  if (v.length > LIMITS.setlistItems) {
    throw new ValidationError(`a setlist can hold at most ${LIMITS.setlistItems} items`);
  }
  const out: SetlistItem[] = [];
  const songIds = new Set<string>();
  const breakIds = new Set<string>();
  for (const raw of v) {
    if (typeof raw !== "object" || raw === null) throw new ValidationError("setlist items must be songs or breaks");
    const item = raw as Record<string, unknown>;
    if (item.type === "song") {
      if (typeof item.songId !== "string" || !item.songId) throw new ValidationError("songId must be a song id");
      if (songIds.has(item.songId)) throw new ValidationError("a song can only be in the setlist once");
      songIds.add(item.songId);
      if (songIds.size > LIMITS.gigSongs) {
        throw new ValidationError(`a setlist can hold at most ${LIMITS.gigSongs} songs`);
      }
      const clean: SetlistItem = { type: "song", songId: item.songId };
      if (item.note !== undefined && item.note !== null) {
        const note = checkString("note", item.note, LIMITS.note).trim();
        if (note) clean.note = note;
      }
      out.push(clean);
    } else if (item.type === "break") {
      if (typeof item.id !== "string" || !item.id) throw new ValidationError("break id must be text");
      if (breakIds.has(item.id)) throw new ValidationError("break ids must be unique");
      breakIds.add(item.id);
      if (typeof item.label === "string" && !item.label.trim()) throw new ValidationError("break label is required");
      const label = checkString("break label", item.label, LIMITS.breakLabel).trim();
      out.push({ type: "break", id: item.id, label });
    } else {
      throw new ValidationError("setlist items must be songs or breaks");
    }
  }
  return out;
}

function checkGigField(field: "name" | "date", v: unknown): string {
  switch (field) {
    case "name":
      if (typeof v === "string" && !v.trim()) throw new ValidationError("name is required");
      return checkString(field, v, LIMITS.gigName);
    case "date":
      if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        throw new ValidationError("date must be YYYY-MM-DD");
      }
      return v;
  }
}

/** Gig cover photos are stored under random ids, so a cover id is also a safe storage key. */
const COVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COVERS = "covers/";
const coverKey = (id: string) => `${COVERS}${id}`;

/** A new cover id: random, but starting with the time it was made (a version 7 UUID), so its age is known. */
function newCoverId(): string {
  const time = Date.now().toString(16).padStart(12, "0");
  const rand = crypto.randomUUID();
  return `${time.slice(0, 8)}-${time.slice(8)}-7${rand.slice(15, 18)}-${rand.slice(19, 23)}-${rand.slice(24)}`;
}

/** When a cover photo was stored (ms), from its id; null for an id that doesn't say. */
function storedAt(id: string): number | null {
  return COVER_ID.test(id) && id[14] === "7" ? parseInt(id.slice(0, 8) + id.slice(9, 13), 16) : null;
}

/** How long an uploaded photo no gig uses is kept: long enough for any save that is still on its way. */
const UNUSED_COVER_MS = 24 * 60 * 60 * 1000;

/**
 * The cover photo a gig ends up with: the one a save sets ("" removes it), else the one it has, else the playlist
 * cover. An added photo always wins; the playlist cover only fills a gig that would have none.
 */
function coverAfter(clean: Partial<GigInput>, current: string | undefined, playlist?: string): string {
  return clean.cover ?? (current || playlist || "");
}

/** The Spotify playlist cover a save offers, checked; undefined when it offers none. */
function checkSpotifyCover(input: unknown): string | undefined {
  const url = ((input ?? {}) as Record<string, unknown>).spotifyCover;
  if (url === undefined || url === null || url === "") return undefined;
  if (!isSpotifyImageUrl(url)) throw new ValidationError("spotifyCover must be a picture on Spotify's own servers");
  return url;
}

function checkCover(v: unknown): string {
  if (v === "") return "";
  if (typeof v !== "string" || !COVER_ID.test(v)) throw new ValidationError("cover must be empty or an uploaded photo's id");
  return v;
}

/** What kind of picture the bytes are, from their first bytes; null when they aren't one the site shows. */
export function coverTypeOf(bytes: ArrayBuffer): string | null {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * Copies only known gig fields, validating each. With `partial`, missing fields are skipped.
 * A write with `songIds` instead of `setlist` (an old client) rebuilds the setlist from `current`.
 */
function cleanGig(input: unknown, partial: boolean, current: SetlistItem[] = []): Partial<GigInput> {
  const src = (input ?? {}) as Record<string, unknown>;
  const out: Partial<GigInput> = {};
  for (const f of ["name", "date"] as const) {
    if (!(f in src)) {
      if (partial) continue;
      throw new ValidationError(`${f} is required`);
    }
    out[f] = checkGigField(f, src[f]);
  }
  if ("cover" in src) out.cover = checkCover(src.cover);
  if ("setlist" in src) out.setlist = checkSetlist(src.setlist);
  else if ("songIds" in src) out.setlist = fromSongIds(checkSongIds(src.songIds), current);
  else if (!partial) out.setlist = [];
  return out;
}

/** The version the client loaded (its `updatedAt`), if it sent one. Empty means it doesn't know one. */
function checkBaseVersion(input: unknown): string | undefined {
  const v = ((input ?? {}) as Record<string, unknown>).baseVersion;
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new ValidationError("baseVersion must be text");
  return v;
}

/**
 * Stops a save made from an out-of-date copy. A record stored before versions existed has no
 * version yet, so any base matches it; a client that sends no base skips the check (older clients).
 */
function checkVersion(stored: string | undefined, base: string | undefined, what: string, current: unknown) {
  if (base !== undefined && stored && stored !== base) {
    throw new ConflictError(`Someone else changed this ${what}. Reload to see their changes.`, current);
  }
}

/** A new updatedAt, always later than `prev`, so two saves in the same millisecond still differ. */
function nextStamp(prev?: string): string {
  const now = Date.now();
  const p = prev ? Date.parse(prev) : NaN;
  return new Date(Number.isFinite(p) && p >= now ? p + 1 : now).toISOString();
}

/** Checks a playlist's track list before anything is written. */
function checkTracks(v: unknown): PlaylistTrack[] {
  if (!Array.isArray(v)) throw new ValidationError("tracks must be a list");
  if (v.length > LIMITS.gigSongs) throw new ValidationError(`a playlist import can hold at most ${LIMITS.gigSongs} songs`);
  return v.map((t) => {
    if (!t || typeof t !== "object") throw new ValidationError("each track needs a title and an artist");
    const { title, artist, spotifyTrackId } = t as Record<string, unknown>;
    const cleanTitle = checkString("title", title, LIMITS.title).trim();
    if (!cleanTitle) throw new ValidationError("title is required");
    const track: PlaylistTrack = { title: cleanTitle, artist: checkString("artist", artist, LIMITS.artist).trim() };
    if (spotifyTrackId !== undefined) {
      if (!isSpotifyTrackId(spotifyTrackId)) throw new ValidationError("spotifyTrackId must be a Spotify track id");
      track.spotifyTrackId = spotifyTrackId;
    }
    return track;
  });
}

/** A new song nobody has filled in yet. */
function blankSong({ id, title, artist, trackId, spotifyTrackId = "" }: {
  id: string;
  title: string;
  artist: string;
  trackId?: string;
  spotifyTrackId?: string;
}): Song {
  return {
    id,
    title,
    artist,
    sourceUrl: null,
    // Nobody has said what key it is in yet: leave it empty rather than invent one.
    originalKey: "",
    bandKey: "",
    capo: 0,
    content: "",
    // Nor its tempo.
    bpm: null,
    beatsPerBar: null,
    spotifyTrackId,
    referenceVideos: [],
    ...(trackId !== undefined ? { trackId } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * A running metronome nobody has changed (start, stop, tempo) or seen (a joined phone's check) for 2 hours
 * reads as stopped, so a forgotten one doesn't trap people.
 */
export const METRO_STALE_MS = 2 * 60 * 60 * 1000;

/** A joined phone's check writes seen-at only when the session was last changed or seen longer ago than this. */
export const METRO_SEEN_EVERY_MS = 10 * 60 * 1000;

/** How many times a conditional write is re-applied to a record that changed under it before giving up. */
export const WRITE_ATTEMPTS = 5;

/**
 * Checks a metronome change from a client: at least one of bpm, beatsPerBar and running, plus an optional leader
 * and "only if stopped".
 */
function checkMetroChange(input: unknown): MetroChange {
  const src = (input ?? {}) as Record<string, unknown>;
  const out: MetroChange = {};
  if (src.bpm !== undefined) {
    const v = src.bpm;
    if (typeof v !== "number" || !Number.isInteger(v) || v < MIN_BPM || v > MAX_BPM) {
      throw new ValidationError(`bpm must be a whole number from ${MIN_BPM} to ${MAX_BPM}`);
    }
    out.bpm = v;
  }
  if (src.beatsPerBar !== undefined) {
    if (!(BEATS_PER_BAR as readonly unknown[]).includes(src.beatsPerBar)) {
      throw new ValidationError(`beatsPerBar must be a whole number from ${BEATS_PER_BAR[0]} to ${BEATS_PER_BAR[BEATS_PER_BAR.length - 1]}`);
    }
    out.beatsPerBar = src.beatsPerBar as number;
  }
  if (src.running !== undefined) {
    if (typeof src.running !== "boolean") throw new ValidationError("running must be true or false");
    out.running = src.running;
  }
  if (Object.keys(out).length === 0) throw new ValidationError("send bpm, beatsPerBar or running");
  if (src.leader !== undefined) {
    if (!isMetroLeader(src.leader)) throw new ValidationError(`leader must be text of 1 to ${LIMITS.metroLeader} characters`);
    out.leader = src.leader;
  }
  if (src.onlyIfStopped !== undefined) {
    if (typeof src.onlyIfStopped !== "boolean") throw new ValidationError("onlyIfStopped must be true or false");
    out.onlyIfStopped = src.onlyIfStopped;
  }
  return out;
}

const isMetroLeader = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= LIMITS.metroLeader;

const isMetroSeenAt = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));

/** When the session was last changed or seen by a joined phone (ms). */
const lastUsed = (s: MetroSession) => Math.max(Date.parse(s.updatedAt), s.seenAt ? Date.parse(s.seenAt) : -Infinity);

/** A previous grid with only its grid fields, or undefined when it isn't a valid one. */
function toMetroGrid(v: unknown): MetroGrid | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { bpm, beatsPerBar, startAt } = v as Record<string, unknown>;
  if (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) return undefined;
  if (!(BEATS_PER_BAR as readonly unknown[]).includes(beatsPerBar)) return undefined;
  if (typeof startAt !== "number" || !Number.isFinite(startAt)) return undefined;
  return { bpm, beatsPerBar: beatsPerBar as number, startAt };
}

/**
 * The session as everyone reads it (every read path goes through this): only the known fields, a leader, a
 * seen-at and a previous grid only when they are valid, and a forgotten running one (not changed or seen for
 * METRO_STALE_MS) counts as stopped. A stopped session has no previous grid: nothing is sounding.
 */
function toMetroSession(stored: MetroSession, nowMs: number): MetroSession {
  const { bpm, beatsPerBar, startAt, updatedAt, leader, seenAt } = stored;
  const s: MetroSession = {
    bpm,
    beatsPerBar,
    startAt,
    running: stored.running,
    updatedAt,
    ...(isMetroLeader(leader) ? { leader } : {}),
    ...(isMetroSeenAt(seenAt) ? { seenAt } : {}),
  };
  s.running = s.running && nowMs - lastUsed(s) <= METRO_STALE_MS;
  const prev = s.running ? toMetroGrid(stored.prev) : undefined;
  return prev ? { ...s, prev } : s;
}

/** A song as stored; songs saved before tempo (or the original recording) existed lack those fields. */
type StoredSong = Omit<Song, "bpm" | "beatsPerBar"> & Partial<Pick<Song, "bpm" | "beatsPerBar">>;

/** Every song read goes through this, so get, list, update and import can't disagree. */
function toSong(stored: StoredSong): Song {
  return {
    ...stored,
    bpm: stored.bpm ?? null,
    beatsPerBar: stored.beatsPerBar ?? null,
    spotifyTrackId: stored.spotifyTrackId ?? "",
    referenceVideos: stored.referenceVideos ?? [],
  };
}

type StoredGig = {
  id: string;
  name: string;
  date: string;
  setlist?: SetlistItem[];
  songIds?: string[];
  /** Missing on gigs saved before cover photos existed. */
  cover?: string;
  /** Missing on gigs saved before versions existed. */
  updatedAt?: string;
};

function toGig(stored: StoredGig): Gig {
  const setlist = setlistOf(stored);
  return {
    id: stored.id,
    name: stored.name,
    date: stored.date,
    setlist,
    songIds: songIdsOf(setlist),
    cover: stored.cover ?? "",
    ...(stored.updatedAt ? { updatedAt: stored.updatedAt } : {}),
  };
}

/** The photo a save asks the gig to have, when it names one (it may still be refused). */
function addedCover(input: unknown): string | undefined {
  const v = ((input ?? {}) as Record<string, unknown>).cover;
  return typeof v === "string" && COVER_ID.test(v) ? v : undefined;
}

export function makeRepo(kv: KV) {
  async function readJson<T>(key: string): Promise<T | null> {
    const t = await kv.getText(key);
    return t === null ? null : (JSON.parse(t) as T);
  }
  async function writeJson(key: string, v: unknown) {
    await kv.setText(key, JSON.stringify(v));
  }
  async function readAll<T>(prefix: string): Promise<T[]> {
    const keys = await kv.list(prefix);
    const all: (T | null)[] = await Promise.all(keys.map((k) => readJson<T>(k)));
    return all.filter((x) => x !== null) as T[];
  }

  /**
   * Read, change, write, without losing someone else's write in between: the write only lands if
   * the record is unchanged since it was read (an atomic etag check in Blobs), otherwise it reads
   * again and re-applies `change`. `change` returns null to leave the record alone, or throws to stop.
   * Resolves null when the record doesn't exist.
   */
  async function modify<T>(key: string, change: (cur: T) => T | null): Promise<T | null> {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const got = await kv.getTextTagged(key);
      if (!got) return null;
      const cur = JSON.parse(got.value) as T;
      const next = change(cur);
      if (next === null) return cur;
      if (await kv.setTextIfMatch(key, JSON.stringify(next), got.etag)) return next;
    }
    throw new Error(`${key} kept changing while saving`);
  }

  async function getSong(id: string): Promise<Song | null> {
    const stored = await readJson<StoredSong>(`songs/${id}`);
    return stored && toSong(stored);
  }
  /** Gives a song its original recording, unless a bandmate gave it one (or deleted it) meanwhile. */
  async function fillSpotifyTrack(song: Song, spotifyTrackId: string): Promise<Song> {
    const next = await modify<StoredSong>(`songs/${song.id}`, (stored) => {
      const cur = toSong(stored);
      return cur.spotifyTrackId ? null : { ...cur, spotifyTrackId, updatedAt: nextStamp(cur.updatedAt) };
    });
    return next ? toSong(next) : song;
  }
  /** Stores a gig cover photo under a new id. Throws ValidationError when it is empty, too big or not a picture. */
  async function saveCover(bytes: ArrayBuffer): Promise<string> {
    if (bytes.byteLength === 0) throw new ValidationError("The photo is empty.");
    if (bytes.byteLength > MAX_COVER_BYTES) throw new ValidationError("That photo is too big, even after shrinking.");
    if (!coverTypeOf(bytes)) throw new ValidationError(COULD_NOT_READ_PHOTO);
    const id = newCoverId();
    await kv.setBytes(coverKey(id), bytes);
    return id;
  }
  async function assertCoverExists(id: string | undefined) {
    if (id && !(await kv.list(coverKey(id))).includes(coverKey(id))) {
      throw new ValidationError("That photo didn't upload. Add it again.");
    }
  }
  /** Removes a cover photo nothing uses any more. Never fails the change that made it unused. */
  async function dropCover(id: string | undefined) {
    if (id) await kv.delete(coverKey(id)).catch(() => {});
  }
  /** The playlist cover copied from Spotify; undefined when it can't be: the gig then saves without one. */
  async function copyPlaylistCover(url: string, fetchFn: typeof fetch): Promise<string | undefined> {
    const bytes = await fetchSpotifyCover(url, MAX_COVER_BYTES, fetchFn);
    return bytes ? saveCover(bytes).catch(() => undefined) : undefined;
  }
  /** Deletes stored photos no gig uses that are older than UNUSED_COVER_MS (left by saves that never arrived). */
  async function clearUnusedCovers() {
    const [keys, gigs] = await Promise.all([kv.list(COVERS), readAll<StoredGig>("gigs/")]);
    const used = new Set(gigs.map((g) => g.cover));
    const cutoff = Date.now() - UNUSED_COVER_MS;
    for (const key of keys) {
      const id = key.slice(COVERS.length);
      const at = storedAt(id);
      if (at !== null && at < cutoff && !used.has(id)) await dropCover(id);
    }
  }

  const readSongs = async () => (await readAll<StoredSong>("songs/")).map(toSong);
  const getTrack = (id: string) => readJson<Track>(`tracks/${id}`);

  /** Takes a song out of every setlist (the song record itself is deleted by the caller). */
  async function removeSongFromGigs(id: string) {
    for (const found of await readAll<StoredGig>("gigs/")) {
      if (!songIdsOf(setlistOf(found)).includes(id)) continue;
      // Checked again inside modify: the gig may have been edited since the listing.
      await modify<StoredGig>(`gigs/${found.id}`, (g) => {
        const items = setlistOf(g);
        if (!songIdsOf(items).includes(id)) return null;
        const setlist = items.filter((item) => item.type === "break" || item.songId !== id);
        return { id: g.id, name: g.name, date: g.date, setlist, updatedAt: nextStamp(g.updatedAt) };
      });
    }
  }

  /**
   * Deletes a song and/or its recording. Everything that points at them goes first and the record
   * named by `last` goes last, so a failure part-way leaves that record in place and deleting it
   * again simply finishes the job (the caller looks it up again and gets the same ids).
   */
  async function deleteSongAndTrack(songId: string | null, trackId: string | null, last: "song" | "track") {
    if (songId) await removeSongFromGigs(songId);
    if (songId) await kv.delete(`metronome/${songId}`);
    if (trackId) for (const k of await kv.list(`audio/${trackId}/`)) await kv.delete(k);
    const song = songId ? [`songs/${songId}`] : [];
    const track = trackId ? [`tracks/${trackId}`] : [];
    for (const k of last === "song" ? [...track, ...song] : [...song, ...track]) await kv.delete(k);
  }

  /** The song page for a finished track; creates it on first use. Safe to call again. */
  async function linkTrackSong(trackId: string): Promise<Song> {
    const t = await getTrack(trackId);
    if (!t) throw new NotFoundError("track not found");
    if (t.uploadedParts !== t.parts) throw new ValidationError("upload is not finished");
    if (t.songId) {
      const existing = await getSong(t.songId);
      if (existing) return existing;
    }
    // First link uses the track's own id as the song id, so two overlapping calls (a retried
    // last part, or the Tracks page opening it) write the same record instead of making two.
    // Only re-linking after the song was removed gets a fresh id, so stale gig references stay dead.
    if (!t.songId) {
      const existing = await getSong(t.id);
      if (existing && existing.trackId === t.id) {
        const fresh = (await getTrack(t.id)) ?? t;
        if (fresh.songId !== existing.id) await writeJson(`tracks/${t.id}`, { ...fresh, songId: existing.id });
        return existing;
      }
    }
    const song = blankSong({ id: t.songId ? crypto.randomUUID() : t.id, title: t.title, artist: "", trackId: t.id });
    await writeJson(`songs/${song.id}`, song);
    // Re-read so a concurrent part upload's newer fields aren't overwritten with our stale copy.
    const latest = (await getTrack(t.id)) ?? t;
    await writeJson(`tracks/${t.id}`, { ...latest, songId: song.id });
    return song;
  }

  /** Drops setlist songs that no longer exist (e.g. a stale page saved a gig after a song was deleted). */
  function withoutMissingSongs(gig: Gig, exists: (songId: string) => boolean): Gig {
    const setlist = gig.setlist.filter((item) => item.type === "break" || exists(item.songId));
    return { ...gig, setlist, songIds: songIdsOf(setlist) };
  }

  async function getGig(id: string): Promise<Gig | null> {
    const stored = await readJson<StoredGig>(`gigs/${id}`);
    if (!stored) return null;
    const gig = toGig(stored);
    const exists = new Map<string, boolean>();
    await Promise.all(
      songIdsOf(gig.setlist).map(async (sid) => exists.set(sid, (await kv.getText(`songs/${sid}`)) !== null)),
    );
    return withoutMissingSongs(gig, (sid) => exists.get(sid) === true);
  }

  /**
   * The song's metronome session (null when nobody has started one). 404 when the song doesn't exist.
   * Reads the session first: a session implies the song exists (deleting a song deletes its session),
   * so the song is only looked up when there's no session. One storage read per check while playing.
   *
   * `seen` (a joined phone's check) marks a running session seen, so it doesn't go stale while phones play
   * along. That is a write only when it was last changed or seen over METRO_SEEN_EVERY_MS ago, and it lands only
   * if nobody wrote the session since it was read: a change that got there first is newer use anyway.
   */
  async function getMetronome(songId: string, nowMs: number, opts: { seen?: boolean } = {}): Promise<MetroSession | null> {
    const key = `metronome/${songId}`;
    if (opts.seen) {
      const got = await kv.getTextTagged(key);
      if (got) {
        const session = toMetroSession(JSON.parse(got.value) as MetroSession, nowMs);
        if (!session.running || nowMs - lastUsed(session) <= METRO_SEEN_EVERY_MS) return session;
        const seen = toMetroSession({ ...session, seenAt: new Date(nowMs).toISOString() }, nowMs);
        if (await kv.setTextIfMatch(key, JSON.stringify(seen), got.etag)) return seen;
        return getMetronome(songId, nowMs);
      }
    } else {
      const stored = await readJson<MetroSession>(key);
      if (stored) return toMetroSession(stored, nowMs);
    }
    if ((await kv.getText(`songs/${songId}`)) === null) throw new NotFoundError("song not found");
    return null;
  }

  return {
    getMetronome,
    /**
     * Applies a change on the server's clock (see applyChange) to the latest stored session. Changes
     * arriving together are all applied, one after another in the order their writes land: a write only lands if nobody wrote the
     * session since it was read, otherwise the change is re-applied to the newer one. Resolves null
     * when asked to stop a session that was never started. A conflict that outlasts the retries is a
     * ConflictError (409) carrying the latest session, never a silently dropped change. A start "only if stopped"
     * that finds it running (on the same read the write would be checked against) writes nothing and is a
     * StartNotApplied carrying the running session.
     */
    async setMetronome(songId: string, input: unknown, nowMs: number): Promise<MetroSession | null> {
      const change = checkMetroChange(input);
      const key = `metronome/${songId}`;
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
        const got = await kv.getTextTagged(key);
        if (!got) {
          if ((await kv.getText(`songs/${songId}`)) === null) throw new NotFoundError("song not found");
          if (change.bpm === undefined || change.beatsPerBar === undefined) {
            if (change.running === false) return null;
            throw new ValidationError("bpm and beatsPerBar are needed to start the metronome");
          }
          const next = applyChange(null, change, nowMs);
          if (await kv.setTextIfNew(key, JSON.stringify(next))) return toMetroSession(next, nowMs);
          continue;
        }
        const current = toMetroSession(JSON.parse(got.value) as MetroSession, nowMs);
        if (change.running && change.onlyIfStopped && current.running) throw new StartNotApplied(current);
        const next = applyChange(current, change, nowMs);
        if (next === current) return current;
        if (await kv.setTextIfMatch(key, JSON.stringify(next), got.etag)) return toMetroSession(next, nowMs);
      }
      throw new ConflictError("The metronome kept changing. Try again.", await getMetronome(songId, nowMs));
    },
    async listSongs(): Promise<SongSummary[]> {
      const songs = await readSongs();
      return songs
        .map(toSongSummary)
        .sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
    },
    getSong,
    getTrack,
    linkTrackSong,
    async createSong(input: SongInput): Promise<Song> {
      const clean = cleanSong(input, false) as SongInput;
      const song: Song = withKeys({ ...clean, id: crypto.randomUUID(), updatedAt: new Date().toISOString() });
      await writeJson(`songs/${song.id}`, song);
      return song;
    },
    /**
     * Turns a playlist into songs: a track matching an existing song (same title and artist,
     * ignoring case and spacing) reuses it; the rest become songs with no key or chords yet.
     * Returns one song per distinct track, in playlist order. Safe to repeat.
     * A reused song with no original recording gets the track's; one it already has is never replaced.
     */
    async importSongs(input: unknown): Promise<Song[]> {
      const tracks = uniqueTracks(checkTracks(input));
      const byKey = songsByMatchKey(await readSongs());
      const out: Song[] = [];
      for (const t of tracks) {
        const found = byKey.get(songMatchKey(t.title, t.artist));
        if (found) {
          out.push(t.spotifyTrackId && !found.spotifyTrackId ? await fillSpotifyTrack(found, t.spotifyTrackId) : found);
          continue;
        }
        const song = blankSong({ id: crypto.randomUUID(), title: t.title, artist: t.artist, spotifyTrackId: t.spotifyTrackId });
        await writeJson(`songs/${song.id}`, song);
        out.push(song);
      }
      return out;
    },
    /** With `baseVersion` (the `updatedAt` the client loaded), refuses to save over someone else's change. */
    async updateSong(id: string, patch: Partial<SongInput> & BaseVersion): Promise<Song> {
      const clean = cleanSong(patch, true);
      const base = checkBaseVersion(patch);
      const next = await modify<Song>(`songs/${id}`, (stored) => {
        const cur = toSong(stored);
        checkVersion(cur.updatedAt, base, "song", cur);
        return withKeys({ ...cur, ...clean, id, updatedAt: nextStamp(cur.updatedAt) });
      });
      if (!next) throw new NotFoundError("song not found");
      if (clean.title !== undefined && next.trackId) {
        const t = await getTrack(next.trackId);
        if (t) await writeJson(`tracks/${t.id}`, { ...t, title: clean.title });
      }
      return next;
    },
    async deleteSong(id: string): Promise<void> {
      const cur = await getSong(id);
      if (!cur) throw new NotFoundError("song not found");
      const t = cur.trackId ? await getTrack(cur.trackId) : null;
      await deleteSongAndTrack(id, t && t.songId === id ? t.id : null, "song");
    },

    async listGigs(): Promise<Gig[]> {
      const [stored, songKeys] = await Promise.all([readAll<StoredGig>("gigs/"), kv.list("songs/")]);
      // One listing of song keys covers every gig, instead of a lookup per song per gig.
      const songs = new Set(songKeys);
      return stored
        .map((g) => withoutMissingSongs(toGig(g), (sid) => songs.has(`songs/${sid}`)))
        .sort((a, b) => b.date.localeCompare(a.date));
    },
    getGig,
    saveCover,
    /** A stored cover photo and its picture type, or null. */
    async getCover(id: string): Promise<{ bytes: ArrayBuffer; type: string } | null> {
      if (!COVER_ID.test(id)) return null;
      const bytes = await kv.getBytes(coverKey(id));
      const type = bytes && coverTypeOf(bytes);
      return bytes && type ? { bytes, type } : null;
    },
    /**
     * `spotifyCover` is copied from Spotify (with `fetchFn`) only when no photo was added. A photo the gig doesn't
     * end up with is deleted, so a failed save leaves nothing behind (the page uploads it again). Each new gig
     * also clears out old photos that no gig uses.
     */
    async createGig(input: GigInput, fetchFn: typeof fetch = fetch): Promise<Gig> {
      const added = addedCover(input);
      let fromPlaylist: string | undefined;
      let stored: StoredGig;
      try {
        const clean = cleanGig(input, false);
        const url = checkSpotifyCover(input);
        await assertCoverExists(clean.cover);
        if (url && !coverAfter(clean, "")) fromPlaylist = await copyPlaylistCover(url, fetchFn);
        stored = {
          id: crypto.randomUUID(),
          name: clean.name!,
          date: clean.date!,
          setlist: clean.setlist!,
          cover: coverAfter(clean, "", fromPlaylist),
          updatedAt: nextStamp(),
        };
        await writeJson(`gigs/${stored.id}`, stored);
      } catch (e) {
        await dropCover(added);
        await dropCover(fromPlaylist);
        throw e;
      }
      // The gig is saved whether or not this works.
      await clearUnusedCovers().catch(() => {});
      return toGig(stored);
    },
    /**
     * With `baseVersion` (the `updatedAt` the client loaded), refuses to save over someone else's change.
     * `cover` replaces the cover photo (the old one is deleted); `spotifyCover` fills it in only when the gig
     * has none. A photo the gig doesn't end up with is deleted, as in createGig.
     */
    async updateGig(id: string, patch: Partial<GigInput> & BaseVersion, fetchFn: typeof fetch = fetch): Promise<Gig> {
      const base = checkBaseVersion(patch);
      const url = checkSpotifyCover(patch);
      const added = addedCover(patch);
      let fromPlaylist: string | undefined;
      // The cover the gig had when the write landed: deleted afterwards if it was replaced.
      let before: string | undefined;
      let next: StoredGig | null;
      try {
        await assertCoverExists(added);
        if (url) {
          // Copied only when it would be used, and never for a page that is out of date (the write checks both again).
          const seen = await readJson<StoredGig>(`gigs/${id}`);
          if (seen) {
            checkVersion(seen.updatedAt, base, "gig", null);
            if (!coverAfter(cleanGig(patch, true, setlistOf(seen)), seen.cover)) fromPlaylist = await copyPlaylistCover(url, fetchFn);
          }
        }
        next = await modify<StoredGig>(`gigs/${id}`, (cur) => {
          checkVersion(cur.updatedAt, base, "gig", null);
          const clean = cleanGig(patch, true, setlistOf(cur));
          before = cur.cover || undefined;
          return {
            id,
            name: clean.name ?? cur.name,
            date: clean.date ?? cur.date,
            setlist: clean.setlist ?? setlistOf(cur),
            cover: coverAfter(clean, cur.cover, fromPlaylist),
            updatedAt: nextStamp(cur.updatedAt),
          };
        });
      } catch (e) {
        // Unless it is the photo the gig already has (a save that sent it unchanged).
        if (added !== (await readJson<StoredGig>(`gigs/${id}`))?.cover) await dropCover(added);
        await dropCover(fromPlaylist);
        // Send back the gig the way getGig shows it, so a reload and a conflict can't disagree.
        if (e instanceof ConflictError) throw new ConflictError(e.message, await getGig(id));
        throw e;
      }
      const kept = next?.cover || undefined;
      for (const unused of new Set([added, fromPlaylist, before])) if (unused !== kept) await dropCover(unused);
      if (!next) throw new NotFoundError("gig not found");
      return toGig(next);
    },
    async deleteGig(id: string): Promise<void> {
      const stored = await readJson<StoredGig>(`gigs/${id}`);
      if (stored === null) throw new NotFoundError("gig not found");
      await kv.delete(`gigs/${id}`);
      await dropCover(stored.cover);
    },

    async listTracks(): Promise<Track[]> {
      const tracks = await readAll<Track>("tracks/");
      return tracks
        .filter((t) => t.uploadedParts === t.parts)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async createTrack(input: { title: string; size: number }): Promise<Track> {
      if (!input.title || !input.title.trim()) throw new ValidationError("title is required");
      checkString("title", input.title, LIMITS.title);
      if (!Number.isFinite(input.size) || input.size <= 0) throw new ValidationError("size must be positive");
      if (input.size > MAX_AUDIO_BYTES) throw new ValidationError("file is too large (max 25 MB)");
      const track: Track = {
        id: crypto.randomUUID(),
        title: input.title,
        size: input.size,
        parts: Math.ceil(input.size / CHUNK_SIZE),
        uploadedParts: 0,
        createdAt: new Date().toISOString(),
      };
      await writeJson(`tracks/${track.id}`, track);
      return track;
    },
    async renameTrack(id: string, title: string): Promise<Track> {
      if (typeof title !== "string" || !title.trim()) throw new ValidationError("title is required");
      const clean = checkString("title", title.trim(), LIMITS.title);
      const t = await getTrack(id);
      if (!t) throw new NotFoundError("track not found");
      const next: Track = { ...t, title: clean };
      // Song first: it's the title people see, so a failure after this still shows the right name.
      if (t.songId) {
        await modify<Song>(`songs/${t.songId}`, (song) => ({ ...song, title: clean, updatedAt: nextStamp(song.updatedAt) }));
      }
      await writeJson(`tracks/${id}`, next);
      return next;
    },
    /** Deletes uploads that never finished and are older than `maxAgeMs`. Returns how many were removed. */
    async purgeAbandonedTracks(maxAgeMs: number, now: number = Date.now()): Promise<number> {
      let removed = 0;
      for (const t of await readAll<Track>("tracks/")) {
        if (t.uploadedParts === t.parts) continue;
        if (now - Date.parse(t.createdAt) < maxAgeMs) continue;
        for (const k of await kv.list(`audio/${t.id}/`)) await kv.delete(k);
        await kv.delete(`tracks/${t.id}`);
        removed++;
      }
      return removed;
    },
    async putTrackPart(id: string, n: number, bytes: ArrayBuffer): Promise<void> {
      const t = await readJson<Track>(`tracks/${id}`);
      if (!t) throw new NotFoundError("track not found");
      if (!Number.isInteger(n) || n < 0 || n >= t.parts) throw new ValidationError("part number out of range");
      if (bytes.byteLength > CHUNK_SIZE) throw new ValidationError("part is too large");
      const key = `audio/${id}/${n}`;
      await kv.setBytes(key, bytes);
      const uploadedParts = (await kv.list(`audio/${id}/`)).length;
      // Re-read so a songId written by a concurrent call isn't dropped.
      const latest = (await readJson<Track>(`tracks/${id}`)) ?? t;
      await writeJson(`tracks/${id}`, { ...latest, uploadedParts });
      // The last part just landed: the recording becomes a song (also appears in the Songs list).
      if (uploadedParts === t.parts) await linkTrackSong(id);
    },
    async getTrackPart(id: string, n: number): Promise<ArrayBuffer | null> {
      return kv.getBytes(`audio/${id}/${n}`);
    },
    async deleteTrack(id: string): Promise<void> {
      const t = await getTrack(id);
      if (!t) throw new NotFoundError("track not found");
      const song = t.songId ? await getSong(t.songId) : null;
      await deleteSongAndTrack(song ? song.id : null, id, "track");
    },
  };
}

export type Repo = ReturnType<typeof makeRepo>;
