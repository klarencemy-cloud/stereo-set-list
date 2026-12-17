// A metronome that keeps going with the screen off: one bar of clicks is rendered into a buffer and the audio
// engine loops it on its own. Phones pause a page's timers when the screen is off, but keep playing audio that
// is already running, so nothing here may depend on a timer firing on time. Pure: no browser APIs.

const CLICK_S = 0.05;
/** The click's decay: from full to 1/1000 over CLICK_S, like v1's exponential ramp. */
const DECAY = Math.log(1000) / CLICK_S;

/** One bar of clicks as samples: a higher, louder click on beat 1, then the other beats. Exactly one bar long. */
export function renderBar(sampleRate: number, bpm: number, beatsPerBar: number): Float32Array {
  const beatS = 60 / bpm;
  // Rounded up, so the loop point (exactly one bar, set on the player) always falls inside the buffer.
  const out = new Float32Array(Math.ceil(beatsPerBar * beatS * sampleRate - 1e-6));
  const clickLen = Math.round(CLICK_S * sampleRate);
  for (let beat = 0; beat < beatsPerBar; beat++) {
    const accent = beat === 0;
    const freq = accent ? 1600 : 1000;
    const amp = accent ? 1 : 0.6;
    const onset = Math.round(beat * beatS * sampleRate);
    for (let j = 0; j < clickLen && onset + j < out.length; j++) {
      const t = j / sampleRate;
      out[onset + j] = amp * Math.exp(-DECAY * t) * Math.sin(2 * Math.PI * freq * t);
    }
  }
  return out;
}
