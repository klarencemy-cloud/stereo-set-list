// Tempo limits, shared by the client (the metronomes) and the server (a song's saved tempo).

export const MIN_BPM = 30;
export const MAX_BPM = 300;
export const BEATS_PER_BAR = [2, 3, 4, 5, 6, 7] as const;

/** Whether a song can be saved with this tempo: the form warns by it, and the server refuses by it. */
export function isTempo(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= MIN_BPM && v <= MAX_BPM;
}

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return MIN_BPM;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
}
