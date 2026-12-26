import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Track } from "../../shared/types";
import { trackAudioUrl } from "../upload";
import AudioCard from "./AudioCard";
import { useMedia } from "./useMedia";
import { useRoomFor } from "./useRoomFor";

/** The band recording that is playing, and where its song page is (none for a track not linked yet). */
export type NowPlayingTrack = { trackId: string; title: string; songId: string | null };

type NowPlayingApi = {
  now: NowPlayingTrack | null;
  /** Streams the track's mp3 in the card, from the start (again, if it is the one playing). The card says if it fails. */
  play: (track: Track) => void;
  /** Stops the song and removes the card. */
  stop: () => void;
  /** Keeps the card's title in step when the playing track is renamed. */
  retitle: (trackId: string, title: string) => void;
};

const NowPlayingContext = createContext<NowPlayingApi | null>(null);

export function useNowPlaying(): NowPlayingApi {
  const value = useContext(NowPlayingContext);
  if (!value) throw new Error("useNowPlaying needs a <NowPlayingProvider> above it");
  return value;
}

/** Tells Now playing whether a Save bar shows. Without a provider above it there is nothing to tell. */
const SaveBarContext = createContext<(shows: boolean) => void>(() => {});

/** Where a Save bar lies over the bottom of the page, as in styles.css. On a wider screen it is at the top. */
export const SAVE_BAR_AT_BOTTOM = "(max-width: 899px)";

/** For SaveBar: on a phone, Now playing is one line on top of it. */
export function useSaveBarShows() {
  const tell = useContext(SaveBarContext);
  useLayoutEffect(() => {
    tell(true);
    return () => tell(false);
  }, [tell]);
}

/**
 * Band recordings started on Original Songs play here, in one card that floats over every page: it lives above the routes, so changing
 * tab doesn't stop the song. One song at a time; the X stops it. Without an HQ open (`hqOpen`) there is no card: it plays
 * band data.
 */
export function NowPlayingProvider({ hqOpen, children }: { hqOpen: boolean; children: ReactNode }) {
  const [now, setNow] = useState<NowPlayingTrack | null>(null);
  // Counts presses of Play: each one gets a fresh player, so playing the same song again starts it over.
  const [plays, setPlays] = useState(0);
  const [saveBar, setSaveBar] = useState(false);

  // Room under every page, so the card never covers the last row.
  const showing = now !== null && hqOpen;
  useEffect(() => {
    if (!showing) return;
    document.body.classList.add("has-player");
    return () => document.body.classList.remove("has-player");
  }, [showing]);

  const api: NowPlayingApi = {
    now,
    play(track) {
      setPlays((n) => n + 1);
      setNow({ trackId: track.id, title: track.title, songId: track.songId ?? null });
    },
    stop() {
      setNow(null);
    },
    retitle(trackId, title) {
      setNow((n) => (n && n.trackId === trackId ? { ...n, title } : n));
    },
  };

  return (
    <NowPlayingContext.Provider value={api}>
      <SaveBarContext.Provider value={setSaveBar}>{children}</SaveBarContext.Provider>
      {showing && <NowPlayingCard key={plays} now={now} saveBar={saveBar} onClose={api.stop} />}
    </NowPlayingContext.Provider>
  );
}

function NowPlayingCard({ now, saveBar, onClose }: { now: NowPlayingTrack; saveBar: boolean; onClose: () => void }) {
  const barAtBottom = useMedia(SAVE_BAR_AT_BOTTOM);
  const card = useRoomFor<HTMLElement>("--player-h");
  const title = now.songId ? (
    <Link className="audio-card-title" to={`/songs/${now.songId}`}>{now.title}</Link>
  ) : (
    <strong className="audio-card-title">{now.title}</strong>
  );
  return (
    <AudioCard
      cardRef={card}
      className="now-playing"
      label="Now playing"
      title={title}
      oneLine={barAtBottom && saveBar}
      url={trackAudioUrl(now.trackId)}
      onClose={onClose}
    />
  );
}
