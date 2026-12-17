import { useEffect, useState } from "react";
import { songTempo } from "../../shared/song";
import type { Song } from "../../shared/types";
import { useMetronome } from "../metronome/useMetronome";
import { MetronomeControls, mergeTempo, readSavedMetronome, saveMetronome, type Tempo } from "./Metronome";

interface Props {
  song: Song;
  /** Saves the tempo on the screen as the song's own (Save as song tempo). The song page shows any error. */
  onSaveTempo: (tempo: Tempo) => Promise<boolean>;
  /** A save of this song (tempo or key) is running. */
  saving: boolean;
  /** Whether it is playing, for the pill's live dot. */
  onRunning?: (running: boolean) => void;
}

/**
 * The song's metronome, on this phone: the Tools metronome, starting at the song's tempo, with Save as song tempo.
 * Keyed by the song, so another song always starts a fresh panel with its own tempo and audio, never the previous
 * song's.
 */
export default function SongMetronome(props: Props) {
  return <SongMetronomePanel key={props.song.id} {...props} />;
}

function SongMetronomePanel({ song, onSaveTempo, saving, onRunning }: Props) {
  const songT = songTempo(song);
  const [tempo, setTempo] = useState<Tempo>(() => {
    const saved = readSavedMetronome();
    return { bpm: songT.bpm ?? saved.bpm, beatsPerBar: songT.beatsPerBar ?? saved.beatsPerBar };
  });
  /** Someone changed or played the tempo: before that its starting value is nobody's choice, so it isn't offered. */
  const [chosen, setChosen] = useState(false);
  const metro = useMetronome(tempo.bpm, tempo.beatsPerBar);
  const { running } = metro;

  useEffect(() => {
    if (running) setChosen(true);
    onRunning?.(running);
  }, [running, onRunning]);
  useEffect(() => () => onRunning?.(false), [onRunning]);

  function change(next: Partial<Tempo>) {
    const merged = mergeTempo(tempo, next);
    setTempo(merged);
    saveMetronome(merged);
    setChosen(true);
  }

  const differs = chosen && (tempo.bpm !== songT.bpm || tempo.beatsPerBar !== songT.beatsPerBar);

  return (
    <section className="tool song-metronome" aria-label="Metronome">
      <MetronomeControls tempo={tempo} onChange={change} metro={metro} />
      {differs && (
        <p className="actions">
          <button type="button" className="btn" disabled={saving} onClick={() => void onSaveTempo(tempo)}>
            Save as song tempo
          </button>
        </p>
      )}
    </section>
  );
}
