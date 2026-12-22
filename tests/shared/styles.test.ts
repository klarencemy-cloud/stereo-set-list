import { describe, expect, it } from "vitest";
import { styleOf } from "./stylesheet";

const px = (v: string | undefined) => {
  expect(v).toMatch(/^[\d.]+px$/);
  return parseFloat(v!);
};

describe("the floating song bar", () => {
  it("keeps the next song's title inside its own side, clear of the Speed button", () => {
    expect(styleOf(".bar-next-title")["max-width"]).toBe("min(120px, 100%)");
  });
});

describe("boxes to type in", () => {
  // An iPhone zooms the page in on a box whose text is under 16px, and stays zoomed.
  it.each([".list-row.editing .setlist-note-edit .input", ".tuner-ref-input", ".stage-note-panel input"])("%s has text of 16px or more", (selector) => {
    expect(px(styleOf(selector)["font-size"])).toBeGreaterThanOrEqual(16);
  });
});

describe("the audio card's sliders", () => {
  it("can be grabbed anywhere in a finger's height, with the thin line drawn in the middle", () => {
    const seek = styleOf(".audio-card-seek");
    expect(px(seek.height)).toBeGreaterThanOrEqual(40);
    expect(seek.background).toContain("center / 100% 4px no-repeat");
  });
});
