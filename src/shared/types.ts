export interface Song {
  id: string;
  title: string;
  artist: string;
  sourceUrl: string | null;
  originalKey: string;
  bandKey: string;
  capo: number;
  content: string;
  /** Tempo in beats per minute (30-300), or null when nobody has set it. Missing on songs saved before it existed. */
  bpm: number | null;
  /** Beats in a bar (2-7), or null when unknown. Missing on songs saved before it existed. */
  beatsPerBar: number | null;
  /**
   * The song's original recording on Spotify, as a track id; "" when nobody has added one. Optional
   * because offline copies and older clients don't have it; the server always returns it.
   */
  spotifyTrackId?: string;
  /**
   * YouTube videos that help the band learn or play the song, at most MAX_REFERENCE_VIDEOS, the first
   * one shown first; [] when there are none. Optional for the same reason as spotifyTrackId.
   */
  referenceVideos?: ReferenceVideo[];
  /** The mp3 of an original song. Set by the server only; missing on regular songs. */
  trackId?: string | null;
  updatedAt: string;
}
export interface ReferenceVideo {
  videoId: string;
  /** Seconds into the video to start at; 0 for the beginning. */
  start: number;
  /** "" when YouTube didn't say and nobody typed one; the page then numbers it. */
  title: string;
}
export const MAX_REFERENCE_VIDEOS = 5;

export type SongInput =Omit<Song, "id" | "updatedAt" | "trackId">;
/** What the song list returns: everything except the chord sheet, plus whether it has one. */
export type SongSummary = Omit<Song, "content"> & {
  /** False when the chord sheet is empty. Missing on copies saved before this field existed. */
  hasChords?: boolean;
};

export type SetlistItem =
  | { type: "song"; songId: string; note?: string }
  | { type: "break"; id: string; label: string };

export interface Gig {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  /** When it starts, "19:00"; "" when nobody has said. Optional, as `location` is, for the same reason as `cover`. */
  start?: string;
  location?: string;
  setlist: SetlistItem[];
  /** Derived from `setlist`, read-only. Kept so offline copies and older clients keep working. */
  songIds: string[];
  /**
   * The gig cover photo: the id it is stored under (served at /api/hq/:hqId/covers/:id), "" when the gig has none.
   * Optional because offline copies and older clients don't have it; the server always returns it.
   */
  cover?: string;
  /** Changes on every save; what a client sends back as `baseVersion`. Missing on gigs saved before versions existed. */
  updatedAt?: string;
}
export interface GigInput {
  name: string;
  date: string;
  start?: string;
  location?: string;
  setlist?: SetlistItem[];
  /** An uploaded photo's id (POST /api/hq/:hqId/covers), or "" to remove the cover photo. */
  cover?: string;
  /**
   * The cover of the Spotify playlist the songs came from. The server copies it, but only when the gig
   * would otherwise have no cover photo: a photo a bandmate added always wins.
   */
  spotifyCover?: string;
}
export interface NewGigInput extends GigInput {
  /** A UUID that a form keeps for all its tries, so that sending it again makes no second gig. */
  id?: string;
  /** Which of those tries this is, counted from 1: an earlier one can have made the gig already. */
  attempt?: number;
}

/** Largest gig cover photo the server keeps, after the phone has shrunk it. */
export const MAX_COVER_BYTES = 5 * 1024 * 1024;

/**
 * Sent with an update: the `updatedAt` the client loaded. The server answers 409 instead of
 * saving if the record changed since. Leave it out to save regardless (older clients).
 */
export interface BaseVersion {
  baseVersion?: string;
}

export interface Track {
  id: string;
  title: string;
  size: number;
  parts: number;
  uploadedParts: number;
  /** The song page for this recording. Missing on tracks uploaded before songs were linked. */
  songId?: string | null;
  createdAt: string;
}

/** What the Ultimate Guitar import finds: no band key, and no tempo (the page doesn't give one). */
export type ImportedSong = Omit<SongInput, "bandKey" | "bpm" | "beatsPerBar">;

/** The highest fret a capo can be set to; 0 is no capo. */
export const MAX_CAPO = 12;

/** The most the server takes: characters in a text, or songs and items in a setlist. A text box can use the same number for its maxLength. */
export const LIMITS = {
  title: 200,
  artist: 200,
  sourceUrl: 500,
  content: 100_000,
  gigName: 200,
  eventTitle: 100,
  location: 200,
  eventNotes: 2000,
  categoryName: 30,
  gigSongs: 100,
  setlistItems: 150,
  note: 200,
  breakLabel: 100,
  videoTitle: 200,
  displayName: 40,
  hqName: 60,
  email: 255,
} as const;

/** How long a password may be: at least `min` letters, at most `max` bytes (a plain letter is one). */
export const PASSWORD = { min: 8, max: 72 } as const;

export const CHUNK_SIZE = 3_145_728;
export const MAX_AUDIO_BYTES = 26_214_400;
/** Said when a picked file isn't a picture: by the phone when it can't open it, and by the server when it isn't one. */
export const COULD_NOT_READ_PHOTO = "Couldn't read that photo. Try a JPEG or PNG.";
