import { useEffect, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../media";
import type { LockState } from "../tuner/lock";
import type { noteFromFrequency } from "../tuner/pitch";
import { approach } from "../tuner/smooth";
import { arc, pointOn } from "./arc";
import { ArrowDownIcon, ArrowUpIcon, BoltIcon, CheckIcon } from "./Icons";

/** Each way of the note, in cents: a reading is never further from the nearest note. */
const SIDE = 50;
/** One cent, in degrees. */
const CENT = 2.4;
/** The ring is open this far each way: a note in tune closes it. */
const GAP = 6;
const RADIUS = 165;
/** How quickly the needle glides to a new reading. */
const NEEDLE_TAU_MS = 80;
/** A mark every 10 cents. */
const MARKS = [-50, -40, -30, -20, -10, 10, 20, 30, 40, 50];

const ring = (from: number, to: number) => arc(RADIUS, from * CENT, to * CENT);
const mark = (cents: number, outer: number, inner: number) => `M${pointOn(outer, cents * CENT)}L${pointOn(inner, cents * CENT)}`;
/** One side of the ring, without the gap: what lies between the needle and the gap shows only here. */
const side = (from: number, to: number) => `M200 200L${arc(200, from * CENT, to * CENT).slice(1)}Z`;

/**
 * Glides the needle to `target` (cents, or null for no needle) by writing how far it is turned each animation frame, so
 * the page doesn't re-render 60 times a second. Jumps straight there when motion is reduced, when the browser has no
 * requestAnimationFrame, or when the needle first appears.
 */
function useNeedle(target: number | null) {
  const ref = useRef<SVGSVGElement>(null);
  const anim = useRef({ pos: null as number | null, target: 0, frame: 0, last: 0 });

  useLayoutEffect(() => {
    const a = anim.current;
    const el = ref.current;
    if (target === null || !el) {
      if (a.frame) cancelAnimationFrame(a.frame);
      a.frame = 0;
      a.pos = null;
      return;
    }
    a.target = target;
    const place = (p: number) => el.style.setProperty("--turned", `${p * CENT}deg`);
    if (a.pos === null || reducedMotion() || typeof requestAnimationFrame !== "function") {
      a.pos = target;
      place(target);
      return;
    }
    if (a.frame) return; // Already gliding: it picks up the new target.
    a.last = performance.now();
    const step = (t: number) => {
      const dt = Math.max(0, t - a.last);
      a.last = t;
      a.pos = approach(a.pos ?? a.target, a.target, dt, NEEDLE_TAU_MS);
      if (Math.abs(a.pos - a.target) < 0.01) {
        a.pos = a.target;
        a.frame = 0;
      } else {
        a.frame = requestAnimationFrame(step);
      }
      place(a.pos);
    };
    a.frame = requestAnimationFrame(step);
  }, [target]);

  useEffect(
    () => () => {
      if (anim.current.frame) cancelAnimationFrame(anim.current.frame);
    },
    [],
  );

  return ref;
}

interface Props {
  note: ReturnType<typeof noteFromFrequency> | null;
  /** Whole cents to show, and to say which way to turn by. */
  cents: number;
  lock: LockState;
  listening: boolean;
}

/** The note in the logo's ring, with how far off it is and which way to turn. */
export default function TunerDial({ note, cents, lock, listening }: Props) {
  const needle = useNeedle(note ? Math.max(-SIDE, Math.min(SIDE, note.exactCents)) : null);
  const { phase } = lock;
  const turn = note === null || phase === "locked" || phase === "holding" ? null : cents > 0 ? "down" : "up";
  /** The end of the dial this turn is for stands out, the other one steps back; in tune both do. */
  const end = (of: "up" | "down") => (turn === of ? "on" : turn || phase === "locked" ? "dim" : undefined);
  return (
    <div className="tool-dial tuner-dial">
      <svg ref={needle} viewBox="0 0 400 346" fill="none" aria-hidden="true" focusable="false">
        <clipPath id="tuner-low"><path d={side(-SIDE, -GAP)} /></clipPath>
        <clipPath id="tuner-high"><path d={side(GAP, SIDE)} /></clipPath>
        <g className="tuner-marks">
          {MARKS.map((at) => <path key={at} d={mark(at, 142, 133)} />)}
          <path className="mid" d={mark(0, 144, 126)} />
        </g>
        <path className="tuner-track" d={ring(-SIDE, -GAP) + ring(GAP, SIDE)} />
        <path className="tuner-zone" d={arc(RADIUS + 10, -GAP * CENT + 3, GAP * CENT - 3)} />
        {note && phase !== "locked" && (
          <>
            <g clipPath="url(#tuner-low)"><path className="tuner-off" d={ring(0, SIDE - GAP)} /></g>
            <g clipPath="url(#tuner-high)"><path className="tuner-off" d={ring(GAP - SIDE, 0)} /></g>
          </>
        )}
        {phase === "holding" && <path className="tuner-held" pathLength={100} strokeDasharray={`${lock.progress * 100} 200`} d={ring(-GAP, GAP)} />}
        {phase === "locked" && <path className="tuner-closed" d={ring(-SIDE, SIDE)} />}
        {note && phase !== "locked" && (
          <g className="tuner-needle">
            <path className="edge" d="M200 66V2" />
            <path d="M200 62V10" />
          </g>
        )}
        <text className={end("up")} x={42} y={318}>♭ −{SIDE}</text>
        <text className={end("down")} x={358} y={318}>+{SIDE} ♯</text>
      </svg>
      {note ? (
        <div className="tuner-reading">
          <div className="tuner-note">
            {note.name}
            <span className="tuner-octave">{note.octave}</span>
          </div>
          <div className="tuner-cents">{phase !== "locked" && `${cents > 0 ? "+" : cents < 0 ? "−" : ""}${Math.abs(cents)} cents`}</div>
          <div className="tuner-advice">
            {phase === "locked" ? <><CheckIcon /> In tune</> : phase === "holding" ? "Hold…" : turn === "down" ? <><ArrowDownIcon /> Tune down</> : <><ArrowUpIcon /> Tune up</>}
          </div>
        </div>
      ) : (
        <div className="tuner-reading idle">
          <div className="tuner-note">{listening ? "—" : <BoltIcon />}</div>
          <div className="tuner-advice">{listening ? "Play a note" : "Tap Start, then play a note"}</div>
        </div>
      )}
    </div>
  );
}
