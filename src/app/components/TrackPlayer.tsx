import { useState } from "react";
import { api } from "../api";
import { failureOf } from "../noSignal";
import { downloadTrack, trackAudioUrl } from "../upload";
import AudioCard from "./AudioCard";
import { DownloadIcon, PlayIcon } from "./Icons";
import { useNowPlaying } from "./NowPlaying";
import { useHere } from "./useHere";
import Note from "./Note";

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
  const here = useHere();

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
      await downloadTrack(await api.getTrack(trackId));
    } catch (e) {
      if (here.current) setError(failureOf(e, "download a recording"));
    } finally {
      if (here.current) setBusy(false);
    }
  }

  return (
    <div className="track-player">
      <div className="actions">
        <button type="button" className="btn" onClick={play}>
          <PlayIcon size={18} />
          Play recording
        </button>
        <button type="button" className="btn" disabled={busy} onClick={download}>
          <DownloadIcon size={18} />
          {busy ? "Downloading…" : "Download"}
        </button>
      </div>
      <Note kind="bad">{error}</Note>
      {plays > 0 && (
        <AudioCard key={plays} label="Recording" url={trackAudioUrl(trackId)} onClose={() => setPlays(0)} />
      )}
    </div>
  );
}
