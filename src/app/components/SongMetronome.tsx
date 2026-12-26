import { useEffect, useRef, useState } from "react";
import { songTempo } from "../../shared/song";
import type { Song } from "../../shared/types";
import { replaceAfterAsking } from "../questions";
import { useMetronome } from "../metronome/useMetronome";
import { DEFAULT_TEMPO, MetronomeControls, mergeTempo, type Tempo } from "./Metronome";
import { useFocusOnceGone } from "./useFocusOnceGone";
import type { Ask } from "./useQuestion";

interface Props {
  song: Song;
  /** Asks on the song page. */
  ask: Ask;
  /** Saves the tempo on the screen as the song's own (Save as song tempo). The song page shows any error. */
  onSaveTempo: (tempo: Tempo) => Promise<boolean>;
  /** A save of this song (tempo or key) is running. */
  saving: boolean;
  /** Whether it is playing, for the pill's live dot. */
  onRunning?: (running: boolean) => void;
}

/**
 * The song's metronome, on this phone: the Tools metronome's controls, starting at the song's tempo, with Save as
 * song tempo. Each song has its own: it never reads or changes the Tools metronome's tempo. Keyed by the song, so
 * another song always starts a fresh panel with its own tempo and audio, never the previous song's.
 */
export default function SongMetronome(props: Props) {
  return <SongMetronomePanel key={props.song.id} {...props} />;
}

function SongMetronomePanel({ song, ask, onSaveTempo, saving, onRunning }: Props) {
  const songT = songTempo(song);
  const [tempo, setTempo] = useState<Tempo>(() => ({
    bpm: songT.bpm ?? DEFAULT_TEMPO.bpm,
    beatsPerBar: songT.beatsPerBar ?? DEFAULT_TEMPO.beatsPerBar,
  }));
  /** Someone changed or played the tempo: before that its starting value is nobody's choice, so it isn't offered. */
  const [chosen, setChosen] = useState(false);
  /** The song's tempo this one was chosen over: a bandmate's may arrive while the panel is open. */
  const [over, setOver] = useState(songT);
  const metro = useMetronome(tempo.bpm, tempo.beatsPerBar);
  const { running } = metro;

  useEffect(() => {
    if (running) setChosen(true);
    onRunning?.(running);
  }, [running, onRunning]);
  useEffect(() => () => onRunning?.(false), [onRunning]);

  function change(next: Partial<Tempo>) {
    setTempo(mergeTempo(tempo, next));
    setChosen(true);
  }

  function saveTempo() {
    replaceAfterAsking(ask, { what: "The song's tempo", yes: "Replace tempo", madeOver: over, onShow: songT, onReplace: () => void save() });
  }

  async function save() {
    setOver(songT);
    if (await onSaveTempo(tempo)) setOver(tempo);
  }

  const differs = chosen && (tempo.bpm !== songT.bpm || tempo.beatsPerBar !== songT.beatsPerBar);
  const panel = useRef<HTMLElement>(null);
  useFocusOnceGone(differs, panel);

  return (
    <section ref={panel} tabIndex={-1} className="tool song-metronome" aria-label="Metronome">
      <MetronomeControls tempo={tempo} onChange={change} metro={metro} quiet />
      {differs && (
        <p className="actions">
          <button type="button" className="btn" disabled={saving} onClick={saveTempo}>
            Save as song tempo
          </button>
        </p>
      )}
    </section>
  );
}
