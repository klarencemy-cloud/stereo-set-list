import { useRef, useState } from "react";
import { BEATS_PER_BAR, MAX_BPM, MIN_BPM, bpmFromTaps, clampBpm } from "../metronome/schedule";
import { useMetronome } from "../metronome/useMetronome";
import { useWakeLock } from "./useWakeLock";
import BeatDisplay from "./BeatDisplay";

export const METRONOME_KEY = "stereo-set:metronome";
// What the controls show the first time, before anyone picked a tempo. Never stored on a song.
const DEFAULT = { bpm: 120, beatsPerBar: 4 };

export interface Tempo {
  bpm: number;
  beatsPerBar: number;
}

/** This phone's last-used tempo (also where the song metronome starts when the song has none). */
export function readSavedMetronome(): Tempo {
  try {
    const v = JSON.parse(localStorage.getItem(METRONOME_KEY) ?? "null") as { bpm?: unknown; beatsPerBar?: unknown } | null;
    if (v && typeof v.bpm === "number" && (BEATS_PER_BAR as readonly unknown[]).includes(v.beatsPerBar)) {
      return { bpm: clampBpm(v.bpm), beatsPerBar: v.beatsPerBar as number };
    }
  } catch {
    // Storage blocked or unreadable: the default.
  }
  return DEFAULT;
}

/** Remembers the tempo as this phone's last-used one. */
export function saveMetronome(settings: Tempo): void {
  try {
    localStorage.setItem(METRONOME_KEY, JSON.stringify(settings));
  } catch {
    // Not saved; still applies now.
  }
}

/** A tempo change merged into `current`, with the tempo kept within the limits. */
export function mergeTempo(current: Tempo, next: Partial<Tempo>): Tempo {
  const merged = { ...current, ...next };
  return { ...merged, bpm: clampBpm(merged.bpm) };
}

/**
 * Everything both metronomes (Tools and the song page) show: the beat, −/+ and the slider, beats per bar, tap tempo,
 * Start/Stop and the note on sound.
 */
export function MetronomeControls({
  tempo,
  onChange,
  metro,
}: {
  tempo: Tempo;
  onChange: (next: Partial<Tempo>) => void;
  metro: ReturnType<typeof useMetronome>;
}) {
  const taps = useRef<number[]>([]);
  const { bpm, beatsPerBar } = tempo;

  function tap() {
    taps.current = [...taps.current, performance.now()].slice(-8);
    const t = bpmFromTaps(taps.current);
    if (t !== null) onChange({ bpm: t });
  }

  return (
    <>
      <BeatDisplay bpm={bpm} beatsPerBar={beatsPerBar} beat={metro.beat} />
      <div className="metro-tempo">
        <button type="button" className="btn" aria-label="Slower" disabled={bpm <= MIN_BPM} onClick={() => onChange({ bpm: bpm - 1 })}>
          {"−"}
        </button>
        <input
          className="metro-slider"
          type="range"
          min={MIN_BPM}
          max={MAX_BPM}
          step={1}
          value={bpm}
          aria-label="Tempo"
          aria-valuetext={`${bpm} BPM`}
          onChange={(e) => onChange({ bpm: Number(e.target.value) })}
        />
        <button type="button" className="btn" aria-label="Faster" disabled={bpm >= MAX_BPM} onClick={() => onChange({ bpm: bpm + 1 })}>
          +
        </button>
      </div>
      <div className="seg" role="group" aria-label="Beats per bar">
        {BEATS_PER_BAR.map((n) => (
          <button
            key={n}
            type="button"
            className={n === beatsPerBar ? "active" : ""}
            aria-pressed={n === beatsPerBar}
            onClick={() => onChange({ beatsPerBar: n })}
          >
            {n}
          </button>
        ))}
      </div>
      {metro.error && <p role="alert" className="error">{metro.error}</p>}
      <p className="actions">
        <button type="button" className="btn" onClick={tap}>Tap tempo</button>
        {metro.running ? (
          <button type="button" className="btn" onClick={metro.stop}>Stop</button>
        ) : (
          <button type="button" className="btn primary" onClick={metro.start}>Start</button>
        )}
      </p>
      <p className="muted tool-note">
        On iPhone, if you hear nothing, check the silent switch. Bluetooth headphones lag the click a little.
      </p>
    </>
  );
}

export default function Metronome() {
  const [settings, setSettings] = useState(readSavedMetronome);
  const metro = useMetronome(settings.bpm, settings.beatsPerBar);
  useWakeLock(metro.running);

  function update(next: Partial<Tempo>) {
    const merged = mergeTempo(settings, next);
    setSettings(merged);
    saveMetronome(merged);
  }

  return (
    <section className="tool" aria-labelledby="metronome-heading">
      <h2 id="metronome-heading">Metronome</h2>
      <MetronomeControls tempo={settings} onChange={update} metro={metro} />
    </section>
  );
}
