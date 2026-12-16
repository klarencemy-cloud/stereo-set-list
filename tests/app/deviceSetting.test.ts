import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { readSetting, writeSetting, useSetting } from "../../src/app/components/deviceSetting";

const KEY = "stereo-set:test-setting";
const isSmall = (v: unknown) => typeof v === "number" && v < 10;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

function blockStorage() {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
}

describe("readSetting / writeSetting", () => {
  it("gives the fallback when nothing is saved", () => {
    expect(readSetting(KEY, 3, isSmall)).toBe(3);
  });

  it("round-trips a value as JSON under the full key", () => {
    writeSetting(KEY, 7);
    expect(localStorage.getItem(KEY)).toBe("7");
    expect(readSetting(KEY, 3, isSmall)).toBe(7);
    writeSetting(KEY, { a: [1, null] });
    expect(readSetting(KEY, {}, () => true)).toEqual({ a: [1, null] });
  });

  it("gives the fallback for a damaged value", () => {
    localStorage.setItem(KEY, "{not json");
    expect(readSetting(KEY, 3, isSmall)).toBe(3);
  });

  it("gives the fallback for a value that fails the check", () => {
    localStorage.setItem(KEY, "42");
    expect(readSetting(KEY, 3, isSmall)).toBe(3);
  });

  it("neither throws when storage is blocked", () => {
    blockStorage();
    expect(readSetting(KEY, 3, isSmall)).toBe(3);
    expect(() => writeSetting(KEY, 5)).not.toThrow();
  });
});

describe("useSetting", () => {
  it("starts from the saved value and saves changes", () => {
    localStorage.setItem(KEY, "2");
    const { result } = renderHook(() => useSetting(KEY, 3, isSmall));
    expect(result.current[0]).toBe(2);
    act(() => result.current[1](5));
    expect(result.current[0]).toBe(5);
    expect(localStorage.getItem(KEY)).toBe("5");
  });

  it("still changes for this visit when storage is blocked", () => {
    blockStorage();
    const { result } = renderHook(() => useSetting(KEY, 3, isSmall));
    expect(result.current[0]).toBe(3);
    act(() => result.current[1](5));
    expect(result.current[0]).toBe(5);
  });
});
