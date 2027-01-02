// The metronome's sums: when the display flashes, and the tempo from taps.

import { clampBpm } from "../../shared/metronome";

export { BEATS_PER_BAR, MAX_BPM, MIN_BPM, clampBpm } from "../../shared/metronome";

/** The fastest tempo whose every beat may flash: 3 a second. More than that can cause a seizure (WCAG 2.3.1). */
const MAX_FLASH_BPM = 180;

/** Whether the big display flashes on this beat. Faster than 3 beats a second, only as each bar starts. */
export function flashesOn(beat: { index: number }, bpm: number): boolean {
  return bpm <= MAX_FLASH_BPM || beat.index === 0;
}

/** Taps further apart than this start a new tap tempo. */
const TAP_RESET_MS = 2000;
/** How many of the latest taps to average. */
const TAP_WINDOW = 5;

/** The tempo from tap times (ms, oldest first), or null until there are two taps close enough together. */
export function bpmFromTaps(taps: number[]): number | null {
  let start = 0;
  for (let i = 1; i < taps.length; i++) if (taps[i] - taps[i - 1] > TAP_RESET_MS) start = i;
  const recent = taps.slice(start).slice(-TAP_WINDOW);
  if (recent.length < 2) return null;
  const avg = (recent[recent.length - 1] - recent[0]) / (recent.length - 1);
  return avg > 0 ? clampBpm(60000 / avg) : null;
}
