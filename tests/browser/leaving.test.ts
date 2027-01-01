import { beforeEach, expect, it } from "vitest";
import { button, settled } from "./chrome";
import { app, importPage, open, page, pasteSongs, type Path, press, usePhone } from "./coveredPhone";

// jsdom lays nothing out, so only here can a page lose its place.
usePhone();
beforeEach(() => page.setViewport({ width: 390, height: 600, isMobile: true, hasTouch: true }));

const place = () => page.evaluate(() => scrollY);
async function toTheEnd() {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await settled(page);
  return place();
}

const CANCEL_LINK = '::-p-aria([name="Cancel"][role="link"])';
const CANCEL_EVENT = button("Cancel without saving");
const MENU = '.bottom-nav a[href="/tracks"]';
const PASTE_BOX = ".import-page textarea";
const LONG_LIST = Array.from({ length: 30 }, (_, i) => `Made Up Song ${i} - Nobody`).join("\n");
const songForm = () => `/songs/${app.songIds[0]}/edit`;
const eventForm = () => `/calendar/events/${app.eventId}`;

it.each<{ what: string; path: Path; opens?: () => Promise<unknown>; box: string; leave: string; typed?: string }>([
  { what: "Cancel on the song form", path: songForm, box: "#song-panel-details input", leave: CANCEL_LINK },
  { what: "the menu on the song form", path: songForm, box: "#song-panel-details input", leave: MENU },
  { what: "Cancel on the event form", path: eventForm, box: '[data-box="title"] input', leave: CANCEL_EVENT },
  { what: "the menu on the event form", path: eventForm, box: '[data-box="title"] input', leave: MENU },
  { what: "Cancel on Import Playlist", path: importPage, opens: () => pasteSongs(), box: PASTE_BOX, leave: CANCEL_LINK, typed: LONG_LIST },
  { what: "the menu on Import Playlist", path: importPage, opens: () => pasteSongs(), box: PASTE_BOX, leave: MENU, typed: LONG_LIST },
])("$what asks about what isn't saved without moving the page", async ({ path, opens, box, leave, typed = "Another Made Up Title" }) => {
  // The page this tab had before leaves its place behind, under the key that every page opened by its address has.
  await open("/songs");
  await page.waitForSelector(".song-row");
  await open(path);
  await opens?.();
  await page.locator(box).fill(typed);
  const before = await toTheEnd();
  expect(before).toBeGreaterThan(50);
  await press(leave);
  await page.waitForSelector(button("Keep editing"));
  await settled(page);
  expect(await place(), "with the question open").toBe(before);
  // With the key: a press this soon is taken for the second tap of a double tap.
  await page.focus(button("Keep editing"));
  await page.keyboard.press("Enter");
  await page.waitForSelector(".question-sheet", { hidden: true });
  await settled(page);
  expect(await place(), "after Keep editing").toBe(before);
});

it("a page opened by a link starts at its top, and Back is where the page before was left", async () => {
  await open("/songs");
  await page.waitForSelector(".song-row");
  const before = await toTheEnd();
  expect(before).toBeGreaterThan(50);
  await page.evaluate(() => document.querySelector<HTMLElement>(".song-row:last-child a, a.song-row:last-child")!.click());
  await page.waitForSelector(".song-head");
  expect(await place()).toBe(0);
  await page.goBack();
  await page.waitForSelector(".song-row");
  await settled(page);
  expect(await place()).toBe(before);
});
