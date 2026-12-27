import { useRef, useState } from "react";
import { LOCK_OFF, nextLock } from "../tuner/lock";
import type { LockState } from "../tuner/lock";
import { DEFAULT_A4, MAX_A4, MIN_A4, clampA4, noteFromFrequency } from "../tuner/pitch";
import { useTuner } from "../tuner/useTuner";
import { useWakeLock } from "./useWakeLock";
import Note from "./Note";
import StepButton from "./StepButton";
import TunerDial from "./TunerDial";
import { useFocusOnceGone } from "./useFocusOnceGone";

export const A4_KEY = "stereo-set:tuner-a4";

function readSaved(): number {
  try {
    const raw = localStorage.getItem(A4_KEY);
    const v = raw === null ? NaN : Number(raw);
    if (Number.isFinite(v) && v >= MIN_A4 && v <= MAX_A4) return clampA4(v);
  } catch {
    // Storage blocked: the default.
  }
  return DEFAULT_A4;
}

/** Whole cents to show: 0 under half a cent either way, otherwise rounded away from 0 symmetrically. */
function shownCents(exact: number): number {
  if (Math.abs(exact) < 0.5) return 0;
  return Math.sign(exact) * Math.max(1, Math.round(Math.abs(exact)));
}

export default function Tuner() {
  const [a4, setA4] = useState(readSaved);
  /** What is typed in the A4 box while editing; null shows the saved value. */
  const [draft, setDraft] = useState<string | null>(null);
  const tuner = useTuner();
  useWakeLock(tuner.listening);

  function update(n: number) {
    const next = clampA4(n);
    setA4(next);
    try {
      localStorage.setItem(A4_KEY, String(next));
    } catch {
      // Not saved; still applies now.
    }
  }

  /** While typing: a whole number in range applies at once. Partial input ("4", "44") waits for blur. */
  function type(value: string) {
    setDraft(value);
    const n = Number(value);
    if (value.trim() !== "" && Number.isInteger(n) && n >= MIN_A4 && n <= MAX_A4) update(n);
  }

  /** Applies what was typed. An empty or invalid entry goes back to the last good value. */
  function commit() {
    if (draft === null) return;
    const n = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(n)) update(n);
    setDraft(null);
  }

  // A4 is applied here, at render, so changing it shifts the reading at once without restarting anything.
  const note = tuner.freq !== null ? noteFromFrequency(tuner.freq, a4) : null;

  // The in-tune lock advances once per reading. It's kept in a ref, keyed by the reading's time and A4, so every
  // render of the same reading sees the same lock, and a new A4 starts the lock over. Without a note there is never a
  // lock: Stop can come in the same millisecond as the last reading.
  const lockRef = useRef<{ at: number; a4: number; state: LockState }>({ at: -1, a4, state: LOCK_OFF });
  if (!note || lockRef.current.at !== tuner.at || lockRef.current.a4 !== a4) {
    const prev = lockRef.current.a4 === a4 ? lockRef.current.state : LOCK_OFF;
    const reading = note ? { cents: note.exactCents, midi: note.midi } : null;
    lockRef.current = { at: tuner.at, a4, state: nextLock(prev, reading, tuner.at) };
  }
  const lock = lockRef.current.state;

  const cents = note ? shownCents(note.exactCents) : 0;
  const turn = !note || lock.phase === "locked" || lock.phase === "holding" ? null : cents > 0 ? "down" : "up";

  /** What a screen reader hears: the note and which way to turn, said again only when that changes. */
  const advice = lock.phase === "locked" ? "in tune" : lock.phase !== "off" ? "almost in tune" : `tune ${turn}`;
  const said = note ? `${note.name}${note.octave}, ${advice}` : "";

  const raise = useRef<HTMLButtonElement>(null);
  useFocusOnceGone(a4 !== DEFAULT_A4, raise);

  return (
    <section className={`card tool tuner${lock.phase === "locked" ? " in-tune" : lock.phase !== "off" ? " near" : ""}`} aria-labelledby="tuner-heading">
      <h2 id="tuner-heading" className="sr-only">Tuner</h2>
      <div className="deep tool-show">
        {tuner.listening && <span className="tuner-live" role="status">Listening</span>}
        <p id="tuner-said" className="sr-only" aria-live="polite">{said}</p>
        <TunerDial note={note} cents={cents} turn={turn} lock={lock} listening={tuner.listening} />
      </div>
      <Note kind="bad">{tuner.error}</Note>
      <button
        type="button"
        className={`btn big${tuner.listening ? "" : " primary"}`}
        disabled={tuner.starting}
        onClick={tuner.listening ? tuner.stop : tuner.start}
      >
        {tuner.listening ? "Stop tuner" : tuner.starting ? "Starting…" : "Start tuner"}
      </button>
      <div className="tuner-ref">
        <div className="tuner-ref-name">
          <span>Reference A4</span>
          {a4 !== DEFAULT_A4 && (
            <button type="button" className="text-button" onClick={() => update(DEFAULT_A4)}>
              Reset to {DEFAULT_A4}
            </button>
          )}
        </div>
        <StepButton label="Lower reference" atLimit={a4 <= MIN_A4} onStep={() => update(a4 - 1)}>−</StepButton>
        {/* The box is the label; the input inside it is borderless, so "Hz" sits in the same box. */}
        <label className="tuner-ref-box">
          <input
            className="tuner-ref-input"
            type="number"
            inputMode="numeric"
            min={MIN_A4}
            max={MAX_A4}
            step={1}
            value={draft ?? String(a4)}
            aria-label="Reference pitch A4"
            onChange={(e) => type(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
          />
          <span className="muted">Hz</span>
        </label>
        <StepButton ref={raise} label="Raise reference" atLimit={a4 >= MAX_A4} onStep={() => update(a4 + 1)}>+</StepButton>
      </div>
    </section>
  );
}
