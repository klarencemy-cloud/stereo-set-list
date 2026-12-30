import { createHash } from "node:crypto";
import { CHUNK_SIZE, COULD_NOT_READ_PHOTO, LIMITS, MAX_AUDIO_BYTES, MAX_CAPO, MAX_COVER_BYTES, MAX_REFERENCE_VIDEOS } from "../../../src/shared/types.js";
import type { BaseVersion, Gig, GigInput, NewGigInput, ReferenceVideo, SetlistItem, Song, SongInput, SongSummary, Track } from "../../../src/shared/types.js";
import { fromSongIds, setlistOf, songIdsOf } from "../../../src/shared/setlist.js";
import { fillMissingFields, SONG_FIELDS, toSongSummary, withKeys, type LaterFields } from "../../../src/shared/song.js";
import { isValidKey } from "../../../src/shared/transpose.js";
import { BEATS_PER_BAR, isTempo, MAX_BPM, MIN_BPM } from "../../../src/shared/metronome.js";
import { songMatchKey, songsByMatchKey, uniqueTracks, type PlaylistTrack } from "../../../src/shared/playlist.js";
import { isSpotifyTrackId } from "../../../src/shared/spotify.js";
import { webLinkFrom } from "../../../src/shared/webLink.js";
import { isYoutubeVideoId, MAX_START } from "../../../src/shared/youtube.js";
import { calendarPart, CATEGORIES, EVENTS } from "./calendar.js";
import { checkBaseVersion, checkDate, checkLocation, checkString, checkTime, checkVersion, ConflictError, nextStamp, NotFoundError, UUID, ValidationError } from "./checks.js";
import { HQS, INVITES, PEOPLE, SESSIONS } from "./keys.js";
import type { KV } from "./kv.js";
import { partSlice, type ByteSpan } from "./range.js";
import { modify, readAll, readJson, writeJson } from "./records.js";
import { HQ_DATA } from "./scopedKV.js";
import { fetchSpotifyCover, isSpotifyImageUrl } from "./spotify.js";

/** Song fields an older client may leave out of a create, and what they are stored as (unknown). */
const OPTIONAL_SONG_FIELDS: Partial<SongInput> = fillMissingFields({});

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

/** Finished here too, for a phone still running an older app: it sends the link as typed. The limit is for the finished link. */
function checkSourceUrl(v: unknown): string | null {
  const link = webLinkFrom(checkString("sourceUrl", v, Infinity));
  if (link === undefined) throw new ValidationError("sourceUrl must be a web link");
  return link && checkString("sourceUrl", link, LIMITS.sourceUrl);
}

function checkSongField(field: keyof SongInput, v: unknown): unknown {
  switch (field) {
    case "title":
      if (typeof v === "string" && !v.trim()) throw new ValidationError("title is required");
      return checkString(field, v, LIMITS.title);
    case "artist":
      return checkString(field, v, LIMITS.artist);
    case "content":
      return checkString(field, v, LIMITS.content);
    case "sourceUrl":
      return v === null ? null : checkSourceUrl(v);
    case "originalKey":
    case "bandKey":
      // "" means "no key yet"; withKeys decides whether the song may have no key.
      if (typeof v !== "string" || (v !== "" && !isValidKey(v))) {
        throw new ValidationError(`${field} must be a key like C, F#m or Bb`);
      }
      return v;
    case "capo":
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAX_CAPO) {
        throw new ValidationError(`capo must be a whole number from 0 to ${MAX_CAPO}`);
      }
      return v;
    case "bpm":
      if (v !== null && !isTempo(v)) {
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

function checkGigField(field: (typeof GIG_FIELDS)[number], v: unknown): string {
  switch (field) {
    case "name":
      if (typeof v === "string" && !v.trim()) throw new ValidationError("name is required");
      return checkString(field, v, LIMITS.gigName);
    case "date":
      return checkDate(field, v);
    case "start":
      return checkTime(field, v);
    case "location":
      return checkLocation(v);
  }
}

/** Gig cover photos are stored under random ids, so a cover id is also a safe storage key. */
const COVER_ID = UUID;
const COVERS = "covers/";
const coverKey = (id: string) => `${COVERS}${id}`;

/** The prefixes a band's own data is under, and whether the values are text (JSON) or bytes. */
const BAND_KINDS: Readonly<Record<string, "text" | "bytes">> = {
  "songs/": "text",
  "gigs/": "text",
  "tracks/": "text",
  [EVENTS]: "text",
  [CATEGORIES]: "text",
  [COVERS]: "bytes",
  "audio/": "bytes",
};
export const BAND_PREFIXES: readonly string[] = Object.keys(BAND_KINDS);

/**
 * Every key prefix the site stores outside an HQ's own part, and whether its values are text (JSON) or bytes.
 * The copy script trusts this list (through `kindOfKey`), so a new prefix must be added here.
 */
export const STORED_KEY_KINDS: Readonly<Record<string, "text" | "bytes">> = {
  ...BAND_KINDS,
  [PEOPLE]: "text",
  [SESSIONS]: "text",
  [HQS]: "text",
  [INVITES]: "text",
};

export function kindOfKey(key: string): "text" | "bytes" | undefined {
  // Under an HQ's part (`hq-data/<id>/`) there is only band data.
  const slash = key.startsWith(HQ_DATA) ? key.indexOf("/", HQ_DATA.length) : -1;
  const [kinds, rest] = slash > HQ_DATA.length ? [BAND_KINDS, key.slice(slash + 1)] : [STORED_KEY_KINDS, key];
  return Object.entries(kinds).find(([prefix]) => rest.startsWith(prefix))?.[1];
}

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

const GIG_FIELDS = ["name", "date", "start", "location"] as const;
/** The ones a new gig may leave out: a gig from before the calendar has none either. */
const OPTIONAL_GIG_FIELDS: readonly (typeof GIG_FIELDS)[number][] = ["start", "location"];

/**
 * Copies only known gig fields, validating each. With `partial`, missing fields are skipped.
 * A write with `songIds` instead of `setlist` (an old client) rebuilds the setlist from `current`.
 */
function cleanGig(input: unknown, partial: boolean, current: SetlistItem[] = []): Partial<GigInput> {
  const src = (input ?? {}) as Record<string, unknown>;
  const out: Partial<GigInput> = {};
  for (const f of GIG_FIELDS) {
    if (!(f in src)) {
      if (partial || OPTIONAL_GIG_FIELDS.includes(f)) continue;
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

/** The id a form chose for its gig or its import, or a random one for a client that sends none. */
function formId(id: unknown = crypto.randomUUID()): string {
  if (typeof id !== "string" || !UUID.test(id)) throw new ValidationError("id must be a random id");
  return id;
}

/** Which of a form's tries this is; the first, when it doesn't say. */
function checkAttempt(attempt: unknown = 1): number {
  if (!Number.isInteger(attempt) || (attempt as number) < 1) throw new ValidationError("attempt must be a whole number from 1");
  return attempt as number;
}

/** The id of one of the things a form makes, the song of a track for one: the same in every try of that form. */
function idFrom(form: string, what: string): string {
  const hash = createHash("sha256").update(`${form} ${what}`).digest("hex");
  return hash.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
}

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

function blankSong({ id, title, artist, trackId, spotifyTrackId }: {
  id: string;
  title: string;
  artist: string;
  trackId?: string;
  spotifyTrackId?: string;
}): Song {
  return fillMissingFields({
    id,
    title,
    artist,
    sourceUrl: null,
    // Nobody has said what key it is in yet, nor its tempo: leave them empty rather than invent them.
    originalKey: "",
    bandKey: "",
    capo: 0,
    content: "",
    spotifyTrackId,
    ...(trackId !== undefined ? { trackId } : {}),
    updatedAt: new Date().toISOString(),
  });
}

const IMPORT_AT_ONCE = 10;

/** A song as stored; one saved before a field existed lacks it. */
type StoredSong = Omit<Song, keyof LaterFields> & Partial<LaterFields>;

/** Every song read goes through this, so get, list, update and import can't disagree. */
function toSong(stored: StoredSong): Song {
  return fillMissingFields(stored);
}

type StoredGig = {
  id: string;
  name: string;
  date: string;
  setlist?: SetlistItem[];
  songIds?: string[];
  /** Missing on gigs saved before the calendar existed. */
  start?: string;
  location?: string;
  /** Missing on gigs saved before cover photos existed. */
  cover?: string;
  /** Missing on gigs saved before versions existed. */
  updatedAt?: string;
  /**
   * The try of the New gig form that wrote it, and the `updatedAt` it got then: nobody has changed the gig for as long
   * as that one is still the same. Every later save keeps both.
   */
  made?: { attempt: number; at: string };
};

function toGig(stored: StoredGig): Gig {
  const setlist = setlistOf(stored);
  return {
    id: stored.id,
    name: stored.name,
    date: stored.date,
    start: stored.start ?? "",
    location: stored.location ?? "",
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

/** With `bandCover` (the HQ's cover photo, when it has one), nothing done to a gig deletes that photo. */
export function makeRepo(kv: KV, opts: { bandCover?: () => Promise<string | undefined> } = {}) {
  async function getSong(id: string): Promise<Song | null> {
    const stored = await readJson<StoredSong>(kv, `songs/${id}`);
    return stored && toSong(stored);
  }
  /** Gives a song its original recording, unless a bandmate gave it one (or deleted it) meanwhile. */
  async function fillSpotifyTrack(song: Song, spotifyTrackId: string): Promise<Song> {
    const next = await modify<StoredSong>(kv, `songs/${song.id}`, (stored) => {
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
  /**
   * Removes a cover photo no gig uses any more, unless it is the band cover photo, or that can't be read (the tidy-up
   * gets it later). Never fails the change that made it unused.
   */
  async function dropCover(id: string | undefined, bandCover = opts.bandCover) {
    if (!id) return;
    try {
      if (id !== (await bandCover?.())) await kv.delete(coverKey(id));
    } catch {}
  }
  /** Of the photos a gig save came across, removes the ones the gig didn't end up with. */
  async function dropOtherCovers(ids: (string | undefined)[], kept: string | undefined) {
    for (const id of new Set(ids)) if (id !== kept) await dropCover(id);
  }
  /**
   * Removes those of the photos that no gig has: a save that failed can still have been stored, or have sent the photo
   * its gig already had. Removes none when the gigs can't be read (the tidy-up gets them later).
   */
  async function dropUnusedCovers(...ids: (string | undefined)[]) {
    const gigs = ids.some(Boolean) ? await readAll<StoredGig>(kv, "gigs/").catch(() => null) : null;
    if (gigs) for (const id of ids) if (!gigs.some((g) => g.cover === id)) await dropCover(id);
  }
  /** The playlist cover copied from Spotify; undefined when it can't be: the gig then saves without one. */
  async function copyPlaylistCover(url: string, fetchFn: typeof fetch): Promise<string | undefined> {
    const bytes = await fetchSpotifyCover(url, MAX_COVER_BYTES, fetchFn);
    return bytes ? saveCover(bytes).catch(() => undefined) : undefined;
  }
  /** Deletes stored photos no gig uses that are older than UNUSED_COVER_MS (left by saves that never arrived). */
  async function clearUnusedCovers() {
    const [keys, gigs, bandCover] = await Promise.all([kv.list(COVERS), readAll<StoredGig>(kv, "gigs/"), opts.bandCover?.()]);
    const used = new Set(gigs.map((g) => g.cover));
    const cutoff = Date.now() - UNUSED_COVER_MS;
    for (const key of keys) {
      const id = key.slice(COVERS.length);
      const at = storedAt(id);
      // The band cover photo was read once, above: not again for every photo.
      if (at !== null && at < cutoff && !used.has(id)) await dropCover(id, async () => bandCover);
    }
  }

  const readSongs = async () => (await readAll<StoredSong>(kv, "songs/")).map(toSong);
  const getTrack = (id: string) => readJson<Track>(kv, `tracks/${id}`);
  /** Changes only the title, on the recording as it is now. One deleted meanwhile stays deleted: resolves null. */
  const setTrackTitle = (id: string, title: string) => modify<Track>(kv, `tracks/${id}`, (latest) => ({ ...latest, title }));
  /** Every part has arrived: only then is a track listed, linked to a song, or played. */
  const isFinished = (t: Track) => t.uploadedParts === t.parts;
  const partKey = (id: string, n: number) => `audio/${id}/${n}`;

  /** Takes a song out of every setlist (the song record itself is deleted by the caller). */
  async function removeSongFromGigs(id: string) {
    for (const found of await readAll<StoredGig>(kv, "gigs/")) {
      if (!songIdsOf(setlistOf(found)).includes(id)) continue;
      // Checked again inside modify: the gig may have been edited since the listing.
      await modify<StoredGig>(kv, `gigs/${found.id}`, (g) => {
        const items = setlistOf(g);
        if (!songIdsOf(items).includes(id)) return null;
        const setlist = items.filter((item) => item.type === "break" || item.songId !== id);
        // Everything else about the gig (its cover photo, say) stays; only a legacy song list goes, now in `setlist`.
        const { songIds: _legacy, ...rest } = g;
        return { ...rest, setlist, updatedAt: nextStamp(g.updatedAt) };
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
    if (trackId) for (const k of await kv.list(`audio/${trackId}/`)) await kv.delete(k);
    const song = songId ? [`songs/${songId}`] : [];
    const track = trackId ? [`tracks/${trackId}`] : [];
    for (const k of last === "song" ? [...track, ...song] : [...song, ...track]) await kv.delete(k);
  }

  /** The song page for a finished track; creates it on first use. Safe to call again. */
  async function linkTrackSong(trackId: string): Promise<Song> {
    const t = await getTrack(trackId);
    if (!t) throw new NotFoundError("track not found");
    if (!isFinished(t)) throw new ValidationError("upload is not finished");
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
        const linked = await modify<Track>(kv, `tracks/${t.id}`, (latest) =>
          latest.songId === existing.id ? null : { ...latest, songId: existing.id },
        );
        // Unlike a song made below, this one stays when the recording is gone: it may hold chords someone added.
        if (!linked) throw new NotFoundError("track not found");
        return existing;
      }
    }
    const song = blankSong({ id: t.songId ? crypto.randomUUID() : t.id, title: t.title, artist: "", trackId: t.id });
    await writeJson(kv, `songs/${song.id}`, song);
    // Only the link changes, on the recording as it is now. One deleted meanwhile stays deleted, and needs no song.
    if (!(await modify<Track>(kv, `tracks/${t.id}`, (latest) => ({ ...latest, songId: song.id })))) {
      await kv.delete(`songs/${song.id}`);
      throw new NotFoundError("track not found");
    }
    return song;
  }

  /** Drops setlist songs that no longer exist (e.g. a stale page saved a gig after a song was deleted). */
  function withoutMissingSongs(gig: Gig, exists: (songId: string) => boolean): Gig {
    const setlist = gig.setlist.filter((item) => item.type === "break" || exists(item.songId));
    return { ...gig, setlist, songIds: songIdsOf(setlist) };
  }

  async function getGig(id: string): Promise<Gig | null> {
    const [stored, exists] = await Promise.all([readJson<StoredGig>(kv, `gigs/${id}`), songExists()]);
    return stored && withoutMissingSongs(toGig(stored), exists);
  }

  /** Tells which songs exist, from one listing of their keys rather than a read of each song. */
  async function songExists(): Promise<(songId: string) => boolean> {
    const keys = new Set(await kv.list("songs/"));
    return (sid) => keys.has(`songs/${sid}`);
  }

  /**
   * Stores a new gig, and resolves the gig its form ends up with and the photo that one had before. Every try of a form
   * goes past the same ids. A gig that the same or a later try wrote is the answer, as it is now. One that an earlier
   * try wrote is written over, unless somebody has changed it since: then it stays, and the next id is looked at.
   */
  async function storeNewGig(gig: Omit<StoredGig, "id">, form: string, attempt: number): Promise<{ stored: StoredGig; before?: string }> {
    for (let place = 1; ; place++) {
      const id = place === 1 ? form : idFrom(form, `gig ${place}`);
      const made = (at: string): StoredGig => ({ ...gig, id, updatedAt: at, made: { attempt, at } });
      const fresh = made(nextStamp());
      if (await kv.setTextIfNew(`gigs/${id}`, JSON.stringify(fresh))) return { stored: fresh };
      let before: string | undefined;
      const stored = await modify<StoredGig>(kv, `gigs/${id}`, (cur) => {
        const writeOver = cur.made && cur.made.attempt < attempt && cur.made.at === cur.updatedAt;
        before = writeOver ? cur.cover : undefined;
        return writeOver ? made(nextStamp(cur.updatedAt)) : null;
      });
      if (stored?.made && stored.made.attempt >= attempt) return { stored, before };
    }
  }

  return {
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
      await writeJson(kv, `songs/${song.id}`, song);
      return song;
    },
    /**
     * Turns a playlist into songs: a track matching an existing song (same title and artist,
     * ignoring case and spacing) reuses it; the rest become songs with no key or chords yet.
     * Returns one song per distinct track, in playlist order. Safe to repeat.
     * A reused song with no original recording gets the track's; one it already has is never replaced.
     * `form`: a UUID that stays the same when a form sends its tracks again, so that no song is
     * made twice when the first try is still running.
     */
    async importSongs(input: unknown, form?: unknown): Promise<Song[]> {
      const tracks = uniqueTracks(checkTracks(input));
      const importId = formId(form);
      const byKey = songsByMatchKey(await readSongs());
      const songFor = async (t: PlaylistTrack): Promise<Song> => {
        const key = songMatchKey(t.title, t.artist);
        const found = byKey.get(key);
        if (found) return t.spotifyTrackId && !found.spotifyTrackId ? fillSpotifyTrack(found, t.spotifyTrackId) : found;
        const song = blankSong({ id: idFrom(importId, key), title: t.title, artist: t.artist, spotifyTrackId: t.spotifyTrackId });
        if (await kv.setTextIfNew(`songs/${song.id}`, JSON.stringify(song))) return song;
        // Another try made it since the songs were read. Under a new name it is no longer this track's.
        const made = await getSong(song.id);
        if (made && songMatchKey(made.title, made.artist) === key) return made;
        const second = { ...song, id: crypto.randomUUID() };
        await writeJson(kv, `songs/${second.id}`, second);
        return second;
      };
      // Each track is a different song, so several can be saved together: one by one, 100 songs could outlast the function.
      const out: Song[] = [];
      for (let i = 0; i < tracks.length; i += IMPORT_AT_ONCE) {
        out.push(...(await Promise.all(tracks.slice(i, i + IMPORT_AT_ONCE).map(songFor))));
      }
      return out;
    },
    /** With `baseVersion` (the `updatedAt` the client loaded), refuses to save over someone else's change. */
    async updateSong(id: string, patch: Partial<SongInput> & BaseVersion): Promise<Song> {
      const clean = cleanSong(patch, true);
      const base = checkBaseVersion(patch);
      const next = await modify<Song>(kv, `songs/${id}`, (stored) => {
        const cur = toSong(stored);
        checkVersion(cur.updatedAt, base, "song", cur);
        return withKeys({ ...cur, ...clean, id, updatedAt: nextStamp(cur.updatedAt) });
      });
      if (!next) throw new NotFoundError("song not found");
      if (clean.title !== undefined && next.trackId) {
        // The song is saved whether or not its recording is still there.
        await setTrackTitle(next.trackId, clean.title);
      }
      return next;
    },
    async deleteSong(id: string): Promise<void> {
      const cur = await getSong(id);
      if (!cur) throw new NotFoundError("song not found");
      const t = cur.trackId ? await getTrack(cur.trackId) : null;
      await deleteSongAndTrack(id, t && t.songId === id ? t.id : null, "song");
    },

    ...calendarPart(kv),
    async listGigs(): Promise<Gig[]> {
      const [stored, exists] = await Promise.all([readAll<StoredGig>(kv, "gigs/"), songExists()]);
      return stored
        .map((g) => withoutMissingSongs(toGig(g), exists))
        .sort((a, b) => b.date.localeCompare(a.date));
    },
    getGig,
    saveCover,
    async getCover(id: string): Promise<{ bytes: ArrayBuffer; type: string } | null> {
      if (!COVER_ID.test(id)) return null;
      const bytes = await kv.getBytes(coverKey(id));
      const type = bytes && coverTypeOf(bytes);
      return bytes && type ? { bytes, type } : null;
    },
    /**
     * Changes the band cover photo from `before` to `asked`: "" for none, or the id of a photo stored in this HQ.
     * `save` runs only once `asked` is checked. After it, `before` is deleted unless a gig uses it, which never fails
     * the change; when `save` throws, `before` stays.
     */
    async changeBandCover(asked: unknown, before: string, save: (id: string) => Promise<void>): Promise<void> {
      const id = checkCover(asked);
      await assertCoverExists(id);
      await save(id);
      await dropUnusedCovers(before);
    },
    /**
     * `spotifyCover` is copied from Spotify (with `fetchFn`) only when no photo was added. A photo the gig doesn't
     * end up with is deleted, also when the save failed (the page uploads it again); only when the gigs can't be read
     * then does it stay. Each new gig also clears out old photos that no gig uses.
     * A form can send its gig more than once, when the answer to a try that did work got lost: see storeNewGig.
     */
    async createGig(input: NewGigInput, fetchFn: typeof fetch = fetch): Promise<Gig> {
      const added = addedCover(input);
      let fromPlaylist: string | undefined;
      let made: Awaited<ReturnType<typeof storeNewGig>>;
      try {
        const clean = cleanGig(input, false);
        const form = formId(input.id);
        const attempt = checkAttempt(input.attempt);
        const url = checkSpotifyCover(input);
        await assertCoverExists(clean.cover);
        if (url && !coverAfter(clean, "")) fromPlaylist = await copyPlaylistCover(url, fetchFn);
        const gig = {
          name: clean.name!,
          date: clean.date!,
          start: clean.start ?? "",
          location: clean.location ?? "",
          setlist: clean.setlist!,
          cover: coverAfter(clean, "", fromPlaylist),
        };
        made = await storeNewGig(gig, form, attempt);
      } catch (e) {
        await dropUnusedCovers(added, fromPlaylist);
        throw e;
      }
      await dropOtherCovers([added, fromPlaylist, made.before], made.stored.cover);
      // The gig is saved whether or not this works.
      await clearUnusedCovers().catch(() => {});
      return toGig(made.stored);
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
          const seen = await readJson<StoredGig>(kv, `gigs/${id}`);
          if (seen) {
            checkVersion(seen.updatedAt, base, "gig", null);
            if (!coverAfter(cleanGig(patch, true, setlistOf(seen)), seen.cover)) fromPlaylist = await copyPlaylistCover(url, fetchFn);
          }
        }
        next = await modify<StoredGig>(kv, `gigs/${id}`, (cur) => {
          checkVersion(cur.updatedAt, base, "gig", null);
          const clean = cleanGig(patch, true, setlistOf(cur));
          before = cur.cover || undefined;
          return {
            id,
            name: clean.name ?? cur.name,
            date: clean.date ?? cur.date,
            start: clean.start ?? cur.start ?? "",
            location: clean.location ?? cur.location ?? "",
            setlist: clean.setlist ?? setlistOf(cur),
            cover: coverAfter(clean, cur.cover, fromPlaylist),
            updatedAt: nextStamp(cur.updatedAt),
            made: cur.made,
          };
        });
      } catch (e) {
        await dropUnusedCovers(added, fromPlaylist);
        // Send back the gig the way getGig shows it, so a reload and a conflict can't disagree.
        if (e instanceof ConflictError) throw new ConflictError(e.message, await getGig(id));
        throw e;
      }
      await dropOtherCovers([added, fromPlaylist, before], next?.cover);
      if (!next) throw new NotFoundError("gig not found");
      return toGig(next);
    },
    async deleteGig(id: string): Promise<void> {
      const stored = await readJson<StoredGig>(kv, `gigs/${id}`);
      if (stored === null) throw new NotFoundError("gig not found");
      await kv.delete(`gigs/${id}`);
      await dropCover(stored.cover);
    },

    async listTracks(): Promise<Track[]> {
      const tracks = await readAll<Track>(kv, "tracks/");
      return tracks
        .filter(isFinished)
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
      await writeJson(kv, `tracks/${track.id}`, track);
      return track;
    },
    async renameTrack(id: string, title: string): Promise<Track> {
      if (typeof title !== "string" || !title.trim()) throw new ValidationError("title is required");
      const clean = checkString("title", title.trim(), LIMITS.title);
      const t = await getTrack(id);
      if (!t) throw new NotFoundError("track not found");
      // Song first: it's the title people see, so a failure after this still shows the right name.
      if (t.songId) {
        await modify<Song>(kv, `songs/${t.songId}`, (song) => ({ ...song, title: clean, updatedAt: nextStamp(song.updatedAt) }));
      }
      const next = await setTrackTitle(id, clean);
      if (!next) throw new NotFoundError("track not found");
      return next;
    },
    /** Deletes uploads that never finished and are older than `maxAgeMs`. Returns how many were removed. */
    async purgeAbandonedTracks(maxAgeMs: number, now: number = Date.now()): Promise<number> {
      let removed = 0;
      for (const t of await readAll<Track>(kv, "tracks/")) {
        if (isFinished(t)) continue;
        if (now - Date.parse(t.createdAt) < maxAgeMs) continue;
        for (const k of await kv.list(`audio/${t.id}/`)) await kv.delete(k);
        await kv.delete(`tracks/${t.id}`);
        removed++;
      }
      return removed;
    },
    async putTrackPart(id: string, n: number, bytes: ArrayBuffer): Promise<void> {
      const t = await readJson<Track>(kv, `tracks/${id}`);
      if (!t) throw new NotFoundError("track not found");
      if (!Number.isInteger(n) || n < 0 || n >= t.parts) throw new ValidationError("part number out of range");
      if (bytes.byteLength > CHUNK_SIZE) throw new ValidationError("part is too large");
      await kv.setBytes(partKey(id, n), bytes);
      const counted = (await kv.list(`audio/${id}/`)).length;
      // On the recording as it is now, so a rename or link made meanwhile stays. The highest count wins: another part
      // landing at the same moment may have counted this one too.
      const now = await modify<Track>(kv, `tracks/${id}`, (latest) => ({ ...latest, uploadedParts: Math.max(latest.uploadedParts, counted) }));
      if (!now) {
        // Deleted while this part was on its way (the phone gave up on the upload): it must not come back.
        await kv.delete(partKey(id, n));
        throw new NotFoundError("track not found");
      }
      // The last part just landed: the recording becomes a song (also appears in the Songs list).
      if (isFinished(now)) await linkTrackSong(id);
    },
    async getTrackPart(id: string, n: number): Promise<ArrayBuffer | null> {
      return kv.getBytes(partKey(id, n));
    },
    /** A track that can be played: null if unknown or still uploading. */
    async getFinishedTrack(id: string): Promise<Track | null> {
      const t = await getTrack(id);
      return t && isFinished(t) ? t : null;
    },
    /**
     * The start of `span` in a finished track, as the bytes of one stored part (every part but the
     * last is `CHUNK_SIZE` long, as `createTrack` counts them). Null if the part is gone.
     */
    async readTrackSpan(track: Track, span: ByteSpan): Promise<{ bytes: ArrayBuffer; sent: ByteSpan } | null> {
      const slice = partSlice(span, CHUNK_SIZE);
      const part = await kv.getBytes(partKey(track.id, slice.part));
      if (!part) return null;
      if (part.byteLength < slice.offset + slice.length) {
        throw new Error(`part ${slice.part} of track ${track.id} is shorter than expected`);
      }
      return { bytes: part.slice(slice.offset, slice.offset + slice.length), sent: slice.sent };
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
