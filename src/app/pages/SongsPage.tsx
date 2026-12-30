import { useState } from "react";
import { Link } from "react-router-dom";
import { useList } from "../listCache";
import { useFocusAlong } from "../components/useFocusAlong";
import { usePageTitle } from "../components/usePageTitle";
import KeyChip from "../components/KeyChip";
import { ChevronRightIcon, PlusIcon, SearchIcon } from "../components/Icons";
import { SongsSkeleton } from "../components/Skeleton";
import { matchesSearch } from "../../shared/songSearch";
import type { SongSummary } from "../../shared/types";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

const noChords = (song: SongSummary) => song.hasChords === false;

const FILTERS = [
  { key: "all", label: "All", keep: () => true },
  // An original song is one with an mp3 on Original Songs; a cover is any other.
  { key: "covers", label: "Covers", keep: (s: SongSummary) => !s.trackId },
  { key: "originals", label: "Originals", keep: (s: SongSummary) => !!s.trackId },
  { key: "no-chords", label: "No chords", keep: noChords },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

export default function SongsPage() {
  usePageTitle("Songs");
  const { list: songs, error } = useList("songs");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const keep = FILTERS.find((f) => f.key === filter)!.keep;
  const shown = (songs ?? [])
    .filter((s) => matchesSearch(s, query))
    .filter(keep)
    .sort((a, b) => a.title.localeCompare(b.title));

  const noSongs = songs !== null && songs.length === 0;
  const addSongPlace = useFocusAlong<HTMLAnchorElement>(noSongs);
  const addSong = (
    <Link {...addSongPlace} className="btn primary" to="/songs/new">
      <PlusIcon size={18} />
      Add song
    </Link>
  );

  return (
    <main className="page wide-page songs-page">
      <div className="row page-head">
        <h1>Songs</h1>
        {/* With no songs yet, the one Add song is in the box that says so. */}
        {!noSongs && addSong}
      </div>
      <OfflineNote loaded={!error} />
      <div className="song-find">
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
      </div>
      <Note kind="bad">{error}</Note>
      {songs === null && !error && <SongsSkeleton />}
      {noSongs && (
        <div className="empty">
          <p>No songs yet. Add the first one.</p>
          {addSong}
        </div>
      )}
      {!noSongs && songs !== null && shown.length === 0 && <p className="empty muted">No matches.</p>}
      <ul className="list">
        {shown.map((s) => (
          <li key={s.id}>
            <Link className="list-row song-row" to={`/songs/${s.id}`}>
              <span className="grow song-text">
                <strong>{s.title}</strong>
                <span className="song-under">
                  {/* There even when empty: on a computer it holds the artist's column. */}
                  <span className="song-who">
                    {s.artist && <span>{s.artist}</span>}
                    {s.trackId && <span className="badge">Original</span>}
                  </span>
                  {noChords(s) && <span className="badge missing">No chords yet</span>}
                </span>
              </span>
              <KeyChip song={s} />
              <ChevronRightIcon />
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
