import { useRef, useState, type CSSProperties } from "react";
import { songIdsOf, songsOver } from "../../shared/setlist";
import { matchesSearch } from "../../shared/songSearch";
import type { SetlistItem, SongSummary } from "../../shared/types";
import TooManySongs from "./TooManySongs";
import KeyChip from "./KeyChip";
import { SearchIcon } from "./Icons";
import { useFocusOnceGone } from "./useFocusOnceGone";
import { pressUnless } from "../off";

/** What is searched for, and the songs ticked in the order they were ticked. */
export function useTicks() {
  return useState<{ query: string; picked: string[] }>({ query: "", picked: [] });
}

/** The songs that can be added: those not in the setlist yet, sorted by title. */
export function songsToAdd(songs: Map<string, SongSummary>, setlist: SetlistItem[]): SongSummary[] {
  const inSetlist = new Set(songIdsOf(setlist));
  return [...songs.values()].filter((s) => !inSetlist.has(s.id)).sort((a, b) => a.title.localeCompare(b.title));
}

/** The ticked songs that can still be added: a bandmate's setlist, once reloaded, can hold one that was ticked. */
export function tickedAmong(picked: string[], songs: SongSummary[]): string[] {
  return picked.filter((id) => songs.some((s) => s.id === id));
}

interface Props {
  /** Songs not in the setlist yet, sorted by title. */
  songs: SongSummary[];
  /** The setlist as it is being edited: the ticked songs have to fit in it. */
  setlist: SetlistItem[];
  busy: boolean;
  /** Held by the caller, so they stay while the picker moves from a sheet to beside the list. */
  ticks: ReturnType<typeof useTicks>;
  /** Its button is the main one, as in a sheet. */
  primary?: boolean;
  /** Reports the ticked songs, in the order they were ticked. Not a save: the page holds them until Save setlist. */
  onAdd: (ids: string[]) => void;
}

/** Search + checkboxes, so several songs can go into the setlist in one go. */
export default function AddSongsPicker({ songs, setlist, busy, ticks: [ticks, setTicks], primary, onAdd }: Props) {
  const { query } = ticks;
  const picked = tickedAmong(ticks.picked, songs);
  // The last songs went in: the button that had the focus is gone with the list.
  const allIn = useRef<HTMLParagraphElement>(null);
  useFocusOnceGone(songs.length > 0, allIn);

  const canAdd = !busy && picked.length > 0 && songsOver(picked.length, setlist) === 0;
  const shown = songs.filter((s) => matchesSearch(s, query));

  function toggle(id: string) {
    setTicks((t) => ({ ...t, picked: t.picked.includes(id) ? t.picked.filter((x) => x !== id) : [...t.picked, id] }));
  }

  function add() {
    if (!canAdd) return;
    setTicks({ query: "", picked: [] });
    onAdd(picked);
  }

  if (songs.length === 0) return <p className="muted" ref={allIn} tabIndex={-1}>Every song is already in the setlist.</p>;

  return (
    <div className="add-songs">
      <label className="search-box">
        <SearchIcon size={18} />
        <input
          type="search"
          aria-label="Find songs to add"
          placeholder="Find songs to add"
          value={query}
          onChange={(e) => setTicks((t) => ({ ...t, query: e.target.value }))}
        />
      </label>
      <ul className="list add-songs-list" style={{ "--songs": songs.length } as CSSProperties}>
        {shown.map((s) => (
          <li key={s.id}>
            <label className="list-row tick-row">
              <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} />
              <span className="grow">{s.title}</span>
              <span className="tick-row-end">
                {s.hasChords === false && <span className="badge missing">No chords yet</span>}
                <KeyChip song={s} />
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="muted no-matches">No matches.</li>}
      </ul>
      <TooManySongs tickedCount={picked.length} setlist={setlist} />
      <div className="add-songs-foot">
        <button type="button" className={primary ? "btn big primary" : "btn big"} {...pressUnless(!canAdd, add)}>
          {picked.length === 0 ? "Add songs" : `Add ${picked.length} ${picked.length === 1 ? "song" : "songs"}`}
        </button>
      </div>
    </div>
  );
}
