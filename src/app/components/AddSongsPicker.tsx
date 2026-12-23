import { useState } from "react";
import type { SongSummary } from "../../shared/types";
import { shownBandKey } from "./useSpelling";

interface Props {
  /** Songs not in the setlist yet, sorted by title. */
  songs: SongSummary[];
  busy: boolean;
  /** Reports the ticked songs, in the order they were ticked. Not a save: the page holds them until Save setlist. */
  onAdd: (ids: string[]) => void;
}

/** Search + checkboxes, so several songs can go into the setlist in one go. */
export default function AddSongsPicker({ songs, busy, onAdd }: Props) {
  const [query, setQuery] = useState("");
  // In the order they were ticked.
  const [picked, setPicked] = useState<string[]>([]);

  const q = query.trim().toLowerCase();
  const shown = songs.filter((s) => !q || s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q));

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  function add() {
    if (picked.length === 0 || busy) return;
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
      <ul className="add-songs-list">
        {shown.map((s) => (
          <li key={s.id}>
            <label className="add-songs-row">
              <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} />
              <span>{s.bandKey ? `${s.title} — ${shownBandKey(s)}` : s.title}</span>
              {s.hasChords === false && <span className="badge muted">No chords yet</span>}
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="muted">No matches.</li>}
      </ul>
      <button type="button" className="btn primary" disabled={busy || picked.length === 0} onClick={add}>
        {picked.length === 0 ? "Add songs" : `Add ${picked.length} ${picked.length === 1 ? "song" : "songs"}`}
      </button>
    </div>
  );
}
