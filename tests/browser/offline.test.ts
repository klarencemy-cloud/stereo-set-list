import { beforeEach, describe, expect, it } from "vitest";
import type { Me } from "../../src/shared/hq";
import { logIn, setScreen } from "./chrome";
import { app, importPage, look, open, page, type Path, press, usePhone } from "./coveredPhone";
import { addressesLeftOut, pagesLeftOut } from "./pagesWith";
import { PERSON, personWithHq } from "./server";

// Every page where someone changes something says so once the phone has no internet, before they type.
usePhone();

const NOTE = "::-p-text(Changes need internet.)";
const CHANGES = "No internetChanges need internet.";
const OLD = "No internetThis is what this phone last loaded. Changes need internet.";

/** What it says, inside something a screen reader reads out as it comes. */
const said = () => page.$$eval('[role="status"] .note', (notes) => notes.filter((note) => note.checkVisibility()).map((note) => note.textContent));
const loseInternet = async () => {
  await page.setOfflineMode(true);
  await page.waitForSelector(NOTE);
};

const aSong = () => `/songs/${app.songIds[0]}`;
const PAGES: { what: string; path: Path; shows: string; /** A form has nothing on show that can be old. */ form?: true; /** Who is logged in, when it is about them. */ me?: Me }[] = [
  { what: "Gigs", path: "/", shows: ".next-gig" },
  { what: "a gig", path: () => `/gigs/${app.gigId}`, shows: ".setlist-row" },
  { what: "Import Playlist", path: importPage, shows: ".import-row" },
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
  { what: "choosing a name", path: "/", shows: "form", form: true, me: { ...PERSON, displayName: "" } },
  {
    what: "a deleted HQ",
    path: "/",
    shows: ".actions",
    form: true,
    me: personWithHq({ role: "owner", deleted: { until: "2099-01-01T00:00:00.000Z", canRestore: true } }),
  },
];

describe.each([
  { screen: "a phone", width: 360, height: 740 },
  { screen: "a computer", width: 1280, height: 800 },
])("on $screen without internet", ({ width, height }) => {
  beforeEach(() => setScreen(page, width, height));

  it.each(PAGES)("$what says that changes need it, until it is back", async ({ path, shows, form = false, me }) => {
    if (me) {
      app.answerMe(me);
      await logIn(page, me);
    }
    await open(path);
    await page.waitForSelector(`${shows}:not(.skeleton *)`);
    expect(await page.$(NOTE)).toBeNull();
    await loseInternet();
    expect(await said()).toEqual([form ? CHANGES : OLD]);
    expect((await look()).problems).toEqual([]);
    // Not on paper, with the browser's own Print.
    await page.emulateMediaType("print");
    expect(await page.$$eval(".note", (notes) => notes.filter((note) => note.checkVisibility()).length)).toBe(0);
    await page.emulateMediaType("screen");
    await page.setOfflineMode(false);
    await page.waitForSelector(NOTE, { hidden: true });
  });
});

/** Pages that show something from the server, and so can fail to. */
const LOADING: { what: string; path: Path }[] = [
  { what: "Gigs", path: "/" },
  { what: "a gig", path: () => `/gigs/${app.gigId}` },
  { what: "Import Playlist", path: importPage },
  { what: "Songs", path: "/songs" },
  { what: "a song", path: aSong },
  { what: "Original Songs", path: "/tracks" },
  { what: "the calendar", path: "/calendar" },
  { what: "Categories", path: "/calendar/categories" },
  { what: "the HQ", path: "/hq" },
  { what: "Edit song", path: () => `${aSong()}/edit` },
  { what: "Edit event", path: () => `/calendar/events/${app.eventId}` },
];

it("every page with the note is among these", () => {
  expect(addressesLeftOut(/<OfflineNote\b/, PAGES)).toEqual([]);
  expect(pagesLeftOut(/<OfflineNote\b[^]*<\w+Skeleton\b/, LOADING)).toEqual([]);
});

describe("without internet", () => {
  it.each(LOADING)("$what that couldn't load says so too, but not that it is old", async ({ path }) => {
    await page.setRequestInterception(true);
    page.on("request", (request) => void (/\/api\/hq\//.test(request.url()) ? request.abort() : request.continue()));
    await open(path);
    await page.waitForSelector(".note.bad");
    await loseInternet();
    expect(await said()).toEqual([CHANGES]);
    expect((await look()).problems).toEqual([]);
  });

  it("Original Songs still says so beside what is wrong with a change", async () => {
    await open("/tracks");
    await page.locator(".track-more-btn").click();
    await page.locator(".track-more ::-p-text(Rename)").click();
    await loseInternet();
    await page.locator(".action-sheet input").click({ count: 3 });
    await page.keyboard.press("Backspace");
    await press(".action-sheet .btn.primary");
    await page.waitForSelector("::-p-text(Enter a title.)");
    expect(await said()).toEqual([OLD]);
  });

  it("stage never says so", async () => {
    await open(aSong);
    await press("::-p-xpath(//button[normalize-space()='Stage'])");
    await page.waitForSelector(".stage-bar");
    await page.setOfflineMode(true);
    await page.waitForFunction(() => !navigator.onLine);
    expect(await page.$(NOTE)).toBeNull();
  });
});
