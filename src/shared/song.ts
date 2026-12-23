import { transposeContent } from "./sheet.js";
import type { Spelling } from "./transpose.js";
import type { Song, SongSummary } from "./types.js";

/** A song as it appears in lists: no sheet, just whether it has one. Every list goes through this. */
export function toSongSummary({ content, ...rest }: Song): SongSummary {
  return { ...rest, hasChords: content.trim() !== "" };
}

/**
 * The song's tempo, unknown as null. Copies saved before the fields existed (offline, or an older
 * server) have them missing; this reads that as unknown too.
 */
export function songTempo(song: Pick<Song, "bpm" | "beatsPerBar">): { bpm: number | null; beatsPerBar: number | null } {
  return { bpm: song.bpm ?? null, beatsPerBar: song.beatsPerBar ?? null };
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
