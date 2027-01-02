import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { songTempo } from "../../shared/song";
import type { Song } from "../../shared/types";
import { replaceAfterAsking } from "../questions";
import { useMetronome } from "../metronome/useMetronome";
import { DEFAULT_TEMPO, MetronomeControls, mergeTempo, type Tempo } from "./Metronome";
import { useFocusOnceGone } from "./useFocusOnceGone";
import type { Ask } from "./useQuestion";
import BottomSheet from "./BottomSheet";

export interface Playback {
  bpm: number;
  stop: () => void;
}

interface Props {
  song: Song;
  /** Asks on the song page. */
  ask: Ask;
  /** Saves the tempo on the screen as the song's own (Save as song tempo). The song page shows any error. */
  onSaveTempo: (tempo: Tempo) => Promise<boolean>;
  /** A save of this song (tempo or key) is running. */
  saving: boolean;
  open: boolean;
  onClose: () => void;
  standIn?: RefObject<HTMLElement>;
  notice?: ReactNode;
  onPlayback?: (playback: Playback | null) => void;
}

/**
 * The song's metronome, on this phone: the Tools metronome's controls, starting at the song's tempo, with Save as
 * song tempo. Each song has its own: it never reads or changes the Tools metronome's tempo. Keyed by the song, so
 * another song always starts a fresh panel with its own tempo and audio, never the previous song's.
 */
export default function SongMetronome(props: Props) {
  return <SongMetronomePanel key={props.song.id} {...props} />;
}

function SongMetronomePanel({ song, ask, onSaveTempo, saving, onPlayback, open, onClose, standIn, notice }: Props) {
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
  const { running, stop } = metro;

  useEffect(() => {
    if (running) setChosen(true);
    onPlayback?.(running ? { bpm: tempo.bpm, stop } : null);
  }, [running, tempo.bpm, stop, onPlayback]);
  useEffect(() => () => onPlayback?.(null), [onPlayback]);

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
  const panel = useRef<HTMLDivElement>(null);
  useFocusOnceGone(open && differs, panel);
  if (!open) return null;
  return (
    <BottomSheet panelRef={panel} title="Metronome" className="song-metronome" onClose={onClose} standIn={standIn}>
      <MetronomeControls tempo={tempo} onChange={change} metro={metro} compact>
        {differs && (
          <button type="button" className="btn" disabled={saving} onClick={saveTempo}>
            Save as song tempo
          </button>
        )}
        {notice}
      </MetronomeControls>
    </BottomSheet>
  );
}
