import { renderBar } from "./metronome/loop";

// Small Web Audio helpers shared by the tuner and the metronome.

type AudioContextCtor = typeof AudioContext;

/** A new AudioContext, or null when the browser has none. Call it from a user tap so audio is allowed to start. */
export function createAudioContext(): AudioContext | null {
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

// What this page uses sound for. An iPhone (Safari 16.4+) has to be told, and one answer covers the whole page, so the
// metronome and the tuner share it here. Elsewhere this does nothing.
let playsClicks = false;
let usesMicrophone = false;

function tellPhone(): void {
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  try {
    if (nav.audioSession) nav.audioSession.type = usesMicrophone ? "play-and-record" : playsClicks ? "playback" : "auto";
  } catch {
    // Older Safari: the switch may mute the clicks; the visual beat still works.
  }
}

/** On iPhone, Web Audio is muted by the silent switch unless the page says it plays media. */
export function preferPlaybackAudio(): void {
  playsClicks = true;
  tellPhone();
}

/** Say so before asking for the microphone, and when done with it: a page that only plays media isn't given it. */
export function setMicrophoneAudio(on: boolean): void {
  usesMicrophone = on;
  tellPhone();
}

/** A bar of clicks the audio engine loops by itself: it keeps time with the screen off, when timers don't run. */
export interface ClickLoop {
  /** Stops it at `when` (audio s); before it has started, it never plays. Calling again moves the stop time. */
  stop(when?: number): void;
}

const barBuffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

function barBuffer(ctx: AudioContext, bpm: number, beatsPerBar: number): AudioBuffer {
  let cache = barBuffers.get(ctx);
  if (!cache) barBuffers.set(ctx, (cache = new Map()));
  const key = `${bpm}/${beatsPerBar}`;
  let buffer = cache.get(key);
  if (!buffer) {
    const data = renderBar(ctx.sampleRate, bpm, beatsPerBar);
    buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.getChannelData(0).set(data);
    cache.set(key, buffer);
  }
  return buffer;
}

/** Starts a looped bar at `when` (audio s), `offset` seconds into the bar. */
export function startClickLoop(ctx: AudioContext, bpm: number, beatsPerBar: number, when: number, offset: number): ClickLoop {
  const barS = (beatsPerBar * 60) / bpm;
  const src = ctx.createBufferSource();
  src.buffer = barBuffer(ctx, bpm, beatsPerBar);
  src.loop = true;
  src.loopStart = 0;
  // Exactly one bar (sub-sample), so the loop never drifts from the tempo.
  src.loopEnd = barS;
  src.connect(ctx.destination);
  src.start(when, offset);
  return {
    stop(at = 0) {
      try {
        src.stop(at);
      } catch {
        // Already stopped.
      }
    },
  };
}
