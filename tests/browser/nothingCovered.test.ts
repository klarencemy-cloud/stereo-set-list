import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { HqDetails, HqSummary, Me } from "../../src/shared/hq";
import { findBadButtons } from "./buttons";
import { button, logIn, newPhone, openChrome, openRehearsal, openStageTools, openToday, setMotion, settled } from "./chrome";
import { findCovered } from "./covered";
import { INVITE_CODE, PERSON, UNBROKEN_NAME, startApp } from "./server";

// The other tests run in a pretend browser that lays nothing out, so they can't see one thing lying over another. This
// opens the built app in the Chrome on this computer. It has happened three times: the next song's title over the Speed
// button, the Now playing card over a page's last line, and the stage controls over the bottom lines with Notes on.

const SCREENS = [
  { screen: "phone upright", width: 375, height: 667 },
  { screen: "phone sideways", width: 667, height: 375 },
  { screen: "tablet", width: 820, height: 1180 },
  { screen: "computer", width: 1280, height: 800 },
];

const STATUS = "Added 13 events, up to 19 March.";

let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
let context: BrowserContext;
let page: Page;

beforeAll(async () => {
  app = await startApp();
  browser = await openChrome();
});
afterAll(async () => {
  await browser?.close();
  app?.stop();
});
beforeEach(async () => {
  ({ context, page } = await newPhone(browser));
  await logIn(page);
  // No offline copies: every page comes from this run's build.
  await page.evaluateOnNewDocument(() => void Reflect.deleteProperty(Navigator.prototype, "serviceWorker"));
});
afterEach(() => {
  app.answerMe(PERSON);
  app.answerHq({});
  return context.close();
});

/** A path is a function where it is only known once the app has started. */
type Path = string | (() => string);
const open = (path: Path) => page.goto(app.url + (typeof path === "string" ? path : path()));
const press = (selector: string) => page.locator(selector).click();

async function look(within?: string) {
  await settled(page);
  return page.evaluate(findCovered, within);
}

/** A name someone else chose can be too long for a button. */
const badButtons = (within: string) => page.evaluate(findBadButtons, within);

/** Where an open sheet is: from the bottom on a phone, in the middle on a computer, and never past the screen. */
const placeOf = (sheet: string) =>
  page.$eval(sheet, (el) => {
    const { left, right, top, bottom, width } = el.getBoundingClientRect();
    const near = (a: number, b: number) => Math.abs(a - b) <= 1;
    if (top < 0 || left < 0 || right > innerWidth || bottom > innerHeight + 1) return "past the screen";
    if (near(bottom, innerHeight) && near(width, innerWidth)) return "from the bottom";
    return near(left + right, innerWidth) && near(top + bottom, innerHeight) ? `in the middle, ${width} px wide` : `at ${left}, ${top}`;
  });

/** The least room between two things under each other in a sheet. */
const smallestGap = (sheet: string) =>
  page.$eval(sheet, (el) => {
    const parts = [...el.querySelectorAll(":scope > :not(form), :scope > form > *")].map((part) => part.getBoundingClientRect()).filter(({ height }) => height > 0);
    return Math.min(...parts.slice(1).map(({ top }, i) => top - parts[i].bottom));
  });

/** How much of the screen the top bar takes while the page scrolls: none on a phone on its side, where it scrolls away. */
const barStays = () => page.$eval(".topbar", (bar) => (getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : 0));

/** Opens the calendar with something just done, as the event form does after saving. */
async function sayOnCalendar() {
  await page.evaluate((status) => {
    history.pushState({ usr: { status }, key: "made-up", idx: 1 }, "", "/calendar");
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, STATUS);
  await page.waitForSelector(`::-p-text(${STATUS})`);
}

/** How far the page can be moved sideways, which it never should. */
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const [{ name: LONG_NAME }] = PERSON.hqs;
const SWITCHER = button(`${LONG_NAME}. Switch HQ`);

async function openGigSong() {
  await press(`.next-gig-actions a[href="/gigs/${app.gigId}"]`);
  await press(`.setlist-row[href="/songs/${app.songIds[0]}?gig=${app.gigId}"]`);
  await page.waitForSelector(".song-bar .bar-next-title");
}

const LAST_RECORDING = button("Play Made Up Recording 8");
const recordingsShown = () => page.waitForSelector(LAST_RECORDING);

async function openList() {
  await press(button("List"));
  await page.waitForSelector(".cal-list");
}

async function playRecording() {
  await open("/tracks");
  await press(button("Play Made Up Recording 1"));
  await page.waitForSelector(".now-playing");
}

async function leaveSongForm() {
  await page.locator("#song-panel-details input").fill("Another Made Up Title");
  await press('::-p-aria([name="Cancel"][role="link"])');
}

async function changeFloorSheet() {
  await press(".pe-page");
  await page.keyboard.type("Made up");
  await press(button("Close"));
}

/** Every save under `part` finds that a bandmate has saved `theirs` meanwhile. */
async function bandmateSaved(part: string, theirs: object) {
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (request.method() === "GET" || !request.url().includes(part)) return void request.continue();
    const current = { ...(await (await fetch(request.url())).json()), ...theirs, updatedAt: "2099-01-01T00:00:00.000Z" };
    await request.respond({ status: 409, contentType: "application/json", body: JSON.stringify({ message: "Someone else changed this.", current }) });
  });
}

describe.each(SCREENS)("on a $screen ($width x $height), nothing lies over", ({ width, height }) => {
  const phone = width < 900;
  const SHEET_PLACE = phone ? "from the bottom" : "in the middle, 460 px wide";
  beforeEach(() => page.setViewport({ width, height, isMobile: true, hasTouch: true }));

  it("a song", async () => {
    await open(`/songs/${app.songIds[0]}`);
    await page.waitForSelector(".sheet-line");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Autoscroll", "Stage", "Made up words for line number 24"]));
  });

  it("a gig's song, with the bar for the songs around it", async () => {
    await open("/");
    await openGigSong();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Autoscroll", "Speed: 1", "Made up words for line number 24"]));
  });

  it("Original Songs, while a recording plays", async () => {
    await playRecording();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Play Made Up Recording 8", "Mute"]));
  });

  it("a gig's song, while a recording plays", async () => {
    await playRecording();
    await press('nav a[href="/"]');
    await openGigSong();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Mute", "Speed: 1", "Made up words for line number 24"]));
  });

  it("a song, with the bar that says access was lost, which stays in sight", async () => {
    app.answerMe({ ...PERSON, hqs: [] });
    await open(`/songs/${app.songIds[0]}`);
    await page.waitForSelector(".sheet-line");
    await page.waitForSelector(".access-bar");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    // What was looked at is named by its first 60 letters.
    expect(checked).toEqual(expect.arrayContaining(["Continue", `You're no longer in ${PERSON.hqs[0].name}.`.slice(0, 60), "Stage", "Made up words for line number 24"]));

    const top = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      return document.querySelector(".access-bar")!.getBoundingClientRect().top;
    });
    expect(top).toBe(await barStays());

    // Not on stage: there it waits until stage closes.
    const shown = () => page.$eval(".access-bar", (bar) => getComputedStyle(bar).display !== "none");
    await press(button("Stage"));
    await page.waitForSelector("body.stage");
    expect(await shown()).toBe(false);
    await page.keyboard.press("Escape");
    await page.waitForSelector("body:not(.stage)");
    expect(await shown()).toBe(true);
  });

  it("stage's lines, with Notes on", async () => {
    await open(`/songs/${app.songIds[0]}`);
    await press(button("Stage"));
    await press(button("Notes"));
    await page.waitForSelector(".stage-note-panel");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Notes", "Made up words for line number 1"]));
  });

  // They lie over the slide's lines on purpose, so only the controls themselves are looked at.
  it("stage's tools and panels", async () => {
    await open(`/songs/${app.songIds[0]}?gig=${app.gigId}`);
    await press(button("Stage"));
    const shown = async (...names: string[]) => {
      const { checked, problems } = await look(".stage-controls");
      expect(problems).toEqual([]);
      expect(checked).toEqual(expect.arrayContaining(names));
      expect(await badButtons(".stage-controls")).toEqual([]);
    };
    await openStageTools(page);
    await shown("2 columns", "Bigger text", "Colours", "Save", "Notes", "Exit stage");
    await press(button("Colours"));
    await page.waitForSelector(".stage-colours");
    await shown("Automatic", "Yellow");
    await press(button("Colours"));
    await openStageTools(page);
    await press(button("Save"));
    await page.waitForSelector(".stage-save");
    await shown("Save stage PDF");
  });

  it("the top bar, with an HQ name too long for it", async () => {
    await open("/");
    await page.waitForSelector(".next-gig");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining([`${LONG_NAME}. Switch HQ`, "Account", "Gigs", "Tools"]));
    expect(await sideways()).toBe(0);
  });

  it("the open switcher", async () => {
    const me: Me = {
      ...PERSON,
      hqs: [
        ...PERSON.hqs,
        { id: "h2", name: "Night Shift", cover: "square", role: "owner" },
        { id: "h3", name: "Another Made Up Band With A Very Long Name", cover: "wide", role: "admin" },
        { id: "h4", name: "Old Band", cover: "", role: "owner", deleted: { until: "2099-01-01T00:00:00.000Z", canRestore: true } },
      ],
    };
    app.answerMe(me);
    await page.evaluateOnNewDocument((kept) => localStorage.setItem("stereo-set:me", kept), JSON.stringify(me));
    await open("/");
    await press(SWITCHER);
    await page.waitForSelector(".hq-list");
    const { checked, problems } = await look(".hq-list");
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Close", "Night Shift Owner", "O Old Band Deleted", "Create an HQ", "Join with a code"]));
    // On a computer it opens under the button it belongs to.
    expect(await placeOf(".hq-list")).toBe(phone ? SHEET_PLACE : "at 28, 68");
    expect(checked.some((name) => name.startsWith("Members and invite"))).toBe(true);
    expect(await sideways()).toBe(0);
  });

  const TYPED = "somebody.with.a.very.long.address@a-made-up-place.example.com";
  it.each<{ what: string; path: string; me?: Me; ready?: () => Promise<void>; shows: string[] }>([
    { what: "Log in", path: "/", shows: ["Tools", "Continue with Google", "Email", "Password", "Forgot password?"] },
    { what: "Sign up", path: "/?login=signup", shows: ["Your bandmates see this name, never your email.", "Email", "At least 8 characters."] },
    {
      what: "Check your email",
      path: "/?login=signup",
      ready: async () => {
        await page.locator('input[autocomplete="nickname"]').fill("Somebody");
        await page.locator('input[type="email"]').fill(TYPED);
        await page.locator('input[type="password"]').fill("made up password");
        await press('button[type="submit"]');
        await page.waitForSelector("::-p-text(Check your email)");
      },
      shows: ["Send it again", "Use a different email", "Log in"],
    },
    { what: "Forgot your password?", path: "/forgot", shows: ["Email", "Send the link", "Back to log in"] },
    { what: "an email link's page to finish signing up", path: "/confirm?token_hash=x", shows: ["Type the password you want to use.", "Finish signing up"] },
    { what: "an email link's page for a new password", path: "/new-password?token_hash=x", shows: ["At least 8 characters.", "Save and log in"] },
    { what: "an email link that has ended", path: "/confirm", shows: ["This link has ended", "Send the link", "Log in"] },
    { what: "that link for someone logged in", path: "/confirm", me: PERSON, shows: ["You're already logged in.", "Open the site"] },
    { what: "the page that asks for a name", path: "/", me: { ...PERSON, displayName: "", suggestedName: "Nobody" }, shows: ["What should your band call you?", "Continue", "Log out"] },
    { what: "a person in no HQ", path: "/", me: { ...PERSON, hqs: [] }, shows: ["Hi Nobody. Where's your band?", "Just use the tuner and metronome", "Account"] },
    { what: "creating an HQ", path: "/hq/new", me: PERSON, shows: ["Name your HQ", "HQ name", "Create HQ", "Cancel"] },
    { what: "typing an invite code", path: "/join", me: PERSON, shows: ["Enter your invite code", "Invite code", "Continue"] },
    { what: "an invite, logged in", path: `/join/${INVITE_CODE}`, me: PERSON, shows: ["Somebody invited you", "4 members", "Not now"] },
    { what: "an invite, logged out", path: `/join/${INVITE_CODE}`, shows: ["Somebody invited you", "Sign up to join", "Log in to join"] },
    {
      what: "logging in from an invite",
      path: `/join/${INVITE_CODE}`,
      ready: () => press(button("Log in to join")),
      shows: ["You're joining Another Made Up Band With A Very Long Name HQ", "Email", "Password"],
    },
    { what: "Tools, logged out", path: "/tools", shows: ["Log in", "Sign up"] },
    { what: "Privacy, logged out", path: "/privacy", shows: ["Log in", "stereobloc05@gmail.com"] },
  ])("$what", async ({ path, me = null, ready, shows }) => {
    app.answerMe(me);
    // Nothing kept on this phone about who was logged in.
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await open(path);
    await ready?.();
    await page.waitForSelector(`::-p-text(${shows[0]})`);
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(shows));
    expect(await sideways()).toBe(0);
    expect(await badButtons("main")).toEqual([]);
    const small = await page.evaluate(
      () => [...document.querySelectorAll('main form input:not([type="file"])')].filter((input) => parseFloat(getComputedStyle(input).fontSize) < 16).length,
    );
    // iPhones zoom in on a box with smaller letters.
    expect(small).toBe(0);
  });

  const deleteCategory = async (row: string) => {
    await press(row);
    await page.waitForSelector(".action-sheet");
    await press(button("Delete category"));
  };
  /** On a phone, what a gig can do is in its More menu. */
  const pressInMore = async (what: string) => {
    if (phone) await press(button("More actions"));
    await press(button(what));
  };
  const changeGigName = async () => {
    await pressInMore("Edit details");
    await page.locator("main .field input").fill("Another Made Up Show");
  };
  // `inside`: only that part is looked at.
  it.each<{ what: string; path?: Path; ready: string; opens?: () => Promise<void>; inside?: string; sheet?: string; shows: string[] }>([
    { what: "the calendar's month", ready: ".cal-month", shows: ["Calendar", "New event", "Month", "List", "Today", "Next month", "Edit categories"] },
    { what: "the calendar's list", ready: ".cal-month", opens: () => press(button("List")), shows: ["New event", "Month", "Show past", "Made Up Photos", "Edit categories"] },
    { what: "a full day of the calendar", ready: ".cal-month", opens: () => openToday(page), sheet: ".calendar-sheet", shows: ["Made Up Photos", "New event on this day", "Close"] },
    {
      what: "an event's details",
      ready: ".cal-month",
      opens: () => openRehearsal(page),
      sheet: ".calendar-sheet",
      shows: ["Rehearsal", "A Made Up Studio In A Very Long Street 123", "Edit", "Delete", "Close"],
    },
    {
      what: "deleting an event",
      ready: ".cal-month",
      opens: async () => {
        await openRehearsal(page);
        await press(button("Delete"));
        await page.waitForSelector("::-p-text(This cannot be undone)");
      },
      sheet: ".action-sheet",
      shows: ["Delete", "Cancel"],
    },
    { what: "a new event", path: "/calendar/new", ready: ".event-main", shows: ["Close without saving", "Save event", "Title", "Date", "Location", "Notes"] },
    { what: "an event with its time wheel open", path: "/calendar/new", ready: ".event-main", opens: () => press('[aria-label^="Ends: "]'), shows: ["Starts: 19:00", "No end", "Location"] },
    { what: "an event's open category menu", path: "/calendar/new", ready: ".event-main", opens: () => press(".event-category"), inside: ".event-menu", shows: ["Rehearsal", "Recording", "Add a category"] },
    {
      what: "an event with a category being added",
      path: "/calendar/new",
      ready: ".event-main",
      opens: async () => {
        await press(".event-category");
        await press(".event-menu .add");
      },
      shows: ["Name of the new category", "Cancel", "Save event"],
    },
    { what: "Categories", path: "/calendar/categories", ready: ".category-row", shows: ["Calendar", "Add a category"] },
    { what: "changing a category", path: "/calendar/categories", ready: ".category-row", opens: () => press(".category-row"), sheet: ".action-sheet", shows: ["Name", "Save", "Delete category", "Cancel"] },
    { what: "adding a category", path: "/calendar/categories", ready: ".category-row", opens: () => press(button("Add a category")), sheet: ".action-sheet", shows: ["Name", "Add category", "Cancel"] },
    {
      what: "deleting a category in use",
      path: "/calendar/categories",
      ready: ".category-row",
      opens: () => deleteCategory(".category-row"),
      sheet: ".action-sheet",
      shows: ["Move events and delete", "Cancel"],
    },
    {
      what: "deleting a category no event uses",
      path: "/calendar/categories",
      ready: ".category-row",
      opens: () => deleteCategory(`::-p-xpath(//main//button[contains(., "${UNBROKEN_NAME.slice(0, 30)}")])`),
      sheet: ".action-sheet",
      shows: ["Delete category", "Cancel"],
    },
    {
      what: "a gig's Stage PDF sheet",
      path: () => `/gigs/${app.gigId}`,
      ready: ".gig-primary",
      opens: () => pressInMore("Save stage PDF"),
      sheet: ".stage-pdf-sheet",
      shows: ["Close", "Every song in the setlist", "Save stage PDF"],
    },
    { what: "leaving with unsaved changes", path: () => `/songs/${app.songIds[0]}/edit`, ready: ".form-tabs", opens: leaveSongForm, sheet: ".question-sheet", shows: ["You have unsaved changes.", "Keep editing", "Leave without saving"] },
    { what: "deleting a gig", path: () => `/gigs/${app.gigId}`, ready: ".gig-primary", opens: () => pressInMore("Delete gig"), sheet: ".question-sheet", shows: ["This cannot be undone.", "Delete gig", "Cancel"] },
    {
      what: "throwing away changes to a print",
      path: () => `/gigs/${app.gigId}`,
      ready: ".gig-primary",
      opens: async () => {
        await pressInMore("Print setlist");
        await changeFloorSheet();
      },
      sheet: ".question-sheet",
      shows: ["Nothing here is saved.", "Keep editing", "Throw away"],
    },
    ...[
      { over: "the print editor", opener: "Print setlist", panel: ".pe-page" },
      { over: "its Stage PDF sheet", opener: "Save stage PDF", panel: ".stage-pdf-sheet" },
    ].map(({ over, opener, panel }) => ({
      what: `leaving a gig, over ${over}`,
      path: "/",
      ready: ".next-gig",
      opens: async () => {
        await press(".next-gig-actions .btn");
        await page.waitForSelector(".gig-primary");
        await changeGigName();
        await pressInMore(opener);
        await page.waitForSelector(panel);
        await page.evaluate(() => history.back());
      },
      sheet: ".question-sheet",
      shows: ["You have unsaved changes.", "Keep editing", "Leave without saving"],
    })),
    { what: "deleting a song", path: () => `/songs/${app.songIds[0]}/edit`, ready: ".form-tabs", opens: () => press(button("Delete song")), sheet: ".question-sheet", shows: ["This cannot be undone.", "Delete song", "Cancel"] },
    {
      what: "deleting an original song",
      path: "/tracks",
      ready: ".track-card",
      opens: async () => {
        if (phone) await press("[aria-label^='More for']");
        await press(".track-menu .danger");
      },
      sheet: ".question-sheet",
      shows: ["This also deletes its song page, lyrics and chords.", "Delete", "Cancel"],
    },
    {
      what: "replacing a bandmate's tempo",
      path: () => `/songs/${app.songIds[0]}`,
      ready: ".tool-row",
      opens: async () => {
        await bandmateSaved("/songs/", { bpm: 88 });
        await press(button("Metronome · 120"));
        await press(button("Faster"));
        await press(button("Save as song tempo"));
        await press(button("Reload"));
        await press(button("Save as song tempo"));
      },
      sheet: ".question-sheet",
      shows: ["The song's tempo has changed since you chose yours.", "Replace tempo", "Cancel"],
    },
    // On a computer More isn't a sheet: its buttons are beside the setlist.
    ...(phone
      ? [{ what: "a gig's More sheet", path: () => `/gigs/${app.gigId}`, ready: ".gig-primary", opens: () => press(button("More actions")), sheet: ".gig-actions", shows: ["Edit details", "Save stage PDF", "Delete gig", "Cancel"] }]
      : []),
    { what: "a song's Listen sheet", path: () => `/songs/${app.songIds[1]}`, ready: ".tool-row", opens: () => press(button("Listen")), sheet: ".listen-sheet", shows: ["Close", "Reference video"] },
    { what: "a new gig with its time wheel open", path: "/", ready: ".next-gig", opens: () => press(button("New gig")).then(() => press(".time-field")), shows: ["Start time: 19:00", "Remove time"] },
  ])("$what", async ({ path = "/calendar", ready, opens, sheet, inside = sheet ?? "main", shows }) => {
    await open(path);
    await page.waitForSelector(ready);
    await opens?.();
    await page.waitForSelector(inside);
    const { checked, problems } = await look(inside === "main" ? undefined : inside);
    expect(problems).toEqual([]);
    for (const name of shows) expect(checked.join("\n")).toContain(name);
    expect(await sideways()).toBe(0);
    expect(await badButtons(inside)).toEqual([]);
    expect(await page.$eval(inside, (part) => part.scrollWidth - part.clientWidth)).toBe(0);
    if (sheet) {
      expect(await placeOf(sheet)).toBe(SHEET_PLACE);
      expect(await smallestGap(sheet)).toBeGreaterThan(0);
    }
  });

  it("the calendar's month, with each bar and its time whole within its day", async () => {
    await open("/calendar");
    await page.waitForSelector(".cal-bar-time");
    const cut = await page.$$eval(".cal-bar, .cal-bar-time, .cal-more", (parts) =>
      parts
        .filter((part) => {
          const { width, right, bottom } = part.getBoundingClientRect();
          const day = part.closest(".cal-day")!.getBoundingClientRect();
          return !width || right > day.right + 1 || bottom > day.bottom + 1;
        })
        .map((part) => part.textContent),
    );
    expect(cut).toEqual([]);
  });

  // A phone on its side has no room for the days, those words and Now playing.
  const saysOver = [{ over: "the calendar", plays: false }, ...(height > 500 ? [{ over: "the calendar and Now playing", plays: true }] : [])];
  it.each(saysOver)("$over, while it says what was just done", async ({ plays }) => {
    if (plays) await playRecording();
    else await open("/tracks");
    await sayOnCalendar();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining([STATUS, "New event", ...(plays ? ["Mute"] : [])]));
  });

  const OWNER = { name: UNBROKEN_NAME, role: "owner" } as const;
  const ADMIN = { role: "admin", cover: "square" } as const;
  const pressRow = (title: string) => press(`::-p-xpath(//main//button[contains(., "${title}")])`);
  const JO = "Manage Jo";
  it.each<{ what: string; path?: string; hq?: Partial<HqSummary>; now?: Partial<HqDetails>; opens?: () => Promise<void>; shows: string[] }>([
    { what: "the HQ page, for its owner", hq: OWNER, shows: [JO, "Copy link", "Copy code", "New invite", "Cancel invite", "Add photo", INVITE_CODE] },
    { what: "the HQ page, for an admin, with a photo", hq: ADMIN, shows: [JO, "Change photo", "Remove photo", LONG_NAME] },
    { what: "the HQ page, for a member, without an invite", now: { invite: null }, shows: ["Create an invite", LONG_NAME] },
    { what: "making a new invite", hq: OWNER, opens: () => press(button("New invite")), shows: ["Make a new invite", "Cancel"] },
    { what: "managing a member", hq: OWNER, opens: () => press(button(JO)), shows: ["Make admin", "Remove from HQ", "Cancel"] },
    {
      what: "removing someone with a long name",
      hq: OWNER,
      opens: async () => {
        await press(button(`Manage ${UNBROKEN_NAME.slice(0, 40)}`));
        await page.waitForSelector(".action-sheet");
        await press(button("Remove from HQ"));
      },
      shows: [`Remove ${UNBROKEN_NAME.slice(0, 40)}`, "Cancel"],
    },
    { what: "renaming the HQ", hq: OWNER, opens: () => pressRow("Rename HQ"), shows: ["HQ name", "Save", "Cancel"] },
    { what: "managing an admin", hq: OWNER, opens: () => press(button(`Manage ${UNBROKEN_NAME.slice(0, 40)}`)), shows: ["Take admin away", "Remove from HQ", "Cancel"] },
    {
      what: "handing over an HQ with nobody else in it",
      hq: OWNER,
      now: { members: [{ id: PERSON.id, name: PERSON.displayName, role: "owner", isYou: true }] },
      opens: () => pressRow("Hand over"),
      shows: ["Nobody else is in this HQ yet.", "Cancel"],
    },
    { what: "handing over the HQ", hq: OWNER, opens: () => pressRow("Hand over"), shows: ["Hand over", "Cancel"] },
    { what: "deleting the HQ", hq: OWNER, opens: () => pressRow("Delete HQ"), shows: ["Delete HQ", "Cancel"] },
    { what: "leaving the HQ", hq: { name: UNBROKEN_NAME }, opens: () => pressRow("Leave this HQ"), shows: ["Leave", "Cancel"] },
    { what: "Account", path: "/account", shows: ["Display name", "Save", "Only you can see this.", "Delete account"] },
    { what: "logging out", path: "/account", opens: () => pressRow("Log out"), shows: ["Log out", "Cancel"] },
    { what: "deleting an account", path: "/account", opens: () => press(button("Delete account")), shows: ["Delete account", "Cancel"] },
    { what: "deleting the account of an owner", path: "/account", hq: OWNER, opens: () => press(button("Delete account")), shows: [`Go to ${UNBROKEN_NAME}`.slice(0, 60), "Cancel"] },
  ])("$what", async ({ path = "/hq", hq = {}, now = {}, opens, shows }) => {
    const me: Me = { ...PERSON, email: `${UNBROKEN_NAME}@example.com`, hqs: [{ ...PERSON.hqs[0], ...hq }] };
    app.answerMe(me);
    app.answerHq(now);
    await page.evaluateOnNewDocument((kept) => localStorage.setItem("stereo-set:me", kept), JSON.stringify(me));
    await open(path);
    await page.waitForSelector("main .card");
    const inside = opens ? ".action-sheet" : "main";
    await opens?.();
    await page.waitForSelector(inside);
    const { checked, problems } = await look(opens && inside);
    expect(problems).toEqual([]);
    for (const name of shows) expect(checked.join("\n")).toContain(name);
    expect(await sideways()).toBe(0);
    expect(await badButtons(inside)).toEqual([]);
    // A sheet can be moved up and down, but nothing in it reaches past its side.
    expect(await page.$eval(inside, (part) => part.scrollWidth - part.clientWidth)).toBe(0);
    if (opens) {
      expect(await placeOf(inside)).toBe(SHEET_PLACE);
      expect(await smallestGap(inside)).toBeGreaterThan(0);
    }
  });
});

const SIDEWAYS = { where: "a small phone held sideways", width: 568, height: 320 };
const LOW_WINDOW = { where: "a low window on a computer", width: 1280, height: 400 };

it.each<{ what: string; where: string; width: number; height: number; path: Path; opens: () => Promise<void>; sheet: string }>([
  ...[SIDEWAYS, LOW_WINDOW].flatMap((screen) => [
    { what: "a day", ...screen, path: "/calendar", opens: () => openToday(page), sheet: ".calendar-sheet" },
    { what: "Listen", ...screen, path: () => `/songs/${app.songIds[1]}`, opens: () => press(button("Listen")), sheet: ".listen-sheet" },
    { what: "Switch HQ", ...screen, path: "/", opens: () => press(SWITCHER), sheet: ".hq-list" },
  ]),
  // On a computer More isn't a sheet.
  { what: "More", ...SIDEWAYS, path: () => `/gigs/${app.gigId}`, opens: () => press(button("More actions")), sheet: ".gig-actions" },
])("$what, too long for $where, moves inside itself, and the page behind it stays", async ({ width, height, path, opens, sheet }) => {
  app.answerMe({ ...PERSON, hqs: [...PERSON.hqs, ...Array.from({ length: 12 }, (_, i) => ({ ...PERSON.hqs[0], id: `hq-${i}`, name: `Made Up Band ${i}` }))] });
  await page.setViewport({ width, height });
  await open(path);
  await opens();
  await page.waitForSelector(sheet);
  await settled(page);
  const before = await page.evaluate(() => scrollY);
  const lastButtonShows = () =>
    page.$eval(sheet, (el) => {
      const { bottom } = [...el.querySelectorAll("a, button")].pop()!.getBoundingClientRect();
      return bottom <= el.getBoundingClientRect().bottom;
    });
  expect(await lastButtonShows()).toBe(false);
  const middle = await page.$eval(sheet, (el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  });
  await page.mouse.move(middle.x, middle.y);
  // Twice: once at its end, it doesn't pass the rest on to the page.
  for (let turn = 0; turn < 2; turn++) {
    await page.mouse.wheel({ deltaY: 2000 });
    await settled(page);
  }
  expect(await lastButtonShows()).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

describe("opening a sheet", () => {
  /** The calendar on a phone that is set to `motion`, whatever this computer itself is set to. */
  async function openCalendar(motion: "no-preference" | "reduce") {
    await setMotion(page, motion);
    await page.setViewport({ width: 375, height: 667 });
    await open("/calendar");
    // Each time the sheet gets fainter than it was, it starts sliding in.
    await page.evaluate(() => {
      let [was, count] = [1, 0];
      const watch = () => {
        const sheet = document.querySelector(".bottom-sheet");
        const now = sheet ? Number(getComputedStyle(sheet).opacity) : 1;
        if (now < was) count++;
        document.body.dataset.slides = `${count}`;
        was = now;
        requestAnimationFrame(watch);
      };
      watch();
    });
  }
  const slides = () => page.evaluate(() => document.body.dataset.slides);

  it("slides it in once, also when it leads to another", async () => {
    await openCalendar("no-preference");
    await openToday(page);
    await settled(page);
    expect(await slides()).toBe("1");
    await press(button("Close"));
    await page.waitForFunction(() => !document.querySelector(".bottom-sheet"));
    await settled(page);
    await openRehearsal(page);
    await press(button("Delete"));
    await page.waitForSelector("::-p-text(This cannot be undone)");
    await settled(page);
    expect(await slides()).toBe("2");
  });

  it("doesn't slide it on a phone that is set to reduce motion", async () => {
    await openCalendar("reduce");
    await openToday(page);
    await page.waitForSelector(".bottom-sheet");
    await settled(page);
    expect(await slides()).toBe("0");
  });
});

it("a long HQ name leaves the whole top bar on the narrowest phone", async () => {
  await page.setViewport({ width: 320, height: 568, isMobile: true, hasTouch: true });
  await open("/");
  const right = await (await page.waitForSelector(".account-link"))!.evaluate((link) => link.getBoundingClientRect().right);
  // The room the bar keeps at its sides.
  const SIDE = 14;
  expect(right).toBeLessThanOrEqual(320 - SIDE);
  expect(await sideways()).toBe(0);
});

describe("the frame of the site", () => {
  const box = (selector: string) => page.$eval(selector, (el) => el.getBoundingClientRect().toJSON() as DOMRect);
  const menuWords = () => page.$$eval('nav[aria-label="Main"] a', (links) => links.map((link) => (link as HTMLElement).innerText.trim()));

  it("has the menu at the bottom up to 899 px wide, and in the top bar from 900 px", async () => {
    await page.setViewport({ width: 899, height: 700 });
    await open("/songs");
    await page.waitForSelector('nav[aria-label="Main"]');
    expect((await box('nav[aria-label="Main"]')).bottom).toBe(700);
    expect(await menuWords()).toEqual(["Gigs", "Calendar", "Songs", "Originals", "Tools"]);

    await page.setViewport({ width: 900, height: 700 });
    await settled(page);
    const [bar, menu] = [await box(".topbar"), await box('nav[aria-label="Main"]')];
    expect([menu.top >= bar.top, menu.bottom <= bar.bottom]).toEqual([true, true]);
    expect(await menuWords()).toEqual(["Gigs", "Calendar", "Songs", "Original Songs", "Tools"]);
    expect(await sideways()).toBe(0);
    // Each on one line, beside an HQ's name that is too long.
    expect(await badButtons(".topbar")).toEqual([]);
    expect(await page.$$eval('nav[aria-label="Main"] a', (links) => links.filter((link) => link.getBoundingClientRect().height > 45).length)).toBe(0);
  });

  it.each([375, 1280])("stays in sight at the top as the page moves (%d px)", async (width) => {
    await page.setViewport({ width, height: 600 });
    await open("/tracks");
    await page.waitForSelector(LAST_RECORDING);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    expect((await box(".topbar")).top).toBe(0);
  });

  it("scrolls away on a phone on its side, which has no room for it", async () => {
    await page.setViewport({ width: 667, height: 375 });
    await open("/tracks");
    await page.waitForSelector(LAST_RECORDING);
    await page.evaluate(() => window.scrollTo(0, 200));
    expect((await box(".topbar")).top).toBe(-200);
  });

  it("draws the line around what the keyboard is at in the menu within a phone's screen", async () => {
    await page.setViewport({ width: 375, height: 667 });
    await open("/");
    await page.waitForSelector(".bottom-nav a");
    await page.focus(".bottom-nav a");
    // Back and forth, so it is the keyboard that got there.
    await page.keyboard.press("Tab");
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    const line = await page.evaluate(() => {
      const at = document.activeElement!;
      const { left, bottom } = at.getBoundingClientRect();
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(at);
      const out = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      return { at: at.textContent, drawn: outlineStyle !== "none", inside: left - out >= 0 && bottom + out <= innerHeight };
    });
    expect(line).toEqual({ at: "Gigs", drawn: true, inside: true });
  });

  it("leaves no room for a menu on a page without one", async () => {
    await page.setViewport({ width: 375, height: 667 });
    app.answerMe(null);
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await open("/tools");
    await page.waitForSelector(".tools-sign-up");
    expect(await page.$(".bottom-nav")).toBeNull();
    expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe("4px");
  });

  /** What the keyboard moves to with something that stays in sight over it, or over the line around it. */
  async function hiddenOnTheWay(backwards: boolean) {
    await page.evaluate((backwards) => {
      window.scrollTo(0, backwards ? document.documentElement.scrollHeight : 0);
      const all = [...document.querySelectorAll<HTMLElement>("main :is(a, button)")].filter((el) => el.checkVisibility());
      all[backwards ? all.length - 1 : 0].focus();
    }, backwards);
    const hidden: string[] = [];
    let seen = 0;
    for (let press = 0; press < 30; press++) {
      if (backwards) await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      if (backwards) await page.keyboard.up("Shift");
      const found = await page.evaluate(() => {
        const LINE = 5;
        const at = document.activeElement!;
        const stays = [...document.querySelectorAll("body *")].filter((el) => ["fixed", "sticky"].includes(getComputedStyle(el).position) && el.checkVisibility());
        if (!at.closest("main") || stays.some((bar) => bar.contains(at))) return null;
        const { left, right, top, bottom } = at.getBoundingClientRect();
        const over = stays.filter((bar) => {
          const its = bar.getBoundingClientRect();
          return its.left < right && its.right > left && its.top < bottom + LINE && its.bottom > top - LINE;
        });
        return over.map((bar) => `"${at.getAttribute("aria-label") ?? at.textContent}" at ${Math.round(top)} is under ${bar.className || bar.tagName}`);
      });
      if (found) seen++;
      hidden.push(...(found ?? []));
    }
    expect(seen).toBeGreaterThan(5);
    return hidden;
  }

  it.each<{ what: string; path: Path; shows: string; lost?: true; opens?: () => Promise<unknown>; width?: number; height?: number }>([
    { what: "Original Songs", path: "/tracks", shows: LAST_RECORDING },
    { what: "Original Songs, playing", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, height: 667 },
    { what: "a gig's song", path: "/", shows: ".next-gig-actions a", opens: openGigSong },
    { what: "Original Songs, access lost", path: "/tracks", shows: ".access-bar", lost: true, opens: recordingsShown, width: 320 },
    { what: "Original Songs, access lost, on a computer", path: "/tracks", shows: ".access-bar", lost: true, opens: recordingsShown, width: 900 },
    { what: "Original Songs, playing, on a computer", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, width: 1280 },
    { what: "Original Songs, playing, on a phone on its side", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, width: 667, height: 375 },
    { what: "Original Songs, access lost, on a phone on its side", path: "/tracks", shows: ".access-bar", lost: true, opens: recordingsShown, width: 667, height: 375 },
    { what: "the calendar's list, on a computer", path: "/calendar", shows: button("List"), opens: openList, width: 900 },
    { what: "the calendar's month", path: "/calendar", shows: ".cal-month button.cal-day" },
    { what: "the calendar's list", path: "/calendar", shows: button("List"), opens: openList },
  ])("doesn't cover what the keyboard moves to ($what)", async ({ path, shows, lost, opens, width = 375, height = 600 }) => {
    await page.setViewport({ width, height });
    if (lost) {
      app.answerMe({ ...PERSON, hqs: [{ ...PERSON.hqs[0], name: UNBROKEN_NAME }] });
      await open(path);
      await page.waitForSelector(".hq-button");
      app.answerMe({ ...PERSON, hqs: [] });
    }
    await open(path);
    await page.waitForSelector(shows);
    await opens?.();
    await settled(page);
    expect({ down: await hiddenOnTheWay(false), up: await hiddenOnTheWay(true) }).toEqual({ down: [], up: [] });
  });

  it.each([900, 1280])("opens the switcher right under the HQ's name (%d px)", async (width) => {
    await page.setViewport({ width, height: 700 });
    await open("/songs");
    await press(SWITCHER);
    await page.waitForSelector(".hq-list");
    await settled(page);
    expect((await box(".hq-list")).left).toBe((await box(".hq-button")).left);
  });

  it("has its open switcher over what the calendar just said", async () => {
    await page.setViewport({ width: 375, height: 667 });
    await open("/songs");
    await page.waitForSelector(SWITCHER);
    await sayOnCalendar();
    await press(SWITCHER);
    await page.waitForSelector(".hq-list");
    expect((await look(".hq-list")).problems).toEqual([]);
  });
});

// Chrome keeps what the router noted about a page when the same address loads again, which the pretend browser can't show.
describe("Continue, after losing access", () => {
  /** Presses Continue on the first page, whose fresh load finds access lost again, and says how often a page loaded. */
  async function continueAndCount() {
    app.answerMe({ ...PERSON, hqs: [] });
    await open("/");
    await page.waitForSelector(".access-bar");
    let loads = 0;
    page.on("request", (request) => void (request.isNavigationRequest() && loads++));
    await press(button("Continue"));
    await page.waitForNavigation({ waitUntil: "load" }).catch(() => {});
    await new Promise((done) => setTimeout(done, 1000));
    return loads;
  }

  it("loads the page once, and a second loss there shows the bar again", async () => {
    expect(await continueAndCount()).toBe(1);
    expect(await page.$(".access-bar")).not.toBeNull();
  });

  it("does the same when this phone's storage refuses every write", async () => {
    await page.evaluateOnNewDocument(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    expect(await continueAndCount()).toBe(1);
    expect(await page.$(".access-bar")).not.toBeNull();
  });
});

describe("the calendar's list", () => {
  const scrolled = () => page.evaluate(() => Math.round(scrollY));
  const scrollBy = (y: number) => page.evaluate((y) => void window.scrollBy(0, y), y);
  const shownMonth = () => page.$eval(".cal-nav h2", (h) => h.textContent);

  beforeEach(async () => {
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await open("/calendar");
    await press(button("List"));
    await page.waitForSelector(".cal-list");
  });

  it("is where it was left after opening a gig and coming back", async () => {
    await press(button("Show past"));
    await scrollBy(120);
    await settled(page);
    const left = await scrolled();
    expect(left).toBeGreaterThan(0);
    // Not with a press by Puppeteer, which may scroll first.
    await page.$eval('a.cal-item[href^="/gigs/"]', (row) => (row as HTMLElement).click());
    await page.waitForFunction(() => location.pathname.startsWith("/gigs/"));
    await settled(page);
    await page.goBack();
    await page.waitForSelector(".cal-list");
    await settled(page);
    expect(await scrolled()).toBe(left);
  });

  it("keeps its bar in sight, and the month opens at the one the list was at", async () => {
    const months = await page.$$eval("[data-month] h2", (all) => all.map((h) => h.textContent));
    expect(months.length).toBeGreaterThan(2);
    await page.$$eval("[data-month]", (all) => window.scrollTo(0, all[1].getBoundingClientRect().top + scrollY - 60));
    await settled(page);
    expect(await page.$eval(".cal-tools", (bar) => bar.getBoundingClientRect().top)).toBe(await barStays());
    const month = await page.$$eval("[data-month] h2", (all) => all[1].getBoundingClientRect().top);
    expect(month).toBeGreaterThanOrEqual(await page.$eval(".cal-tools", (bar) => bar.getBoundingClientRect().bottom));
    await page.$$eval(".cal-switch button", (all) => (all[0] as HTMLElement).click());
    await page.waitForSelector(".cal-month");
    expect(await shownMonth()).toBe(months[1]);
    // The bar is where the finger was, with the page scrolled no further than that takes.
    const before = await page.$eval(".cal-tools", (bar) => bar.previousElementSibling!.getBoundingClientRect().top);
    expect(Math.abs(before - (await barStays()))).toBeLessThanOrEqual(1);
  });

  it.each([false, true])("opens at the month that was showing (access lost: %s)", async (lost) => {
    if (lost) {
      app.answerMe({ ...PERSON, hqs: [] });
      await open("/calendar");
      await page.waitForSelector(".access-bar");
    }
    await press(button("Month"));
    await press(button("Next month"));
    await press(button("Next month"));
    const month = await shownMonth();
    await press(button("List"));
    await page.waitForSelector(".cal-list");
    await settled(page);
    const top = await page.evaluate((month) => {
      const heading = [...document.querySelectorAll("[data-month] h2")].find((h) => h.textContent === month)!;
      const bars = [...document.querySelectorAll(".cal-tools, .access-bar")].map((bar) => bar.getBoundingClientRect().bottom);
      return heading.getBoundingClientRect().top - Math.max(...bars);
    }, month);
    expect(Math.abs(top)).toBeLessThan(12);
  });
});

// So the checks above can't pass just because something isn't noticed.
const LAYER = "position: absolute; inset: 0;";
it.each([
  { what: "an empty box that takes the taps", css: `.in-the-way { ${LAYER} }`, by: '<div class="in-the-way">' },
  { what: "a solid black box that lets taps through", css: `.in-the-way { ${LAYER} background: #000; pointer-events: none; }`, by: '<div class="in-the-way">' },
  { what: "words that let taps through", words: "In the way", css: `.in-the-way { ${LAYER} pointer-events: none; }`, by: "In the way" },
  { what: "an empty ::after that takes the taps", css: `.tool-row::after { content: ""; ${LAYER} }`, by: "Song tools (its ::before or ::after)" },
  { what: "a coloured ::before that lets taps through", css: `.tool-row::before { content: ""; ${LAYER} z-index: 1; background: red; pointer-events: none; }`, by: "Song tools (its ::before or ::after)" },
])("notices $what over a button", async ({ words = "", css, by }) => {
  await page.setViewport({ width: 375, height: 667 });
  await open(`/songs/${app.songIds[0]}`);
  await page.waitForSelector(".sheet-line");
  await page.addStyleTag({ content: `.tool-row { position: relative; } ${css}` });
  await page.evaluate((words) => {
    const box = document.createElement("div");
    box.className = "in-the-way";
    box.textContent = words;
    document.querySelector(".tool-row")!.append(box);
  }, words);
  expect((await look()).problems).toContain(`"Autoscroll" is covered by "${by}"`);
});
