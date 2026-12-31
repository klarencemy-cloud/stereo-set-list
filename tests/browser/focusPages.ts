import { expect, it } from "vitest";
import type { Me } from "../../src/shared/hq";
import { button, createHqWithoutItsPhoto, gone, holdAnswers, logIn, openStageTools, pickPhoto, pickRecording, row, settled, takeTime, typeNewGigPlaylist } from "./chrome";
import { app, open, openList, type Path, page, press } from "./coveredPhone";
import { buttonsIn, pressNth } from "./pressed";
import { deletedPerson, HQ_ID, INVITE_CODE, PERSON, personWithHq } from "./server";
import { LOADING_LINE } from "../shared/loadingLine";

export async function asOwner() {
  const me = personWithHq({ role: "owner", cover: "wide" });
  app.answerMe(me);
  await logIn(page, me);
}

export async function loggedOut() {
  app.answerMe(null);
  await page.evaluateOnNewDocument(() => localStorage.clear());
}

/** From now on, sending or asking for one of these addresses finds no signal. */
export const noSignalFor = (method: string, address: RegExp) =>
  page.evaluateOnNewDocument((method, address) => {
    const { fetch } = window;
    window.fetch = (what, how) =>
      (how?.method ?? "GET") === method && new RegExp(address).test(String(what)) ? Promise.reject(new TypeError("no signal")) : fetch(what, how);
  }, method, address.source);

export const song = () => `/songs/${app.songIds[0]}`;
export const gig = () => `/gigs/${app.gigId}`;

/** Every page opened from now on has Save for offline, which finds no room to save in. */
export const withOffline = () =>
  page.evaluateOnNewDocument(() => {
    const serviceWorker = { controller: {}, register: () => Promise.resolve() };
    Object.defineProperty(navigator, "serviceWorker", { value: serviceWorker });
  });

/** The band's songs and recordings, changed on their way to the page. */
export const changed = async (rewrite: (path: string, json: string) => string) => (await holdAnswers(page, { rewrite }))();

async function songHasRecording() {
  const [{ id }] = (await (await fetch(`${app.url}/api/hq/${HQ_ID}/tracks`)).json()) as { id: string }[];
  await changed((path, json) => (path.endsWith(song()) ? JSON.stringify({ ...(JSON.parse(json) as object), trackId: id }) : json));
}

/** One stands for all, and has no song page yet, so that its name is a button. */
const oneRecording = () =>
  changed((path, json) => (path.endsWith("/tracks") ? JSON.stringify([{ ...(JSON.parse(json) as object[])[0], title: "Made Up Recording", songId: undefined }]) : json));

/** The page stays when Open is pressed: this phone can't keep the choice of HQ from here on. */
async function readyWithoutPhoto() {
  await createHqWithoutItsPhoto(page);
  await page.evaluate(() => void (Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }));
}

export const fromMenu = (name: string) => press(button("More actions")).then(() => press(button(name)));

async function fillInGig() {
  await press(button("New gig"));
  await page.locator("main form .input").fill("Made Up Gig");
  // Day and month alike, whichever this Chrome has first.
  await page.type('main form [type="date"]', "01012099");
}

async function photoNotSaved() {
  await press(button("More actions"));
  await pickPhoto(page);
  await page.waitForSelector(`.gig-notes ${button("Try again")}`);
}

async function typePlaylist() {
  await fromMenu("Import Playlist");
  await page.locator(".playlist-panel .input").fill("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
}

export async function pasteSongs() {
  await fromMenu("Import Playlist");
  await press(button("Paste track list"));
  await page.locator(".playlist-panel textarea").fill("A Made Up Song - Nobody");
}

async function openRename() {
  await press("[aria-label^='More for']");
  await press(".track-more .choice");
  await page.locator(".action-sheet input").fill("Another Made Up Title");
}

const openMetronome = () => press(button("Metronome · 120")).then(() => press(button("Faster")));
export const openStage = () => press(button("Stage")).then(() => openStageTools(page));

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
interface PageCase {
  what: string;
  path: Path;
  instead?: string;
  before?: () => Promise<unknown>;
  opens?: () => Promise<unknown>;
  within?: string;
  off: string[];
  /** Those that aren't switched off but go, leaving their place to something that has to take the focus. */
  makesWay?: string[];
}

export const GIGS_AND_SONGS: PageCase[] = [
  { what: "Gigs", path: "/", off: [] },
  { what: "a new gig", path: "/", opens: fillInGig, within: FORM, off: ["Create gig"] },
  { what: "a new gig's playlist", path: "/", opens: () => typeNewGigPlaylist(page), within: ".playlist-import", off: ["Load"] },
  { what: "a gig", path: gig, before: withOffline, off: ["Save for offline"] },
  { what: "a gig's details", path: gig, opens: () => fromMenu("Edit details").then(() => fill(`${FORM} .input`, "Another Made Up Gig")), within: FORM, off: ["Save"] },
  { what: "a gig's photo that wasn't saved", path: gig, before: () => noSignalFor("POST", /\/covers$/), opens: photoNotSaved, within: ".gig-notes", off: [], makesWay: ["Try again"] },
  { what: "a gig's Stage PDF sheet", path: gig, before: withOffline, opens: () => fromMenu("Save stage PDF"), within: ".stage-pdf-sheet", off: ["Save for offline"], makesWay: ["Save stage PDF"] },
  { what: "a gig's playlist", path: gig, opens: typePlaylist, within: ".playlist-panel", off: ["Load"] },
  { what: "a gig's pasted songs", path: gig, opens: pasteSongs, within: ".playlist-panel", off: ["Add 1 song"] },
  { what: "a gig's setlist", path: gig, opens: () => press(button("Edit setlist")).then(() => press(".add-break")), off: ["Save setlist"] },
  { what: "a gig's Add songs sheet", path: gig, opens: () => press(button("Edit setlist")).then(() => press(button("Add songs"))).then(() => press(".add-sheet .tick-row")), within: ".add-sheet", off: [] },
  { what: "a gig's lyrics to print", path: gig, before: () => noSignalFor("GET", /\/songs\/./), opens: () => fromMenu("Print lyrics"), within: ".print-lyrics-sheet", off: ["Lyrics + chords", "Lyrics only"] },
  { what: "a song", path: song, before: songHasRecording, off: ["Transpose down", "Transpose up", "Download"] },
  // Save as song tempo goes away at once: the new tempo is shown before it is saved.
  { what: "a song's metronome", path: song, opens: openMetronome, within: ".song-metronome", off: [] },
  { what: "a song on stage", path: song, opens: openStage, off: [] },
  { what: "stage's Save panel", path: () => `${song()}?gig=${app.gigId}`, before: withOffline, opens: () => openStage().then(() => press(button("Save"))), within: ".stage-panel", off: ["Save for offline"] },
  { what: "Songs", path: "/songs", off: [] },
  { what: "a song's chords in the form", path: () => `${song()}/edit`, opens: () => press(button("Chords", "tab")), within: "#song-panel-chords", off: [] },
  { what: "a song's videos in the form", path: () => `/songs/${app.songIds[1]}/edit`, opens: () => press(button("Links", "tab")), within: "#song-panel-links", off: [] },
  { what: "a song's details", path: () => `${song()}/edit`, opens: changeSong, off: ["Save", "Import"] },
];

export const OTHER_PAGES: PageCase[] = [
  { what: "Original Songs", path: "/tracks", before: oneRecording, off: ["Open Made Up Recording", "Download Made Up Recording"] },
  { what: "a recording to upload", path: "/tracks", opens: () => pickRecording(page), within: ".upload-form", off: [], makesWay: ["Upload"] },
  { what: "a recording to rename", path: "/tracks", opens: openRename, within: ".action-sheet", off: ["Save"] },
  { what: "the calendar", path: "/calendar", opens: openList, off: [] },
  { what: "an event", path: () => `/calendar/events/${app.eventId}`, off: ["Save event"] },
  // Its sheets send for it: focus.test.ts has one.
  { what: "Categories", path: "/calendar/categories", off: [] },
  { what: "Tools", path: "/tools", off: ["Start tuner"] },
  { what: "Tools' metronome", path: "/tools", opens: () => press(button("Metronome", "tab")), off: [] },
  { what: "the HQ page", path: "/hq", before: () => asOwner().then(() => noSignalFor("PUT", /./)), off: ["Remove photo", "Copy link", "Copy code", "Cancel invite"] },
  { what: "Create an HQ", path: "/hq/new", before: () => noSignalFor("POST", /./), opens: () => fill(`${FORM} .input`, "Made Up HQ"), within: FORM, off: ["Create HQ"] },
  { what: "Create an HQ, once it is ready without its photo", path: "/hq/new", opens: readyWithoutPhoto, within: ".actions", off: ["Try the photo again", "Open Made Up New HQ"] },
  { what: "Account", path: "/account", opens: () => fill(`${FORM} .input`, "Another Name"), off: ["Save", "Change password We email you a link to choose a new one"] },
  { what: "logging out", path: "/account", before: () => noSignalFor("POST", /./), opens: () => press(row("Log out")), within: ".action-sheet", off: ["Log out"] },
  { what: "deleting an account", path: "/account", before: () => noSignalFor("DELETE", /./), opens: () => press(button("Delete account")), within: ".action-sheet", off: ["Delete account"] },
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

/** Each file that calls this runs at the same time as the others, on a phone of its own. */
export const noButtonLosesTheFocus = (pages: PageCase[]) => it.each(pages)("no button that is off while it is busy loses the focus: $what", async ({ path, before, opens, within = "body", off, makesWay = [] }) => {
  // The page asks before it is left with something typed.
  page.on("dialog", (dialog) => void dialog.accept());
  await before?.();
  await takeTime(page);
  const show = async (saved?: Record<string, string>) => {
    // As it was the first time, whatever the button pressed before saved on this phone.
    if (saved) await page.evaluate((saved) => (localStorage.clear(), void Object.assign(localStorage, saved)), saved);
    await open(path);
    await page.waitForSelector("main button:not(.skeleton *), .stage-bar button");
    // The line that will say "Loading..." is there from the start of loading; its words and the shapes come only after a moment.
    await gone(page, LOADING_LINE);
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
    const { off: wasOff, after } = await pressNth(page, within, nth, makesWay.includes(name));
    const atALimit = after === "still off" && AT_A_LIMIT.test(name);
    if (wasOff && !atALimit) wentOff.push(name);
    if ((after === "lost" || after === "still off") && !atALimit) lost.push(`${name}: ${after}`);
  }
  expect(lost).toEqual([]);
  expect(wentOff).toEqual(off);
  for (const name of makesWay) expect(names).toContain(name);
});
