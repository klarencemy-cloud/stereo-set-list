import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { downloadFileName, loadTrackUrl } from "../upload";
import AudioCard, { useBlobUrl } from "./AudioCard";
import { useNowPlaying } from "./NowPlaying";

/**
 * A band recording's Play and Download on its song page. It plays here, in the same card as Now playing, but only
 * on this page: moving to another song stops it. Nothing is fetched until a button is pressed.
 */
export default function TrackPlayer({ trackId }: { trackId: string }) {
  const nowPlaying = useNowPlaying();
  const [url, swapUrl] = useBlobUrl();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function load(): Promise<{ url: string; title: string }> {
    const track = await api.getTrack(trackId);
    return { url: await loadTrackUrl(track), title: track.title };
  }

  async function play() {
    setError("");
    setBusy(true);
    try {
      const loaded = await load();
      if (!mountedRef.current) {
        // Song changed while loading; don't leak the blob URL.
        URL.revokeObjectURL(loaded.url);
        return;
      }
      // One song at a time: a Now playing song from another page stops.
      nowPlaying.stop();
      swapUrl(loaded.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setError("");
    setBusy(true);
    try {
      const loaded = await load();
      const a = document.createElement("a");
      a.href = loaded.url;
      a.download = downloadFileName(loaded.title);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(loaded.url), 10_000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="track-player">
      <div className="pill-row">
        <button type="button" className="pill" disabled={busy} onClick={play}>
          {busy ? "Loading…" : "Play"}
        </button>
        <button type="button" className="pill" disabled={busy} onClick={download}>
          Download
        </button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {url && <AudioCard label="Recording" url={url} onClose={() => swapUrl(null)} />}
    </div>
  );
}
