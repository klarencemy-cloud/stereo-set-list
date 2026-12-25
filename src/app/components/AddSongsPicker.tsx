import { useState } from "react";
import { songsOver } from "../../shared/setlist";
import { matchesSearch } from "../../shared/songSearch";
import type { SetlistItem, SongSummary } from "../../shared/types";
import TooManySongs from "./TooManySongs";
import KeyChip from "./KeyChip";

interface Props {
  /** Songs not in the setlist yet, sorted by title. */
  songs: SongSummary[];
  /** The setlist as it is being edited: the ticked songs have to fit in it. */
  setlist: SetlistItem[];
  busy: boolean;
  /** Reports the ticked songs, in the order they were ticked. Not a save: the page holds them until Save setlist. */
  onAdd: (ids: string[]) => void;
}

/** Search + checkboxes, so several songs can go into the setlist in one go. */
export default function AddSongsPicker({ songs, setlist, busy, onAdd }: Props) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  const canAdd = !busy && picked.length > 0 && songsOver(picked.length, setlist) === 0;
  const shown = songs.filter((s) => matchesSearch(s, query));

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  function add() {
    if (!canAdd) return;
    onAdd(picked);
    setPicked([]);
    setQuery("");
  }

  if (songs.length === 0) return <p className="muted">Every song is already in the setlist.</p>;

  return (
    <div className="add-songs">
      <input
        type="search"
        className="input"
        aria-label="Find songs to add"
        placeholder="Find songs to add"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="list add-songs-list">
        {shown.map((s) => (
          <li key={s.id}>
            <label className="list-row add-songs-row">
              <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} />
              <span className="grow">{s.title}</span>
              <KeyChip song={s} before=" — " />
              {s.hasChords === false && <span className="badge missing">No chords yet</span>}
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="muted no-matches">No matches.</li>}
      </ul>
      <TooManySongs tickedCount={picked.length} setlist={setlist} />
      <button type="button" className="btn" disabled={!canAdd} onClick={add}>
        {picked.length === 0 ? "Add songs" : `Add ${picked.length} ${picked.length === 1 ? "song" : "songs"}`}
      </button>
    </div>
  );
}
