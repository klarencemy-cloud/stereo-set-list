import { transposeContent } from "./sheet.js";
import type { Spelling } from "./transpose.js";
import type { Song, SongInput, SongSummary } from "./types.js";

// Typed so that a field added to SongInput and forgotten here fails the build.
const IS_SONG_FIELD: Record<keyof SongInput, true> = {
  title: true,
  artist: true,
  sourceUrl: true,
  originalKey: true,
  bandKey: true,
  capo: true,
  content: true,
  bpm: true,
  beatsPerBar: true,
  spotifyTrackId: true,
  referenceVideos: true,
};
/** Every field the band can fill in: what the form compares and sends, and what the server checks and stores. */
export const SONG_FIELDS = Object.keys(IS_SONG_FIELD) as readonly (keyof SongInput)[];

/** Fields added after the first songs were saved: a stored song may lack them. */
export type LaterFields = Required<Pick<Song, "bpm" | "beatsPerBar" | "spotifyTrackId" | "referenceVideos">>;

/**
 * A song with every field there. One saved before a field existed (or an offline copy, or one sent by an older
 * client) lacks it: that means nobody has filled it in, never a made-up value.
 */
export function fillMissingFields<T extends Partial<LaterFields>>(song: T): T & LaterFields {
  return {
    ...song,
    bpm: song.bpm ?? null,
    beatsPerBar: song.beatsPerBar ?? null,
    spotifyTrackId: song.spotifyTrackId ?? "",
    referenceVideos: song.referenceVideos ?? [],
  };
}

/** Whether the song has something to play in its Listen sheet. */
export function hasListen(song: Partial<LaterFields>): boolean {
  const { spotifyTrackId, referenceVideos } = fillMissingFields(song);
  return !!spotifyTrackId || referenceVideos.length > 0;
}

/**
 * Makes the two keys agree. A song may have no key yet (an original nobody has worked out, or a
 * song imported from a playlist before its chords); then the band key is empty too. A song that
 * gets a key but no band key starts in its original key.
 */
export function withKeys<T extends Pick<Song, "originalKey" | "bandKey">>(song: T): T {
  if (song.originalKey === "") return { ...song, bandKey: "" };
  return song.bandKey === "" ? { ...song, bandKey: song.originalKey } : song;
}

/** A song as it appears in lists: no sheet, just whether it has one. Every list goes through this. */
export function toSongSummary({ content, ...rest }: Song): SongSummary {
  return { ...rest, hasChords: content.trim() !== "" };
}

/** The song's tempo, unknown (or missing, on an older copy) as null. */
export function songTempo(song: Pick<Song, "bpm" | "beatsPerBar">): { bpm: number | null; beatsPerBar: number | null } {
  const { bpm, beatsPerBar } = fillMissingFields(song);
  return { bpm, beatsPerBar };
}

/**
 * The sheet as it is read: in the band key, spelled as this device chose. A stored key that can't be read leaves the
 * sheet as written, with `keyUnknown` set, rather than fail.
 */
export function shownSheet(
  song: Pick<Song, "content" | "originalKey" | "bandKey">,
  spelling: Spelling | null,
): { content: string; keyUnknown: boolean } {
  try {
    return { content: transposeContent(song.content, song.originalKey, song.bandKey, spelling), keyUnknown: false };
  } catch {
    return { content: song.content, keyUnknown: true };
  }
}

/** Whether shownSheet would say so of a song whose sheet isn't here. */
export function keyIsUnknown(song: Pick<Song, "originalKey" | "bandKey">): boolean {
  return shownSheet({ ...song, content: "" }, null).keyUnknown;
}
