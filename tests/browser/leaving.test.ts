import { beforeEach, expect, it } from "vitest";
import { button, settled } from "./chrome";
import { app, open, page, type Path, press, usePhone } from "./coveredPhone";

// jsdom lays nothing out, so only here can a page lose its place.
usePhone();
beforeEach(() => page.setViewport({ width: 390, height: 600, isMobile: true, hasTouch: true }));

const place = () => page.evaluate(() => scrollY);
async function toTheEnd() {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await settled(page);
  return place();
}

const CANCEL_SONG = '::-p-aria([name="Cancel"][role="link"])';
const CANCEL_EVENT = button("Cancel without saving");
const MENU = '.bottom-nav a[href="/tracks"]';
const songForm = () => `/songs/${app.songIds[0]}/edit`;
const eventForm = () => `/calendar/events/${app.eventId}`;

it.each<{ what: string; path: Path; box: string; leave: string }>([
  { what: "Cancel on the song form", path: songForm, box: "#song-panel-details input", leave: CANCEL_SONG },
  { what: "the menu on the song form", path: songForm, box: "#song-panel-details input", leave: MENU },
  { what: "Cancel on the event form", path: eventForm, box: '[data-box="title"] input', leave: CANCEL_EVENT },
  { what: "the menu on the event form", path: eventForm, box: '[data-box="title"] input', leave: MENU },
])("$what asks about what isn't saved without moving the page", async ({ path, box, leave }) => {
  // The page this tab had before leaves its place behind, under the key that every page opened by its address has.
  await open("/songs");
  await page.waitForSelector(".song-row");
  await open(path);
  await page.locator(box).fill("Another Made Up Title");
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
  await page.waitForSelector(".song-info");
  expect(await place()).toBe(0);
  await page.goBack();
  await page.waitForSelector(".song-row");
  await settled(page);
  expect(await place()).toBe(before);
});
