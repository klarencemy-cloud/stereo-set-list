import { usesFlats, type Spelling } from "../shared/transpose";

// The words on a song's tools that can differ: the shapes of a loading song are as wide as these.
export const capoText = (capo: number) => (capo > 0 ? `Capo: ${capo}` : "No capo");
export const speedText = (speed: number) => `Speed: ${speed}`;
export const spellingText = (spelling: Spelling | null) => (usesFlats(spelling) ? "♭" : "♯");
export const chordsText = (on: boolean) => (on ? "Chords: on" : "Chords: off");
export const metronomeText = (bpm: number | null) => (bpm === null ? "Metronome" : `Metronome · ${bpm}`);
