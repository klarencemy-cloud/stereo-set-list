import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  DEFAULT_STAGE_COLOURS,
  clearStageColours,
  pickStageColour,
  shownBackground,
  usePhoneDark,
  useStageColours,
  useStageNotes,
} from "../../src/app/components/stageSettings";
import type { StageNote } from "../../src/shared/stage";
import { fakeDarkMode } from "./darkMode";

const YELLOW = "#fff200";
const BLACK = "#000000";

const realMatchMedia = window.matchMedia;
beforeEach(() => localStorage.clear());
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe("shownBackground", () => {
  it("follows the phone on Auto, and never flips on White or Black", () => {
    expect(shownBackground("auto", false)).toBe("white");
    expect(shownBackground("auto", true)).toBe("black");
    expect(shownBackground("white", true)).toBe("white");
    expect(shownBackground("black", false)).toBe("black");
  });
});

describe("pickStageColour and clearStageColours", () => {
  it("keeps a pick for the background it was made on only", () => {
    const c = pickStageColour(DEFAULT_STAGE_COLOURS, "white", "lyrics", BLACK);
    expect(c.white).toEqual({ lyrics: BLACK, chords: null });
    expect(c.black).toEqual({ lyrics: null, chords: null });
  });

  it("Automatic clears the background showing now and leaves the other's picks", () => {
    let c = pickStageColour(DEFAULT_STAGE_COLOURS, "white", "lyrics", BLACK);
    c = pickStageColour(c, "black", "chords", YELLOW);
    c = clearStageColours(c, "black");
    expect(c.black).toEqual({ lyrics: null, chords: null });
    expect(c.white).toEqual({ lyrics: BLACK, chords: null });
  });

  it("keeps the chosen background", () => {
    const c = clearStageColours({ ...DEFAULT_STAGE_COLOURS, background: "black" }, "black");
    expect(c.background).toBe("black");
  });
});

describe("useStageColours", () => {
  it("starts on Auto with no picks", () => {
    const { result } = renderHook(() => useStageColours());
    expect(result.current[0]).toEqual(DEFAULT_STAGE_COLOURS);
  });

  it("remembers the background and both backgrounds' picks on this device", () => {
    const { result } = renderHook(() => useStageColours());
    const next = pickStageColour({ ...DEFAULT_STAGE_COLOURS, background: "black" }, "black", "lyrics", YELLOW);
    act(() => result.current[1](next));
    const again = renderHook(() => useStageColours());
    expect(again.result.current[0]).toEqual(next);
  });

  it("reads a value saved before colours were kept per background as automatic, without crashing", () => {
    localStorage.setItem("stereo-set:stage-colours", JSON.stringify({ lyrics: BLACK, chords: YELLOW }));
    const { result } = renderHook(() => useStageColours());
    expect(result.current[0]).toEqual(DEFAULT_STAGE_COLOURS);
  });

  it("reads a damaged value as automatic", () => {
    localStorage.setItem("stereo-set:stage-colours", JSON.stringify({ background: "pink", white: {}, black: null }));
    const { result } = renderHook(() => useStageColours());
    expect(result.current[0]).toEqual(DEFAULT_STAGE_COLOURS);
  });
});

describe("usePhoneDark", () => {
  it("follows the phone switching to dark and back while open, and stops listening when closed", () => {
    const phone = fakeDarkMode(false);
    const { result, unmount } = renderHook(() => usePhoneDark());
    expect(result.current).toBe(false);
    act(() => phone.set(true));
    expect(result.current).toBe(true);
    act(() => phone.set(false));
    expect(result.current).toBe(false);
    unmount();
    expect(phone.listeners.size).toBe(0);
  });

  it("is light when the browser can't tell", () => {
    // jsdom has no matchMedia.
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    const { result } = renderHook(() => usePhoneDark());
    expect(result.current).toBe(false);
  });
});

describe("useStageNotes", () => {
  const softer: StageNote = { id: "n1", part: "Verse 1", sourceIndex: 1, line: "there", text: "softer" };

  it("keeps a song's notes on this device, apart from other songs'", () => {
    const { result } = renderHook(() => useStageNotes("s1"));
    expect(result.current[0]).toEqual([]);
    act(() => result.current[1]([softer]));
    expect(renderHook(() => useStageNotes("s1")).result.current[0]).toEqual([softer]);
    expect(renderHook(() => useStageNotes("s2")).result.current[0]).toEqual([]);
  });

  it("reads a damaged value as no notes", () => {
    localStorage.setItem("stereo-set:stage-notes:s1", JSON.stringify([{ ...softer, sourceIndex: "1" }]));
    expect(renderHook(() => useStageNotes("s1")).result.current[0]).toEqual([]);
  });
});
