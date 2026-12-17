import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { downloadFileName, loadTrackUrl, trackAudioUrl } from "../upload";
import AudioCard from "./AudioCard";
import { useNowPlaying } from "./NowPlaying";

/**
 * A band recording's Play and Download on its song page. It plays here, in the same card as Now playing, but only
 * on this page: moving to another song stops it. Nothing is fetched until a button is pressed.
 * Play streams it (it starts after the first few hundred KB); Download fetches the whole file.
 */
export default function TrackPlayer({ trackId }: { trackId: string }) {
  const nowPlaying = useNowPlaying();
  // Counts presses of Play (0: not playing). Each gets a fresh player, so Play again starts the song over.
  const [plays, setPlays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function play() {
    setError("");
    // One song at a time: a Now playing song from another page stops.
    nowPlaying.stop();
    setPlays((n) => n + 1);
  }

  async function download() {
    setError("");
    setBusy(true);
    try {
      const track = await api.getTrack(trackId);
      const url = await loadTrackUrl(track);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadFileName(track.title);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      if (mountedRef.current) setError((e as Error).message);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <div className="track-player">
      <div className="pill-row">
        <button type="button" className="pill" onClick={play}>
          Play
        </button>
        <button type="button" className="pill" disabled={busy} onClick={download}>
          {busy ? "Downloading…" : "Download"}
        </button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {plays > 0 && (
        <AudioCard key={plays} label="Recording" url={trackAudioUrl(trackId)} onClose={() => setPlays(0)} />
      )}
    </div>
  );
}
