import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type Ref } from "react";
import { CloseIcon, MutedIcon, PauseIcon, PlayIcon, VolumeIcon } from "./Icons";
import { useSetting } from "./deviceSetting";
import Note from "./Note";

const isVolume = (v: unknown) => typeof v === "number" && v >= 0 && v <= 1;

/**
 * iPhones and iPads ignore a page's volume (only their own buttons change it), so there the slider would do
 * nothing: it is left out and Mute stays.
 */
let volumeWorks: boolean | null = null;
function canSetVolume(): boolean {
  if (volumeWorks === null) {
    try {
      const probe = document.createElement("audio");
      probe.volume = 0.5;
      volumeWorks = probe.volume === 0.5;
    } catch {
      volumeWorks = false;
    }
  }
  return volumeWorks;
}

/** Said in the card when the stream can't be fetched or played (offline, say). */
export const COULD_NOT_PLAY = "Couldn't play the recording. Check the connection and try again.";

export const VOLUME_KEY = "stereo-set:audio-volume";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The one look for playing a band recording: play/pause, time, a seek bar and an X that stops it. Used inline on
 * the song's page and floating as Now playing; the caller decides where it sits (className), what X does and whether
 * it is one line. Its shape can change while it plays: the player itself stays the same one.
 */
export default function AudioCard({
  url,
  label,
  title,
  oneLine = false,
  className = "",
  cardRef,
  onClose,
}: {
  url: string;
  /** The region's name for screen readers. */
  label: string;
  className?: string;
  cardRef?: Ref<HTMLElement>;
  onClose: () => void;
} & (
  | {
      /** Shown above the controls; left out where the page already names the song. */
      title: ReactElement;
      /** Only play/pause, the title, the time and the X, in that order for the Tab key too. */
      oneLine?: boolean;
    }
  | { title?: undefined; oneLine?: undefined }
)) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  // The volume is kept on this device for every song; mute is only for this one.
  const [volume, setVolume] = useSetting(VOLUME_KEY, 1, isVolume);
  const [muted, setMuted] = useState(false);
  const [failed, setFailed] = useState(false);
  /** Where a player that failed partway goes on from, once it has loaded again. */
  const resumeAt = useRef(0);

  useEffect(() => {
    if (!audio.current) return;
    audio.current.volume = volume;
    audio.current.muted = muted;
  }, [volume, muted, url]);

  // A new song starts from the beginning, with sound.
  useEffect(() => {
    setTime(0);
    setDuration(0);
    setMuted(false);
    setFailed(false);
    resumeAt.current = 0;
  }, [url]);

  // A change of shape makes a new button of play/pause: it takes the keyboard over from the old one, still there now.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const toggleHadFocus = toggleRef.current === document.activeElement;
  useLayoutEffect(() => {
    if (toggleHadFocus) toggleRef.current?.focus();
  }, [oneLine]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (failed) {
      // A player that failed stays failed until it is loaded afresh: playing it again would do nothing.
      setFailed(false);
      // 0 after a try that failed too (loading starts the time over): then the place it was given still stands.
      resumeAt.current = time || resumeAt.current;
      a.load();
      void a.play()?.catch(() => {});
      return;
    }
    if (a.paused) void a.play()?.catch(() => {});
    else a.pause();
  };

  const toggleButton = (
    <button ref={toggleRef} type="button" className="audio-card-toggle" onClick={toggle} aria-label={playing ? "Pause" : "Resume"}>
      {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
    </button>
  );
  const elapsed = <span className="audio-card-time">{formatTime(time)}</span>;
  const close = (
    <button type="button" className="icon-btn" onClick={onClose} aria-label="Stop and close player">
      <CloseIcon size={18} />
    </button>
  );

  return (
    <section ref={cardRef} className={["audio-card deep", oneLine && "one-line", className].filter(Boolean).join(" ")} role="region" aria-label={label}>
      <audio
        ref={audio}
        src={url}
        autoPlay
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration);
          if (resumeAt.current > 0) e.currentTarget.currentTime = resumeAt.current;
          resumeAt.current = 0;
        }}
        onError={() => setFailed(true)}
      />
      {title && (
        <div className="audio-card-head">
          {oneLine && toggleButton}
          {title}
          {oneLine && elapsed}
          {close}
        </div>
      )}
      {!oneLine && (
        <div className="audio-card-row">
          {toggleButton}
          {elapsed}
          <input
            type="range"
            className="audio-card-seek"
            min={0}
            max={duration || 0}
            step={0.1}
            value={time}
            aria-label="Position"
            onChange={(e) => {
              if (audio.current) audio.current.currentTime = Number(e.target.value);
            }}
          />
          <span className="audio-card-time">{formatTime(duration)}</span>
          <div className={canSetVolume() ? "audio-card-volume" : "audio-card-volume mute-only"}>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setMuted(!muted)}
              aria-label={muted ? "Unmute" : "Mute"}
            >
              {muted || volume === 0 ? <MutedIcon size={18} /> : <VolumeIcon size={18} />}
            </button>
            {canSetVolume() && (
              <input
                type="range"
                className="audio-card-seek audio-card-level"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                aria-label="Volume"
                onChange={(e) => {
                  setVolume(Number(e.target.value));
                  setMuted(false);
                }}
              />
            )}
          </div>
          {!title && close}
        </div>
      )}
      {failed && <Note kind="bad">{COULD_NOT_PLAY}</Note>}
    </section>
  );
}
