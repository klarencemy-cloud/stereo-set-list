import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { failureOf } from "../noSignal";
import { SPOTIFY_PAGE_TRACKS, parseTrackList, songMatchKey, songsByMatchKey, uniqueTracks, type PlaylistResult, type PlaylistTrack } from "../../shared/playlist";
import { songIdsOf, songsOver, songsThatFit } from "../../shared/setlist";
import type { SetlistItem, SongSummary } from "../../shared/types";
import { songCountText } from "./gigSongs";

interface Props {
  /** Every song, to mark the tracks that are already in the Songs list. */
  songs: SongSummary[];
  /** The gig's whole setlist: its songs can't be added again, and the ticked ones have to fit beside them. */
  setlist: SetlistItem[];
  /** Called with the ticked tracks (in playlist order) whenever the list or the ticks change. */
  onTicked: (tracks: PlaylistTrack[]) => void;
  /** Called with the loaded playlist's cover picture, or "" when there is none (or a pasted list is used instead). */
  onCover?: (url: string) => void;
  disabled?: boolean;
}

/** What is said while more songs are ticked than the setlist has room for. */
function tooManyText(tickedCount: number, setlist: SetlistItem[]): string {
  const over = songsOver(tickedCount, setlist);
  if (over === 0) return "";
  const room = songsThatFit(setlist);
  if (room === 0) return "This setlist is full, so no more songs fit.";
  const fits =
    setlist.length === 0
      ? `A setlist can hold ${songCountText(room)}.`
      : `Only ${room} more ${room === 1 ? "song fits" : "songs fit"} in this setlist.`;
  return `${fits} Untick ${songCountText(over)} to go on.`;
}

type Status = "in setlist" | "in Songs" | "new";

/**
 * A Spotify playlist link (or a pasted "Title - Artist" list) shown as a ticked track list.
 * It never clears what was typed or ticked by itself: the parent removes it once its save worked.
 */
export default function PlaylistImport({ songs, setlist, onTicked, onCover, disabled = false }: Props) {
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [loaded, setLoaded] = useState<PlaylistResult | null>(null);
  // Match keys of tracks the user unticked; everything else starts ticked.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());

  const tracks = useMemo(
    () => uniqueTracks(pasting ? parseTrackList(pasted) : (loaded?.tracks ?? [])),
    [pasting, pasted, loaded],
  );
  const statusOf = useMemo(() => {
    const byKey = songsByMatchKey(songs);
    const inSetlist = new Set(songIdsOf(setlist));
    return (t: PlaylistTrack): Status => {
      const id = byKey.get(songMatchKey(t.title, t.artist))?.id;
      if (id === undefined) return "new";
      return inSetlist.has(id) ? "in setlist" : "in Songs";
    };
  }, [songs, setlist]);
  const ticked = useMemo(
    () => tracks.filter((t) => statusOf(t) !== "in setlist" && !unticked.has(songMatchKey(t.title, t.artist))),
    [tracks, statusOf, unticked],
  );

  const tooMany = tooManyText(ticked.length, setlist);

  // Parents pass new functions and setlists on every render, so report only when the ticked tracks
  // themselves change; otherwise a parent that stores them would re-render us forever.
  const onTickedRef = useRef(onTicked);
  onTickedRef.current = onTicked;
  const tickedSignature = JSON.stringify(ticked);
  useEffect(() => {
    onTickedRef.current(JSON.parse(tickedSignature) as PlaylistTrack[]);
  }, [tickedSignature]);

  const onCoverRef = useRef(onCover);
  onCoverRef.current = onCover;
  const cover = (!pasting && loaded?.cover) || "";
  useEffect(() => {
    onCoverRef.current?.(cover);
  }, [cover]);

  async function load() {
    if (!link.trim() || loading) return;
    setLoading(true);
    setError("");
    try {
      setLoaded(await api.readPlaylist(link.trim()));
      setPasting(false);
    } catch (e) {
      setError(failureOf(e, "load a playlist"));
      setPasting(true);
    } finally {
      setLoading(false);
    }
  }

  function toggle(t: PlaylistTrack) {
    const k = songMatchKey(t.title, t.artist);
    setUnticked((u) => {
      const next = new Set(u);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  return (
    <div className="playlist-import">
      <label className="field">
        Spotify playlist
        <input
          className="input"
          type="url"
          value={link}
          disabled={disabled}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://open.spotify.com/playlist/..."
        />
      </label>
      <div className="row">
        <button type="button" className="btn" disabled={disabled || loading || !link.trim()} onClick={load}>
          {loading ? "Loading..." : "Load"}
        </button>
        {!pasting && (
          <button type="button" className="btn" disabled={disabled} onClick={() => setPasting(true)}>
            Paste track list
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {pasting && (
        <label className="field">
          Paste track list
          <textarea
            className="input"
            rows={6}
            value={pasted}
            disabled={disabled}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={"One per line: Title - Artist"}
          />
        </label>
      )}
      {!pasting && loaded && <h3>{loaded.name}</h3>}
      {!pasting && loaded?.truncated && <p className="muted">Spotify only shows the first {SPOTIFY_PAGE_TRACKS} tracks.</p>}
      {tracks.length > 0 && (
        <ul className="add-songs-list">
          {tracks.map((t) => {
            const k = songMatchKey(t.title, t.artist);
            const status = statusOf(t);
            const locked = status === "in setlist";
            return (
              <li key={k}>
                <label className="add-songs-row">
                  <input
                    type="checkbox"
                    checked={!locked && !unticked.has(k)}
                    disabled={disabled || locked}
                    onChange={() => toggle(t)}
                  />
                  <span>{t.artist ? `${t.title} — ${t.artist}` : t.title}</span>{" "}
                  <span className="muted">{status}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {/* Always there, so a screen reader reads the words when they come. */}
      <div role="status">{tooMany && <p className="error">{tooMany}</p>}</div>
    </div>
  );
}
