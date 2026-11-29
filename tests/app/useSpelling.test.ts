import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { readSpelling, useSpelling } from "../../src/app/components/useSpelling";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("useSpelling", () => {
  it("has no spelling for a song this phone has never changed", () => {
    const { result } = renderHook(() => useSpelling("s1"));
    expect(result.current.spelling).toBeNull();
    expect(readSpelling("s1")).toBeNull();
  });

  it("remembers a song's spelling on this phone, separately for each song", () => {
    const { result } = renderHook(() => useSpelling("s1"));
    act(() => result.current.toggle());
    expect(result.current.spelling).toBe("flats");
    expect(readSpelling("s1")).toBe("flats");
    expect(readSpelling("s2")).toBeNull();
    // A later visit reads it back.
    expect(renderHook(() => useSpelling("s1")).result.current.spelling).toBe("flats");
    act(() => result.current.toggle());
    expect(readSpelling("s1")).toBe("sharps");
  });

  it("follows the song when the page moves to another one", () => {
    const other = renderHook(() => useSpelling("s2"));
    act(() => other.result.current.toggle());
    const { result, rerender } = renderHook(({ id }) => useSpelling(id), { initialProps: { id: "s1" } });
    expect(result.current.spelling).toBeNull();
    rerender({ id: "s2" });
    expect(result.current.spelling).toBe("flats");
  });

  it("still switches for this visit when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => useSpelling("s1"));
    expect(result.current.spelling).toBeNull();
    act(() => result.current.toggle());
    expect(result.current.spelling).toBe("flats");
  });

  it("ignores a damaged saved value", () => {
    localStorage.setItem("stereo-set:spelling", "{not json");
    expect(readSpelling("s1")).toBeNull();
  });
});
