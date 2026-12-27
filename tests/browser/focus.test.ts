import { expect, it } from "vitest";
import { button, holdAnswers, logIn, openStageTools, settled, takeTime } from "./chrome";
import { app, hasFocus, open, openList, type Path, page, PHOTO_BUTTON, press, usePhone } from "./coveredPhone";
import { pagesLeftOut } from "./pagesWith";
import { buttonsIn, pressNth } from "./pressed";
import { HQ_ID, INVITE_CODE, personWithHq } from "./server";

// Chrome takes the focus from a button that is switched off, as most are while something is sent. A person who
// uses the keyboard or a screen reader then loses their place.

usePhone();

const SEND = 'main form [type="submit"]';
const SAYS_WHY = '[role="alert"]';

const pickPhoto = async () => {
  const input = (await page.waitForSelector(PHOTO_BUTTON))!;
  await input.focus();
  await input.uploadFile("public/logo-192.png");
};

async function asOwner() {
  const me = personWithHq({ role: "owner", cover: "wide" });
  app.answerMe(me);
  await logIn(page, me);
}

async function loggedOut() {
  app.answerMe(null);
  await page.evaluateOnNewDocument(() => localStorage.clear());
}

/** From now on, sending or asking for one of these addresses finds no signal. */
const noSignalFor = (method: string, address: RegExp) =>
  page.evaluateOnNewDocument((method, address) => {
    const { fetch } = window;
    window.fetch = (what, how) =>
      (how?.method ?? "GET") === method && new RegExp(address).test(String(what)) ? Promise.reject(new TypeError("no signal")) : fetch(what, how);
  }, method, address.source);

it.each<{ what: string; path: Path; before?: () => Promise<void>; sends: () => Promise<void>; focus: string }>([
  {
    what: "a form",
    path: "/",
    before: loggedOut,
    sends: async () => {
      await page.locator('input[type="email"]').fill("somebody@example.com");
      await page.locator('input[type="password"]').fill("made up password");
      await press(SEND);
    },
    focus: SEND,
  },
  {
    what: "a sheet, which stays open",
    path: "/calendar/categories",
    sends: async () => {
      await press(button("Add a category"));
      await page.locator(".action-sheet input").fill("Made Up Category");
      await press(button("Add category"));
    },
    focus: button("Add category"),
  },
  { what: "the HQ's photo", path: "/hq", before: asOwner, sends: pickPhoto, focus: PHOTO_BUTTON },
  {
    what: "removing the HQ's photo",
    path: "/hq",
    before: async () => {
      await asOwner();
      await noSignalFor("PUT", /./);
    },
    sends: () => press(button("Remove photo")),
    focus: button("Remove photo"),
  },
  { what: "a gig's photo", path: () => `/gigs/${app.gigId}`, sends: pickPhoto, focus: PHOTO_BUTTON },
])("once $what couldn't be sent, the focus is back on what sent it", async ({ path, before, sends, focus }) => {
  await before?.();
  await takeTime(page);
  // Wide enough for a gig's photo buttons to stand on the page.
  await page.setViewport({ width: 1280, height: 800 });
  await open(path);
  await sends();
  await page.waitForSelector(SAYS_WHY);
  await page.waitForFunction(() => !document.querySelector(".file-btn.disabled"));
  expect(await hasFocus(focus)).toBe(true);
});

it.each<{ what: string; path: string; opens?: () => Promise<void> }>([
  { what: "Create an HQ", path: "/hq/new" },
  { what: "a new gig", path: "/", opens: () => press(button("New gig")) },
])("in $what, the focus stays with the photo's buttons while one is picked and removed", async ({ path, opens }) => {
  await takeTime(page);
  await open(path);
  await opens?.();
  await pickPhoto();
  await page.waitForSelector(button("Remove photo"));
  expect(await hasFocus(PHOTO_BUTTON), "after picking").toBe(true);
  await press(button("Remove photo"));
  await page.waitForSelector(button("Remove photo"), { hidden: true });
  expect(await hasFocus(PHOTO_BUTTON), "after removing").toBe(true);
});

const song = () => `/songs/${app.songIds[0]}`;
const gig = () => `/gigs/${app.gigId}`;

/** Every page opened from now on has Save for offline, which finds no room to save in. */
const withOffline = () =>
  page.evaluateOnNewDocument(() => {
    const serviceWorker = { controller: {}, register: () => Promise.resolve() };
    Object.defineProperty(navigator, "serviceWorker", { value: serviceWorker });
  });

/** The band's songs and recordings, changed on their way to the page. */
const changed = async (rewrite: (path: string, json: string) => string) => (await holdAnswers(page, { rewrite }))();

async function songHasRecording() {
  const [{ id }] = (await (await fetch(`${app.url}/api/hq/${HQ_ID}/tracks`)).json()) as { id: string }[];
  await changed((path, json) => (path.endsWith(song()) ? JSON.stringify({ ...(JSON.parse(json) as object), trackId: id }) : json));
}

/** One stands for all, and has no song page yet, so that its name is a button. */
const oneRecording = () =>
  changed((path, json) => (path.endsWith("/tracks") ? JSON.stringify([{ ...(JSON.parse(json) as object[])[0], title: "Made Up Recording", songId: undefined }]) : json));

const fromMenu = (name: string) => press(button("More actions")).then(() => press(button(name)));

async function fillInGig() {
  await press(button("New gig"));
  await page.locator("main form .input").fill("Made Up Gig");
  // Day and month alike, whichever this Chrome has first.
  await page.type('main form [type="date"]', "01012099");
}

async function typePlaylist() {
  await fromMenu("Import Playlist");
  await page.locator(".playlist-panel .input").fill("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
}

async function pasteSongs() {
  await fromMenu("Import Playlist");
  await press(button("Paste track list"));
  await page.locator(".playlist-panel textarea").fill("A Made Up Song - Nobody");
}

async function pickRecording() {
  await press(button("Upload recording"));
  await page.waitForSelector('.upload-card [type="file"]');
  await page.$eval('.upload-card [type="file"]', (input) => {
    const picked = new DataTransfer();
    picked.items.add(new File(["made up"], "Made Up Recording.mp3"));
    (input as HTMLInputElement).files = picked.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForSelector('.upload-card [type="submit"]:enabled');
}

const openMetronome = () => press(button("Metronome · 120")).then(() => press(button("Faster")));
const openStage = () => press(button("Stage")).then(() => openStageTools(page));

const FORM = "main form";

/**
 * `within`: the part of the page this is about, when another of these goes over the rest. `off`: buttons that have to be
 * off for a while here, or this would check nothing.
 */
const PAGES: { what: string; path: Path; before?: () => Promise<unknown>; opens?: () => Promise<unknown>; within?: string; off?: string[] }[] = [
  { what: "Gigs", path: "/" },
  { what: "a new gig", path: "/", opens: fillInGig, within: FORM, off: ["Create gig"] },
  { what: "a gig", path: gig, before: withOffline, off: ["Save for offline"] },
  { what: "a gig's details", path: gig, opens: () => fromMenu("Edit details"), within: FORM, off: ["Save"] },
  { what: "a gig's playlist", path: gig, opens: typePlaylist, within: ".playlist-panel", off: ["Load"] },
  { what: "a gig's pasted songs", path: gig, opens: pasteSongs, within: ".playlist-panel", off: ["Add 1 song"] },
  { what: "a gig's setlist", path: gig, opens: () => press(button("Edit setlist")).then(() => press(".add-break")), off: ["Save setlist"] },
  { what: "a gig's lyrics to print", path: gig, before: () => noSignalFor("GET", /\/songs\/./), opens: () => fromMenu("Print lyrics"), within: ".print-choice", off: ["Lyrics + chords", "Lyrics only"] },
  { what: "a song", path: song, before: songHasRecording, off: ["Transpose down", "Transpose up", "Download"] },
  { what: "a song's metronome", path: song, opens: openMetronome, within: ".song-metronome" },
  { what: "a song on stage", path: song, opens: openStage },
  { what: "stage's Save panel", path: () => `${song()}?gig=${app.gigId}`, before: withOffline, opens: () => openStage().then(() => press(button("Save"))), within: ".stage-panel", off: ["Save for offline"] },
  { what: "Songs", path: "/songs" },
  { what: "a song's details", path: () => `${song()}/edit` },
  { what: "Original Songs", path: "/tracks", before: oneRecording, off: ["Open Made Up Recording", "Download Made Up Recording"] },
  { what: "a recording to upload", path: "/tracks", opens: pickRecording, within: ".upload-card", off: ["Upload"] },
  { what: "the calendar", path: "/calendar", opens: openList },
  { what: "an event", path: () => `/calendar/events/${app.eventId}`, off: ["Save event"] },
  { what: "Categories", path: "/calendar/categories" },
  { what: "Tools", path: "/tools", off: ["Start tuner"] },
  { what: "the HQ page", path: "/hq", before: () => asOwner().then(() => noSignalFor("PUT", /./)), off: ["Remove photo", "Copy link"] },
  { what: "Create an HQ", path: "/hq/new" },
  { what: "Account", path: "/account" },
  { what: "an invite", path: () => `/join/${INVITE_CODE}`, before: () => noSignalFor("POST", /./) },
  { what: "Log in", path: "/forgot", before: loggedOut },
  { what: "an email link", path: "/confirm?token_hash=x", before: loggedOut },
  { what: "Can't reach the site", path: "/", before: () => loggedOut().then(() => noSignalFor("GET", /\/api\/me$/)), off: ["Try again"] },
];

/** At its smallest or biggest it stays off, until the other one is pressed. */
const AT_A_LIMIT = /^(Smaller|Bigger) text$/;

it.each(PAGES)("no button that is off while it is busy loses the focus: $what", async ({ path, before, opens, within = "body", off = [] }) => {
  // The page asks before it is left with something typed.
  page.on("dialog", (dialog) => void dialog.accept());
  await before?.();
  await takeTime(page);
  const show = async (saved?: Record<string, string>) => {
    // As it was the first time, whatever the button pressed before saved on this phone.
    if (saved) await page.evaluate((saved) => (localStorage.clear(), void Object.assign(localStorage, saved)), saved);
    await open(path);
    await page.waitForSelector("main button:not(.skeleton *), .stage-bar button");
    await page.waitForSelector(".skeleton", { hidden: true });
    await opens?.();
  };
  await show();
  await settled(page);
  const saved = await page.evaluate(() => ({ ...localStorage }) as Record<string, string>);
  const names = await buttonsIn(page, within);
  expect(names).not.toEqual([]);
  const lost: string[] = [];
  const wentOff: string[] = [];
  for (const [nth, name] of names.entries()) {
    if (nth) {
      await show(saved);
      await expect.poll(() => buttonsIn(page, within), { timeout: 5_000 }).toEqual(names);
    }
    const { off: wasOff, after } = await pressNth(page, within, nth);
    if (wasOff) wentOff.push(name);
    if (after === "lost" || (after === "still off" && !AT_A_LIMIT.test(name))) lost.push(`${name}: ${after}`);
  }
  expect(wentOff).toEqual(expect.arrayContaining(off));
  expect(lost).toEqual([]);
});

it("every page with buttons that can be off is among these", () => {
  expect(pagesLeftOut(/<button|<\w+Button/, PAGES)).toEqual([]);
});
