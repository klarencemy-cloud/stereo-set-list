import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useAutoscroll } from "../../src/app/components/useAutoscroll";
import { scrollingPage } from "./scrolling";

describe("useAutoscroll", () => {
  it("scrolls 20 px a second, times the speed, and says once that the page can't go further", () => {
    const page = scrollingPage(700);
    const ended = vi.fn();
    renderHook(() => useAutoscroll(2, true, ended));
    page.seconds(2);
    expect(page.y).toBeGreaterThan(70);
    expect(page.y).toBeLessThanOrEqual(80);
    expect(ended).not.toHaveBeenCalled();
    page.seconds(2);
    expect(page.y).toBe(100);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("says so at once on a page that fits the screen", () => {
    const page = scrollingPage(600);
    const ended = vi.fn();
    renderHook(() => useAutoscroll(1, true, ended));
    page.seconds(1);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("goes on where the page didn't move in the middle of the song", () => {
    // Zoomed out, a step can be too small for the screen's own dots.
    const page = scrollingPage(5000);
    const ended = vi.fn();
    vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    renderHook(() => useAutoscroll(1, true, ended));
    page.seconds(1);
    expect(ended).not.toHaveBeenCalled();
  });
});
