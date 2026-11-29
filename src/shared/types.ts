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
  setlist: SetlistItem[];
  /** Derived from `setlist`, read-only. Kept so offline copies and older clients keep working. */
  songIds: string[];
  /** Changes on every save; what a client sends back as `baseVersion`. Missing on gigs saved before versions existed. */
  updatedAt?: string;
}
export interface GigInput {
  name: string;
  date: string;
  setlist?: SetlistItem[];
}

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

/** Audio is uploaded in chunks of at most this many bytes. */
export const CHUNK_SIZE = 3_145_728;
/** Largest accepted audio file. */
export const MAX_AUDIO_BYTES = 26_214_400;
