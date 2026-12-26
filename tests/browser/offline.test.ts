import { beforeEach, describe, expect, it } from "vitest";
import { app, look, open, page, type Path, usePhone } from "./coveredPhone";

// Every page where someone changes something says so once the phone has no internet, before they type.
usePhone();

const NOTE = "::-p-text(Changes need internet.)";
const LAST_LOADED = "This is what this phone last loaded.";

const aSong = () => `/songs/${app.songIds[0]}`;
const PAGES: { what: string; path: Path; shows: string; /** A form has nothing on show that can be old. */ form?: true }[] = [
  { what: "Gigs", path: "/", shows: ".next-gig" },
  { what: "a gig", path: () => `/gigs/${app.gigId}`, shows: ".setlist-row" },
  { what: "Songs", path: "/songs", shows: ".song-row" },
  { what: "a song", path: aSong, shows: ".tool-row" },
  { what: "a song from a gig", path: () => `${aSong()}?gig=${app.gigId}`, shows: ".song-bar" },
  { what: "Original Songs", path: "/tracks", shows: ".track-card" },
  { what: "the calendar", path: "/calendar", shows: ".cal-day" },
  { what: "Categories", path: "/calendar/categories", shows: ".category-row" },
  { what: "the HQ", path: "/hq", shows: ".member" },
  { what: "Add song", path: "/songs/new", shows: ".form-panel", form: true },
  { what: "Edit song", path: () => `${aSong()}/edit`, shows: ".form-panel", form: true },
  { what: "New event", path: "/calendar/new", shows: ".event-card", form: true },
  { what: "Edit event", path: () => `/calendar/events/${app.eventId}`, shows: ".event-card", form: true },
  { what: "Create an HQ", path: "/hq/new", shows: "form", form: true },
  { what: "Account", path: "/account", shows: ".account-email", form: true },
];

describe.each([
  { screen: "a phone", width: 360, height: 740 },
  { screen: "a computer", width: 1280, height: 800 },
])("on $screen without internet", ({ width, height }) => {
  beforeEach(() => page.setViewport({ width, height, isMobile: width < 900, hasTouch: width < 900 }));

  it.each(PAGES)("$what says that changes need it, until it is back", async ({ path, shows, form = false }) => {
    await open(path);
    await page.waitForSelector(`${shows}:not(.skeleton *)`);
    expect(await page.$(NOTE)).toBeNull();
    await page.setOfflineMode(true);
    await page.waitForSelector(NOTE);
    expect(await page.$$eval(".note", (notes) => notes.map((note) => note.textContent))).toEqual([`No internet${form ? "" : LAST_LOADED + " "}Changes need internet.`]);
    expect((await look()).problems).toEqual([]);
    // Not on paper, with the browser's own Print.
    await page.emulateMediaType("print");
    expect(await page.$$eval(".note", (notes) => notes.filter((note) => note.checkVisibility()).length)).toBe(0);
    await page.emulateMediaType("screen");
    await page.setOfflineMode(false);
    await page.waitForSelector(NOTE, { hidden: true });
  });
});
