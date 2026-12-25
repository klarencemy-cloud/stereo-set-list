import type { SongSummary } from "./types.js";

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Whether a song's title or artist holds what was typed in a search box. */
export function matchesSearch(song: Pick<SongSummary, "title" | "artist">, typed: string): boolean {
  const wanted = plain(typed.trim());
  return plain(song.title).includes(wanted) || plain(song.artist).includes(wanted);
}
