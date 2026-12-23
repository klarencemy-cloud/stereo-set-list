import { useState } from "react";
import { Link } from "react-router-dom";
import { useList } from "../listCache";
import { usePageTitle } from "../components/usePageTitle";
import { shownBandKey } from "../components/useSpelling";
import { ChevronRightIcon, PlusIcon, SearchIcon } from "../components/Icons";
import { SongsSkeleton } from "../components/Skeleton";
import type { SongSummary } from "../../shared/types";

/** The filter chips, over the list the page already has (no extra request). */
const FILTERS = [
  { key: "all", label: "All", keep: () => true },
  // An original song is one with an mp3 on Original Songs; a cover is any other.
  { key: "covers", label: "Covers", keep: (s: SongSummary) => !s.trackId },
  { key: "originals", label: "Originals", keep: (s: SongSummary) => !!s.trackId },
  { key: "no-chords", label: "No chords", keep: (s: SongSummary) => s.hasChords === false },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

export default function SongsPage() {
  usePageTitle("Songs");
  const { list: songs, error } = useList("songs");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const q = query.trim().toLowerCase();
  const keep = FILTERS.find((f) => f.key === filter)!.keep;
  const shown = (songs ?? [])
    .filter((s) => !q || s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q))
    .filter(keep)
    .sort((a, b) => a.title.localeCompare(b.title));

  return (
    <main className="page songs-page">
      <div className="row">
        <h1>Songs</h1>
        <Link className="btn primary" to="/songs/new">
          <PlusIcon size={18} />
          Add song
        </Link>
      </div>
      <label className="search-box">
        <SearchIcon size={18} />
        <input
          type="search"
          placeholder="Search title or artist"
          aria-label="Search songs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="chip-row" role="group" aria-label="Filter songs">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" className="chip" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {songs === null && !error && <SongsSkeleton />}
      {songs !== null && shown.length === 0 && (
        <p className="muted">{songs.length === 0 ? "No songs yet. Add the first one." : "No matches."}</p>
      )}
      <ul className="list">
        {shown.map((s) => (
          <li key={s.id}>
            <Link className="list-row song-row" to={`/songs/${s.id}`}>
              <span className="grow">
                <strong>{s.title}</strong>
                {s.artist && <span className="muted block">{s.artist}</span>}
                {s.trackId && <span className="badge">Original</span>}
                {s.hasChords === false && <span className="badge muted">No chords yet</span>}
              </span>
              {s.bandKey && <span className="key-chip">{shownBandKey(s)}</span>}
              <ChevronRightIcon />
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
