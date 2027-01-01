import { describe, expect, it } from "vitest";
import { answers, button, holdAddress, setScreen, settled, wordLines } from "./chrome";
import { failsInSight, hasFocus, importPage, inSight, loadPlaylist, open, page, press, pressInSafari, sideways, staysUnderTheFinger, usePhone } from "./coveredPhone";
import { UNBROKEN_NAME } from "./server";

usePhone();
const LINK_BOX = '.import-page [type="url"]';
const PASTE_BOX = ".import-page textarea";
const ADD = ".save-buttons .primary";
const ROWS = ".import-page .playlist-row";

const SCREENS = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
];

const boxes = (part: string) =>
  page.$$eval(part, (parts) => parts.map((el) => el.getBoundingClientRect()).map(({ left, top, width, height }) => ({ left, top, width, height })));

it.each([
  { width: 390, height: 844, gets: "its heading, so no keyboard opens over it,", part: ".import-page h1" },
  { width: 1280, height: 800, gets: "the link box", part: LINK_BOX },
])("opened at $width px, $gets has the focus", async ({ width, height, part }) => {
  await setScreen(page, width, height);
  await open(importPage);
  await page.waitForSelector(LINK_BOX);
  await settled(page);
  expect(await hasFocus(part)).toBe(true);
});

describe.each(SCREENS)("at $width x $height px", ({ width, height }) => {
  it.each([
    { browser: "Chrome", tap: press },
    { browser: "Safari", tap: pressInSafari },
  ])("pressed in $browser, Paste track list's box has the focus and is in sight", async ({ tap }) => {
    await setScreen(page, width, height);
    await open(importPage);
    await tap(button("Paste track list"));
    await page.waitForSelector(PASTE_BOX);
    await settled(page);
    expect(await hasFocus(PASTE_BOX)).toBe(true);
    expect(await inSight(PASTE_BOX)).toEqual([true]);
  });

  it("nothing jumps when a playlist arrives", async () => {
    await setScreen(page, width, height);
    let come = async () => {};
    await loadPlaylist(6, {
      waitsFor: ".playlist-found .skeleton .playlist-row",
      goes: async () => {
        come = await holdAddress(page, "/playlist");
        await open(importPage);
      },
    });
    await settled(page);
    const parts = async () => ({
      form: await boxes(".playlist-import, .import-row .btn, .save-bar"),
      head: await boxes(".playlist-found .playlist-head"),
      rows: await boxes(ROWS),
    });
    const before = await parts();
    expect(before.rows).toHaveLength(6);
    await come();
    await page.waitForSelector(`${ROWS} input`);
    await settled(page);
    expect(await parts()).toEqual(before);
  });

  it("why songs couldn't be added is in sight, each time, and Add songs stays under the finger", async () => {
    await setScreen(page, width, height);
    await answers(page, "/songs/batch");
    await loadPlaylist(30);
    await failsInSight({ within: ".save-bar", press: ADD });
    await staysUnderTheFinger(ADD, "Can't reach the server. Check your connection.");
  });

  it("the longest names stay in their own rows", async () => {
    await setScreen(page, width, height);
    await loadPlaylist(1, { name: UNBROKEN_NAME, tracks: [{ title: UNBROKEN_NAME, artist: UNBROKEN_NAME }] });
    await settled(page);
    expect(await sideways()).toBe(0);
    const [row] = await boxes(ROWS);
    const [badge] = await boxes(`${ROWS} .badge`);
    const [words] = await wordLines(page, `${ROWS} .grow`);
    expect(words.length).toBeGreaterThan(0);
    for (const { left, right } of words) {
      expect(left).toBeGreaterThanOrEqual(row.left);
      expect(right).toBeLessThanOrEqual(badge.left);
    }
  });
});

it.each([
  { width: 390, height: 844 },
  { width: 844, height: 390 },
])("at $width px what it holds is as wide as its Save bar", async ({ width, height }) => {
  await setScreen(page, width, height);
  await loadPlaylist(3);
  const [bar] = await boxes(".save-buttons");
  for (const part of [".playlist-import", ".playlist-found"]) {
    const [{ left, width }] = await boxes(part);
    expect({ part, left, width }).toEqual({ part, left: bar.left, width: bar.width });
  }
});

it.each([
  { width: 1280, height: 800, stays: true },
  { width: 1280, height: 600, stays: false },
])("at $width x $height px, beside a long playlist, the form stays in sight: $stays", async ({ width, height, stays }) => {
  await setScreen(page, width, height);
  await loadPlaylist(60);
  await page.evaluate(() => scrollTo(0, 1500));
  await settled(page);
  expect(await inSight(LINK_BOX)).toEqual([stays]);
  if (!stays) return;
  const [form] = await boxes(".playlist-import");
  const [bar] = await boxes(".save-bar");
  expect(form.top).toBeGreaterThanOrEqual(Math.floor(bar.top + bar.height));
});
