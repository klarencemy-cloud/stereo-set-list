import { describe, expect, it } from "vitest";
import { BEATS_PER_BAR, MAX_BPM, MIN_BPM, bpmFromTaps, clampBpm, flashesOn } from "../../src/app/metronome/schedule";

describe("clampBpm", () => {
  it("rounds and keeps tempo within range", () => {
    expect(clampBpm(120.4)).toBe(120);
    expect(clampBpm(5)).toBe(MIN_BPM);
    expect(clampBpm(999)).toBe(MAX_BPM);
    expect(clampBpm(Number.NaN)).toBe(MIN_BPM);
  });
});

describe("bpmFromTaps", () => {
  it("needs at least two taps", () => {
    expect(bpmFromTaps([])).toBeNull();
    expect(bpmFromTaps([1000])).toBeNull();
  });

  it("averages the gaps between taps", () => {
    expect(bpmFromTaps([0, 500, 1000, 1500])).toBe(120);
    expect(bpmFromTaps([0, 480, 1000, 1500])).toBe(120);
  });

  it("uses only the latest few taps", () => {
    expect(bpmFromTaps([0, 1000, 2000, 2500, 3000, 3500, 4000, 4500])).toBe(120);
  });

  it("starts over after a long pause", () => {
    expect(bpmFromTaps([0, 1000, 2000, 6000, 6400])).toBe(150);
  });

  it("keeps the result within the tempo range", () => {
    expect(bpmFromTaps([0, 100, 200])).toBe(MAX_BPM);
  });
});

describe("flashesOn", () => {
  it("flashes on every beat up to 180 BPM", () => {
    expect([0, 1, 2, 3].map((index) => flashesOn({ index }, 180))).toEqual([true, true, true, true]);
  });

  it("above that, flashes only as each bar starts", () => {
    expect([0, 1, 2, 3].map((index) => flashesOn({ index }, 181))).toEqual([true, false, false, false]);
  });

  it("never flashes more than 3 times in a second, which can cause a seizure, at any tempo and bar", () => {
    for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm++) {
      for (const beats of BEATS_PER_BAR) {
        const flashes = Array.from({ length: 60 }, (_, k) => k).filter((k) => flashesOn({ index: k % beats }, bpm));
        const times = flashes.map((k) => (k * 60) / bpm);
        // Four flashes always take a second or more.
        for (let i = 3; i < times.length; i++) expect(times[i] - times[i - 3]).toBeGreaterThanOrEqual(1 - 1e-9);
      }
    }
  });
});
