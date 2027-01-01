import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { keyText, usesFlats, type Spelling } from "../../shared/transpose";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ChordsIcon,
  HeadphonesIcon,
  MetronomeIcon,
  MonitorIcon,
  PauseIcon,
  PlayIcon,
  PrintIcon,
} from "./Icons";
import { KEY_UNKNOWN } from "../songTools";
import type { Place } from "./songInGig";
import type { Folding } from "./useFolding";
import { useFocusOnceGone } from "./useFocusOnceGone";

/** Autoscroll's button: the ring around it fills as the page is scrolled through. */
function PlayRing({ running, onRunning }: { running: boolean; onRunning: (on: boolean) => void }) {
  const fill = useRef<SVGCircleElement>(null);
  const draw = () => {
    const room = document.documentElement.scrollHeight - window.innerHeight;
    const done = room > 0 ? Math.min(100, Math.max(0, (window.scrollY / room) * 100)) : 0;
    fill.current?.setAttribute("stroke-dasharray", `${done} 100`);
  };
  // After each draw too: another text size makes the page longer or shorter. Written straight to the circle, so
  // scrolling draws nothing else again.
  useLayoutEffect(draw);
  useEffect(() => {
    window.addEventListener("scroll", draw, { passive: true });
    window.addEventListener("resize", draw);
    return () => {
      window.removeEventListener("scroll", draw);
      window.removeEventListener("resize", draw);
    };
  }, []);
  return (
    <button type="button" className="song-play" aria-label="Autoscroll" aria-pressed={running} onClick={() => onRunning(!running)}>
      <svg viewBox="0 0 50 50" aria-hidden="true" focusable="false">
        <circle className="song-play-track" cx="25" cy="25" r="22.5" />
        <circle className="song-play-fill" ref={fill} cx="25" cy="25" r="22.5" pathLength={100} transform="rotate(-90 25 25)" />
      </svg>
      <span className="song-play-circle">{running ? <PauseIcon size={20} /> : <PlayIcon size={20} />}</span>
    </button>
  );
}

interface BarProps {
  folding: Folding;
  /** The songs around it in the gig it was opened from, null for a song on its own. */
  around: Pick<Place, "prev" | "next"> | null;
  /** Whether `around` isn't known yet: neither end of the set is claimed. */
  waiting: boolean;
  /** The next song's key: "" while it isn't known. */
  nextKey: string;
  running: boolean;
  onRunning: (on: boolean) => void;
  speed: number;
  onSpeed: () => void;
  /** What opens: SongPads. */
  children: ReactNode;
}

/** The bar at the bottom of a song: the songs around it, Autoscroll, and a button that opens the rest of the tools. */
export default function SongTools({ folding, around, waiting, nextKey, running, onRunning, speed, onSpeed, children }: BarProps) {
  const { open, handle, part, swipe, toggle } = folding;
  // Speed has the Song tools button's place while the page scrolls: whichever goes away, the other gets its focus.
  useFocusOnceGone(running, handle);
  useFocusOnceGone(!running, handle);
  const prev = around?.prev;
  const next = around?.next;
  // From a gig, a screen reader can go straight to the songs around it.
  const Row = around ? "nav" : "div";
  return (
    <div className={open ? "song-tools deep open" : "song-tools deep"} role="toolbar" aria-label="Song tools" {...swipe}>
      <Row className={around ? "song-tools-bar" : "song-tools-bar solo"} aria-label={around ? "Setlist" : undefined}>
        {prev ? (
          <Link className="song-prev" to={prev.to} aria-label={`Previous song: ${prev.title}`}>
            <ChevronLeftIcon size={24} />
          </Link>
        ) : (
          around && <span className="song-prev">{!waiting && "Start of set"}</span>
        )}
        <PlayRing running={running} onRunning={onRunning} />
        {!around && <b className="song-play-name" aria-hidden="true">Autoscroll</b>}
        {running ? (
          <button key="speed" ref={handle} type="button" className="pad" onClick={onSpeed}>
            <span>Speed <b>{speed}</b></span>
          </button>
        ) : (
          <button key="tools" ref={handle} type="button" className="pad song-tools-button" aria-expanded={open} aria-controls="song-pads" onClick={toggle}>
            Song tools
            <ChevronUpIcon size={16} />
          </button>
        )}
        {next ? (
          <Link className="song-next" to={next.to} aria-label={`Next song: ${next.title}, ${nextKey ? `in ${nextKey}` : "key unknown"}`}>
            <span className="song-next-text">
              {`Next · ${keyText(nextKey)}`}
              <b>{next.title}</b>
            </span>
            <ChevronRightIcon />
          </Link>
        ) : (
          around && <span className="song-next song-set-end">{!waiting && "End of set"}</span>
        )}
      </Row>
      <div id="song-pads" ref={part} className="song-pads" {...(!open && { inert: "" })}>
        {children}
      </div>
    </div>
  );
}

interface PadsProps {
  /** As it is written on the page: "?" while it isn't known. */
  shownKey: string;
  onTranspose: (semitones: number) => void;
  transposing: boolean;
  /** How often transposing was tried without a known key: each try says so again. */
  keyTries: number;
  font: { canShrink: boolean; canGrow: boolean; smaller: () => void; bigger: () => void };
  speed: number;
  onSpeed: () => void;
  spelling: Spelling | null;
  onSpelling: () => void;
  chords: boolean;
  onChords: () => void;
  /** Absent for a song with nothing to listen to. */
  listen?: { open: boolean; onPress: () => void };
  metronome: { bpm: number | null; open: boolean; playing: boolean; onPress: () => void };
  onStage: () => void;
  print: { open: boolean; onPress: () => void };
}

/** A song's tools but Autoscroll. */
export function SongPads({ shownKey, onTranspose, transposing, keyTries, font, speed, onSpeed, spelling, onSpelling, chords, onChords, listen, metronome, onStage, print }: PadsProps) {
  const flats = usesFlats(spelling);
  const { bpm, playing } = metronome;
  return (
    <>
      <div className="song-pads-key">
        {/* Saves the band key, so it changes for the whole band, as the line under it says. */}
        <div className="pad pad-pair pad-transpose" role="group" aria-label="Transpose" aria-busy={transposing}>
          <button type="button" disabled={transposing} aria-label="Transpose down" onClick={() => onTranspose(-1)}>{"−"}</button>
          <span>
            Transpose <b className="transpose-key" aria-live="polite">{shownKey}</b>
          </span>
          <button type="button" disabled={transposing} aria-label="Transpose up" onClick={() => onTranspose(1)}>+</button>
        </div>
        <div className="pad pad-pair" role="group" aria-label="Text size">
          <button type="button" aria-label="Smaller text" disabled={!font.canShrink} onClick={font.smaller}>{"A−"}</button>
          <button type="button" aria-label="Bigger text" disabled={!font.canGrow} onClick={font.bigger}>A+</button>
        </div>
      </div>
      {keyTries > 0 ? (
        <p key={keyTries} className="transpose-note" role="alert">{KEY_UNKNOWN}</p>
      ) : (
        <p className="transpose-note">Changes the key for the whole band.</p>
      )}
      <div className="song-pads-view">
        <button type="button" className="pad" onClick={onSpeed}>
          <span>Speed <b>{speed}</b></span>
        </button>
        {/* This phone's spelling for the song: only this phone changes, so it never saves. */}
        <button type="button" className="pad" aria-label={`Spelling: ${flats ? "flats" : "sharps"}`} onClick={onSpelling}>
          <span>Spelling <b>{flats ? "♭" : "♯"}</b></span>
        </button>
        <button type="button" className="pad" aria-pressed={chords} onClick={onChords}>
          <ChordsIcon size={18} />
          Chords
        </button>
      </div>
      <div className="song-pads-open">
        {listen && (
          <button type="button" className="pad" aria-expanded={listen.open} aria-controls="listen-sheet" onClick={listen.onPress}>
            <HeadphonesIcon size={18} />
            Listen
          </button>
        )}
        <button
          type="button"
          className="pad"
          aria-label={`Metronome${bpm === null ? "" : `, ${bpm} BPM`}${playing ? ", playing" : ""}`}
          aria-expanded={metronome.open}
          onClick={metronome.onPress}
        >
          <MetronomeIcon size={18} />
          <span>{playing && <i className="live-dot" />}{bpm ?? "Metronome"}</span>
        </button>
        <button type="button" className="pad" onClick={onStage}>
          <MonitorIcon size={18} />
          Stage
        </button>
        <button type="button" className="pad" aria-label="Print lyrics" aria-expanded={print.open} onClick={print.onPress}>
          <PrintIcon size={18} />
          Print
        </button>
      </div>
    </>
  );
}
