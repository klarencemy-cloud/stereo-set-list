import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Track } from "../../shared/types";
import { loadTrackUrl } from "../upload";
import AudioCard, { useBlobUrl } from "./AudioCard";

/** The band recording that is playing, and where its song page is (none for a track not linked yet). */
export type NowPlayingTrack = { trackId: string; title: string; songId: string | null };

type NowPlayingApi = {
  now: NowPlayingTrack | null;
  /** Loads the track's mp3 and plays it in the card. Rejects if it can't be loaded; the caller shows why. */
  play: (track: Track) => Promise<void>;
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
 * tab doesn't stop the song. One song at a time; the X stops it.
 */
export function NowPlayingProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState<NowPlayingTrack | null>(null);
  const [url, swapUrl] = useBlobUrl();
  // Counts play requests, so a slow load can't replace a song picked after it.
  const latest = useRef(0);

  // Room under every page, so the card never covers the last row.
  const showing = now !== null;
  useEffect(() => {
    if (!showing) return;
    document.body.classList.add("has-player");
    return () => document.body.classList.remove("has-player");
  }, [showing]);

  const api: NowPlayingApi = {
    now,
    async play(track) {
      const request = ++latest.current;
      const loaded = await loadTrackUrl(track);
      if (request !== latest.current) {
        URL.revokeObjectURL(loaded);
        return;
      }
      swapUrl(loaded);
      setNow({ trackId: track.id, title: track.title, songId: track.songId ?? null });
    },
    stop() {
      latest.current++;
      swapUrl(null);
      setNow(null);
    },
    retitle(trackId, title) {
      setNow((n) => (n && n.trackId === trackId ? { ...n, title } : n));
    },
  };

  return (
    <NowPlayingContext.Provider value={api}>
      {children}
      {now && url && <NowPlayingCard now={now} url={url} onClose={api.stop} />}
    </NowPlayingContext.Provider>
  );
}

function NowPlayingCard({ now, url, onClose }: { now: NowPlayingTrack; url: string; onClose: () => void }) {
  const title = now.songId ? (
    <Link className="audio-card-title plain-link" to={`/songs/${now.songId}`}>{now.title}</Link>
  ) : (
    <strong className="audio-card-title">{now.title}</strong>
  );
  return <AudioCard className="now-playing" label="Now playing" title={title} url={url} onClose={onClose} />;
}
