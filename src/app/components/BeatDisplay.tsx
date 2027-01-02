import { flashesOn } from "../metronome/schedule";
import { arc } from "./arc";

/** The beat being shown: position in the bar plus a counter that changes every beat (to restart the flash). */
export type ShownBeat = { index: number; n: number } | null;

/** Between two beats, in degrees. */
const GAP = 14;

/** The tempo in a ring of the bar's beats, shared by the Tools metronome and the song metronome. */
export default function BeatDisplay({ bpm, beatsPerBar, beat, compact }: { compact?: boolean; bpm: number; beatsPerBar: number; beat: ShownBeat }) {
  const beats = Array.from({ length: beatsPerBar }, (_, i) => i);
  const half = 180 / beatsPerBar - GAP / 2;
  const flash = beat !== null && flashesOn(beat, bpm);
  return (
    <div className={compact ? "metro-readout" : "deep tool-show"}>
      <div className={compact ? undefined : "tool-dial beat-ring"} aria-hidden="true">
        {!compact && <svg viewBox="0 0 400 400" focusable="false">
          <circle key={beat?.n ?? "idle"} className={`beat-flash${flash ? (beat.index === 0 ? " on accent" : " on") : ""}`} cx={200} cy={200} r={146} />
          {beats.map((i) => {
            const middle = (i * 360) / beatsPerBar;
            return <path key={i} className={`beat${i === 0 ? " first" : ""}${beat?.index === i ? " lit" : ""}`} d={arc(172, middle - half, middle + half)} />;
          })}
        </svg>}
        <span className="metro-bpm">{bpm}</span>
        <span className="metro-unit">BPM</span>
      </div>
      <ol className={compact ? "metro-dots" : "sr-only"} aria-label="Beats in the bar">
        {beats.map((i) => (
          <li key={i} aria-current={beat?.index === i ? "step" : undefined} />
        ))}
      </ol>
    </div>
  );
}
