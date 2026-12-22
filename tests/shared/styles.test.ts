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

describe("room under a page while a band recording plays", () => {
  // The card at its tallest: Android's, with the title, the player and the volume each on a line of their own.
  const phone = "(max-width: 599px)";
  const card = 2 + 2 * 10 + px(styleOf(".audio-card-close").height) + px(styleOf(".audio-card").gap)
    + px(styleOf(".audio-card-toggle").height) + px(styleOf(".audio-card-row", phone)["row-gap"]) + px(styleOf(".audio-card-seek").height);
  const tabBar = px(styleOf(":root")["--tabbar-h"]);
  /** Under every page already: the tab bar and 4px. */
  const under = tabBar + 4;

  it("clears the card on any page", () => {
    expect(under + px(styleOf("body.has-player main.page")["padding-bottom"])).toBeGreaterThanOrEqual(tabBar + 12 + card);
  });

  it("clears the card where it sits above a gig's song bar", () => {
    expect(under + px(styleOf("body.has-player main.page.has-song-bar")["padding-bottom"])).toBeGreaterThanOrEqual(tabBar + 12 + 74 + card);
  });
});
