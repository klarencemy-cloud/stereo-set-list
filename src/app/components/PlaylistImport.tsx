import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { api } from "../api";
import { SPOTIFY_PAGE_TRACKS, parseTrackList, songMatchKey, songsByMatchKey, uniqueTracks, type PlaylistResult, type PlaylistTrack } from "../../shared/playlist";
import { songIdsOf } from "../../shared/setlist";
import type { SetlistItem, SongSummary } from "../../shared/types";
import { pressUnless } from "../off";
import { GigCover } from "./GigCover";
import { CopyIcon, ListIcon } from "./Icons";
import Outcome from "./Outcome";
import { PlaylistSkeleton } from "./Skeleton";
import TooManySongs from "./TooManySongs";
import { useFocusOnceGone } from "./useFocusOnceGone";
import { useIntoSight } from "./useIntoSight";
import { useSend } from "./useSend";

interface Props {
  /** Every song, to mark the tracks that are already in the Songs list. */
  songs: SongSummary[];
  /** The gig's whole setlist: its songs can't be added again, and the ticked ones have to fit beside them. */
  setlist: SetlistItem[];
  /** Whether the gig has a photo of its own: a playlist's picture never replaces one. */
  hasPhoto: boolean;
  /** Called with the ticked tracks (in playlist order) whenever the list or the ticks change. */
  onTicked: (tracks: PlaylistTrack[]) => void;
  /** Called with the playlist's picture while it would become the gig's photo, and with "" while none would. */
  onCover?: (url: string) => void;
  /** Called with whether there is anything here that leaving would lose: a pasted list, or a changed tick. */
  onChosen?: (chosen: boolean) => void;
  disabled?: boolean;
  /** The form it is in is hidden for now. Shown again, it still has what was entered, but not what was said about it. */
  away?: boolean;
  /** The box for the link, for a page that gives it the focus. */
  linkBox?: RefObject<HTMLInputElement>;
  /** It is a page of its own: what was found stands beside the form where there is room, and the page says when too many are ticked. */
  page?: boolean;
}

type Status = "in setlist" | "in Songs" | "new";

const BADGES: Record<Status, string> = { "in setlist": "badge plain", "in Songs": "badge", new: "badge new" };

/**
 * A Spotify playlist link (or a pasted "Title - Artist" list) shown as a ticked track list.
 * It never clears what was typed or ticked by itself: the parent removes it once its save worked.
 */
export default function PlaylistImport({ songs, setlist, hasPhoto, onTicked, onCover, onChosen, disabled = false, away = false, linkBox, page = false }: Props) {
  const [link, setLink] = useState("");
  const sending = useSend();
  useLayoutEffect(() => {
    if (!away) sending.refuse("");
  }, [away]);
  // Whether the paste box is there: the person asked for it, or it came by itself because the playlist didn't load.
  const [pasting, setPasting] = useState<"asked" | "offered" | null>(null);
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
  const cover = (!hasPhoto && !pasting && loaded?.cover) || "";
  useEffect(() => {
    onCoverRef.current?.(cover);
  }, [cover]);

  const untickedByHand = (t: PlaylistTrack) => statusOf(t) !== "in setlist" && unticked.has(songMatchKey(t.title, t.artist));
  // Also what isn't on show: a pasted list stays in its box when a playlist loads after it.
  const chosen = pasted.trim() !== "" || [...tracks, ...(loaded?.tracks ?? [])].some(untickedByHand);
  const onChosenRef = useRef(onChosen);
  onChosenRef.current = onChosen;
  useEffect(() => {
    onChosenRef.current?.(chosen);
  }, [chosen]);

  const pasteButton = useRef<HTMLButtonElement>(null);
  const pasteBox = useRef<HTMLTextAreaElement>(null);
  // For a box that comes by itself while Paste track list has the focus. One that is asked for has it from the start.
  useFocusOnceGone(!pasting, pasteBox);
  useFocusOnceGone(!!pasting, pasteButton);
  useIntoSight([pasting], undefined, [pasteBox]);

  function load() {
    if (!link.trim()) return;
    sending.send({
      toDo: "load a playlist",
      work: async () => {
        try {
          setLoaded(await api.readPlaylist(link.trim()));
          setPasting(null);
        } catch (e) {
          setPasting((was) => was ?? "offered");
          throw e;
        }
      },
    });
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

  const form = (
    <>
      <div className="import-row">
        <label className="field grow">
          Spotify playlist
          <input
            ref={linkBox}
            className="input"
            type="url"
            enterKeyHint="go"
            autoComplete="off"
            value={link}
            disabled={disabled}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              // It would send the form this is in.
              e.preventDefault();
              load();
            }}
            placeholder="https://open.spotify.com/playlist/..."
          />
        </label>
        <button type="button" className="btn" {...pressUnless(disabled || sending.busy || !link.trim(), load)}>
          {sending.busy ? "Loading..." : "Load"}
        </button>
      </div>
      <Outcome sending={sending} />
      {pasting ? (
        <label className="field">
          Paste track list
          <textarea
            ref={pasteBox}
            className="input"
            rows={6}
            value={pasted}
            disabled={disabled}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={"One per line: Title - Artist"}
            // On a touch screen too, though that opens the keyboard: who presses Paste track list asks for a box to type in.
            autoFocus={pasting === "asked"}
          />
        </label>
      ) : (
        <button ref={pasteButton} type="button" className="btn" {...pressUnless(disabled, () => setPasting("asked"))}>
          <CopyIcon size={18} />
          Paste track list
        </button>
      )}
    </>
  );
  const Name = page ? "h2" : "h3";
  const found = (
    <>
      {!pasting && loaded && (
        <div className="playlist-head">
          {cover && <GigCover key={cover} src={cover} size={56} />}
          <div className="grow">
            <Name>{loaded.name}</Name>
            {cover && <p className="muted">This playlist's picture becomes the gig's photo.</p>}
            {loaded.truncated && <p className="muted">Spotify only shows the first {SPOTIFY_PAGE_TRACKS} tracks.</p>}
          </div>
        </div>
      )}
      {sending.busy && tracks.length === 0 && <PlaylistSkeleton />}
      {tracks.length > 0 && (
        <ul className="list">
          {tracks.map((t) => {
            const k = songMatchKey(t.title, t.artist);
            const status = statusOf(t);
            const locked = status === "in setlist";
            return (
              <li key={k}>
                <label className={`list-row tick-row playlist-row ${locked ? "locked" : ""}`}>
                  <input
                    type="checkbox"
                    checked={!locked && !unticked.has(k)}
                    disabled={disabled || locked}
                    onChange={() => toggle(t)}
                  />
                  <span className="grow">
                    <strong className="block">{t.title}</strong>{" "}
                    {t.artist && <span className="block">{t.artist}</span>}
                  </span>{" "}
                  <span className={BADGES[status]}>{status}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  if (page) {
    return (
      <div className="playlist-columns">
        <div className="playlist-import">{form}</div>
        <section className="playlist-found" aria-label="Playlist">
          {found}
          {tracks.length === 0 && !sending.busy && (pasting || !loaded) && (
            <div className="playlist-wait">
              <ListIcon size={40} />
              <p>The playlist's songs show here.</p>
            </div>
          )}
        </section>
      </div>
    );
  }
  return (
    <>
      <div className="playlist-import">
        {form}
        {found}
      </div>
      <TooManySongs tickedCount={ticked.length} setlist={setlist} />
    </>
  );
}
