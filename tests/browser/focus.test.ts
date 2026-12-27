import type { HTTPRequest } from "puppeteer-core";
import { expect, it } from "vitest";
import type { Me } from "../../src/shared/hq";
import { button, holdAnswers, logIn, openStageTools, settled, takeTime } from "./chrome";
import { app, hasFocus, open, openList, type Path, page, PHOTO_BUTTON, press, usePhone } from "./coveredPhone";
import { insteadLeftOut, pagesLeftOut } from "./pagesWith";
import { buttonsIn, pressNth } from "./pressed";
import { deletedPerson, HQ_ID, INVITE_CODE, PERSON, personWithHq } from "./server";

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

const fill = (box: string, words: string) => page.locator(box).fill(words);

async function changeSong() {
  await fill("#song-panel-details input", "Another Made Up Title");
  await press(button("Chords", "tab"));
  await fill('#song-panel-chords [type="url"]', "https://tabs.ultimate-guitar.com/tab/made-up");
}

async function typeLogin() {
  await fill('input[type="email"]', "somebody@example.com");
  await fill('input[type="password"]', "made up password");
}

/** Logs in as `me`. What they send doesn't arrive. */
const as = (me: Me) => async () => {
  app.answerMe(me);
  await logIn(page, me);
  await noSignalFor("POST", /./);
};
const OTHER_HQ = { ...PERSON.hqs[0], id: "h2", name: "Another Made Up HQ" };

/**
 * `instead`: the page App.tsx shows there, when that address has none of its own. `within`: the part of the page this is
 * about, when another of these goes over the rest. `off`: the buttons that are off for a while once pressed, all of them.
 * Empty means that none is, so a page where one should be can't be left unchecked by accident.
 */
const PAGES: { what: string; path: Path; instead?: string; before?: () => Promise<unknown>; opens?: () => Promise<unknown>; within?: string; off: string[] }[] = [
  { what: "Gigs", path: "/", off: [] },
  { what: "a new gig", path: "/", opens: fillInGig, within: FORM, off: ["Create gig"] },
  { what: "a gig", path: gig, before: withOffline, off: ["Save for offline"] },
  { what: "a gig's details", path: gig, opens: () => fromMenu("Edit details"), within: FORM, off: ["Save"] },
  { what: "a gig's playlist", path: gig, opens: typePlaylist, within: ".playlist-panel", off: ["Load"] },
  { what: "a gig's pasted songs", path: gig, opens: pasteSongs, within: ".playlist-panel", off: ["Add 1 song"] },
  { what: "a gig's setlist", path: gig, opens: () => press(button("Edit setlist")).then(() => press(".add-break")), off: ["Save setlist"] },
  { what: "a gig's lyrics to print", path: gig, before: () => noSignalFor("GET", /\/songs\/./), opens: () => fromMenu("Print lyrics"), within: ".print-choice", off: ["Lyrics + chords", "Lyrics only"] },
  { what: "a song", path: song, before: songHasRecording, off: ["Transpose down", "Transpose up", "Download"] },
  // Save as song tempo goes away at once: the new tempo is shown before it is saved.
  { what: "a song's metronome", path: song, opens: openMetronome, within: ".song-metronome", off: [] },
  { what: "a song on stage", path: song, opens: openStage, off: [] },
  { what: "stage's Save panel", path: () => `${song()}?gig=${app.gigId}`, before: withOffline, opens: () => openStage().then(() => press(button("Save"))), within: ".stage-panel", off: ["Save for offline"] },
  { what: "Songs", path: "/songs", off: [] },
  { what: "a song's details", path: () => `${song()}/edit`, opens: changeSong, off: ["Save", "Import"] },
  { what: "Original Songs", path: "/tracks", before: oneRecording, off: ["Open Made Up Recording", "Download Made Up Recording"] },
  { what: "a recording to upload", path: "/tracks", opens: pickRecording, within: ".upload-card", off: ["Upload"] },
  { what: "the calendar", path: "/calendar", opens: openList, off: [] },
  { what: "an event", path: () => `/calendar/events/${app.eventId}`, off: ["Save event"] },
  // Its sheets send for it: the first check here has one.
  { what: "Categories", path: "/calendar/categories", off: [] },
  { what: "Tools", path: "/tools", off: ["Start tuner"] },
  { what: "the HQ page", path: "/hq", before: () => asOwner().then(() => noSignalFor("PUT", /./)), off: ["Remove photo", "Copy link", "Copy code", "Cancel invite"] },
  { what: "Create an HQ", path: "/hq/new", before: () => noSignalFor("POST", /./), opens: () => fill(`${FORM} .input`, "Made Up HQ"), within: FORM, off: ["Create HQ"] },
  { what: "Account", path: "/account", opens: () => fill(`${FORM} .input`, "Another Name"), off: ["Save", "Change password We email you a link to choose a new one"] },
  { what: "an invite", path: () => `/join/${INVITE_CODE}`, before: () => noSignalFor("POST", /./), off: ["Join Another Made Up Band With A Very Long Name HQ"] },
  { what: "Log in", path: "/", instead: "WelcomePage", before: loggedOut, opens: typeLogin, off: ["Log in"] },
  { what: "a forgotten password", path: "/forgot", before: loggedOut, opens: () => fill('input[type="email"]', "somebody@example.com"), off: ["Send the link"] },
  { what: "an email link", path: "/confirm?token_hash=x", before: () => loggedOut().then(() => noSignalFor("POST", /./)), opens: () => fill('input[type="password"]', "made up password"), off: ["Finish signing up"] },
  { what: "a name to choose", path: "/", instead: "NamePage", before: as({ ...PERSON, displayName: "", suggestedName: "Nobody" }), off: ["Continue", "Log out"] },
  // It has nothing to send: its button opens another HQ.
  { what: "an HQ they are no longer in", path: "/", instead: "LostHqPage", before: as({ ...PERSON, hqs: [OTHER_HQ] }), off: [] },
  { what: "a deleted HQ", path: "/", instead: "DeletedHqPage", before: as({ ...PERSON, hqs: [...deletedPerson(true).hqs, OTHER_HQ] }), off: ["Bring it back"] },
  { what: "Can't reach the site", path: "/", before: () => loggedOut().then(() => noSignalFor("GET", /\/api\/me$/)), off: ["Try again"] },
];

/** At its smallest or biggest it stays off, until the other one is pressed. */
const AT_A_LIMIT = /^(Smaller|Bigger) text$/;

it.each(PAGES)("no button that is off while it is busy loses the focus: $what", async ({ path, before, opens, within = "body", off }) => {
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
    const atALimit = after === "still off" && AT_A_LIMIT.test(name);
    if (wasOff && !atALimit) wentOff.push(name);
    if ((after === "lost" || after === "still off") && !atALimit) lost.push(`${name}: ${after}`);
  }
  expect(lost).toEqual([]);
  expect(wentOff).toEqual(off);
});

/** Where nothing has it, after a last change of the page has been drawn. */
const focusIsNowhere = () =>
  page.evaluate(async () => {
    for (let frames = 0; frames < 5; frames++) await new Promise(requestAnimationFrame);
    return document.activeElement === document.body;
  });

it("a button doesn't have the focus back once an empty place on the page was clicked", async () => {
  const sent: HTTPRequest[] = [];
  await page.setRequestInterception(true);
  page.on("request", (request) => void (request.method() === "GET" ? request.continue() : sent.push(request)));
  await open(song);
  await press(button("Transpose up"));
  await page.waitForSelector('[aria-label="Transpose up"]:disabled');
  await expect.poll(focusIsNowhere).toBe(true);
  await page.mouse.click(5, 500);
  await sent[0].respond({ status: 500 });
  await page.waitForSelector('[aria-label="Transpose up"]:enabled');
  expect(await focusIsNowhere()).toBe(true);
  // So Space moves the page, and doesn't press the button again.
  await page.keyboard.press("Space");
  await page.waitForFunction(() => scrollY > 0);
  expect(sent).toHaveLength(1);
});

it("stage's controls stay hidden after a break, where the columns pressed before are off", async () => {
  await changed((path, json) => {
    if (!path.endsWith(gig())) return json;
    const { setlist, ...rest } = JSON.parse(json) as { setlist: object[] };
    return JSON.stringify({ ...rest, setlist: [setlist[0], { type: "break", id: "b1", label: "Made Up Break" }, ...setlist.slice(1)] });
  });
  await page.setViewport({ width: 1280, height: 800 });
  await open(() => `${song()}?gig=${app.gigId}`);
  await openStage();
  await press(button("2 columns"));
  await page.mouse.move(600, 300);
  await page.waitForSelector(".stage-idle");
  const columnsAreOff = () => page.$eval('[aria-label="2 columns"]', (columns) => (columns as HTMLButtonElement).disabled);
  for (let slides = 0; slides < 10 && !(await columnsAreOff()); slides++) {
    await page.keyboard.press("PageDown");
    await focusIsNowhere();
  }
  expect(await columnsAreOff(), "on the break").toBe(true);
  await page.keyboard.press("PageUp");
  await page.waitForSelector('[aria-label="2 columns"]:enabled');
  expect(await focusIsNowhere()).toBe(true);
  expect(await page.$(".stage-idle")).not.toBeNull();
});

it.each<{ what: string; path: Path; opens: () => Promise<unknown>; focus: string }>([
  { what: "a song", path: song, opens: () => press(button("Print lyrics")), focus: button("Print lyrics") },
  { what: "a gig", path: gig, opens: () => fromMenu("Print lyrics"), focus: "::-p-xpath(//h2[starts-with(., 'Setlist')])" },
])("once the lyrics of $what to print are closed, the focus is back on the page", async ({ path, opens, focus }) => {
  await takeTime(page);
  await open(path);
  await opens();
  await (await page.waitForSelector(button("Lyrics only")))!.focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector(".print-editor");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".print-editor", { hidden: true });
  await expect.poll(() => hasFocus(focus)).toBe(true);
});

it("every page with buttons that can be off is among these", () => {
  const part = /<button|<\w+Button/;
  expect([...pagesLeftOut(part, PAGES), ...insteadLeftOut(part, PAGES)]).toEqual([]);
});
