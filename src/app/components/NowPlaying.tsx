import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Track } from "../../shared/types";
import { trackAudioUrl } from "../upload";
import AudioCard from "./AudioCard";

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

/**
 * Band recordings started on Original Songs play here, in one card that floats over every page: it lives above the routes, so changing
 * tab doesn't stop the song. One song at a time; the X stops it. Without an HQ open (`hqOpen`) there is no card: it plays
 * band data.
 */
export function NowPlayingProvider({ hqOpen, children }: { hqOpen: boolean; children: ReactNode }) {
  const [now, setNow] = useState<NowPlayingTrack | null>(null);
  // Counts presses of Play: each one gets a fresh player, so playing the same song again starts it over.
  const [plays, setPlays] = useState(0);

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
      {children}
      {showing && <NowPlayingCard key={plays} now={now} onClose={api.stop} />}
    </NowPlayingContext.Provider>
  );
}

function NowPlayingCard({ now, onClose }: { now: NowPlayingTrack; onClose: () => void }) {
  const title = now.songId ? (
    <Link className="audio-card-title plain-link" to={`/songs/${now.songId}`}>{now.title}</Link>
  ) : (
    <strong className="audio-card-title">{now.title}</strong>
  );
  return <AudioCard className="now-playing" label="Now playing" title={title} url={trackAudioUrl(now.trackId)} onClose={onClose} />;
}
