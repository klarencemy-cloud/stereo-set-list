import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { findBadButtons, findSmall, findSecondYellow, findSameWhenOff } from "./buttons";
import { answerPlaylist, answers, blockCopying, button, pressSongTool, createHqWithoutItsPhoto, failToStartTuner, hearTone, holdAnswers, logIn, loseSignal, neverSends, newPhone, openChrome, openRehearsal, openStageTools, openToday, pickPhoto, pickRecording, refuseMicrophone, row, settled, startTuner, typeNewGigPlaylist, typePlaylist } from "./chrome";
import type { HqDetails, HqSummary, Me } from "../../src/shared/hq";
import { HQ_ID, INVITE_CODE, PERSON, deletedPerson, personWithHq, startApp } from "./server";

// A button's words can't wrap, so where there is no room for them its icon was squashed, or they ran past its edge. The
// service worker stays on here, unlike in nothingCovered: without one the gig page has no Save for offline.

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
  await setWidth(360);
});
afterEach(() => context.close());

const setWidth = (width: number) => page.setViewport({ width, height: 667, isMobile: true, hasTouch: true });
const press = (name: string) => page.locator(button(name)).click();
const pressTab = (name: string) => page.locator(`::-p-aria([name="${name}"][role="tab"])`).click();
const pressTool = (name: string) => pressSongTool(page, name);
const openStageWithTools = () => pressTool("Stage").then(() => openStageTools(page));

/** Phones and computers differ in how wide the site's font is. Space between the letters stands in for a wide one. */
const FONTS = { "this computer's font": "normal", "a wide font": "0.15em" };

async function sendRecording(shows: string) {
  await pickRecording(page);
  await press("Upload");
  await page.waitForSelector(shows);
}

async function loadPlaylist(shows: string, type = typeNewGigPlaylist) {
  await type(page);
  await press("Load");
  await page.waitForSelector(`main ${shows}`);
}

async function newCategory() {
  await page.locator(".event-category").click();
  await page.locator(".event-menu .choice-list + .choice-list button").click();
}

async function badButtons(widths = [360, 375]) {
  const bad: string[] = [];
  for (const width of widths) {
    await setWidth(width);
    for (const [font, spacing] of Object.entries(FONTS)) {
      await page.evaluate((spacing) => document.body.style.setProperty("--test-spacing", spacing), spacing);
      await settled(page);
      bad.push(...(await page.evaluate(findBadButtons)).map((line) => `${line} (${width} px, ${font})`));
    }
  }
  return bad;
}

async function open(path: string) {
  await page.goto(app.url + path);
  await page.addStyleTag({ content: "button, .btn, .bottom-nav a { letter-spacing: var(--test-spacing); }" });
}

async function editSetlistWhilePlaying() {
  await press("Play Made Up Recording 1");
  await page.locator('.bottom-nav a[href="/"]').click();
  await page.locator(`.next-gig-actions a[href="${gig()}"]`).click();
  await press("Edit setlist");
  await page.waitForSelector(".now-playing.one-line");
}

async function joinWithoutConnection() {
  await page.waitForSelector(".invited-by b");
  await loseSignal(page);
  await page.locator('.scene-form [type="submit"]').click();
  await page.waitForSelector('.scene-form [role="alert"]');
}

async function saveNameWithoutSignal() {
  await loseSignal(page);
  await page.locator(".account-name .input").fill("Another Name");
  await press("Save");
  await page.waitForSelector('.account-name [role="alert"]');
}

async function searchForNothing() {
  await page.locator(".search-box input").fill("zzz");
  await page.waitForSelector(".songs-page .empty");
}

async function askForPasswordLink() {
  await pressRow("Change password");
  await page.waitForSelector('[role="status"] .note');
}

/** Signs up on the page that is open, up to where it says an email was sent. */
async function signUp() {
  await page.locator('input[autocomplete="nickname"]').fill("Somebody");
  await page.locator('input[type="email"]').fill("somebody@example.com");
  await page.locator('input[type="password"]').fill("made up password");
  await page.locator('button[type="submit"]').click();
}

const song = () => `/songs/${app.songIds[0]}`;
const gig = () => `/gigs/${app.gigId}`;
const importPage = () => `${gig()}/import`;

/** An HQ that isn't the made-up one this phone has open, so whoever has only it finds theirs gone. */
const OTHER_HQ = { ...PERSON.hqs[0], id: "h2", name: "Another Made Up Band With A Very Long Name HQ" };
const TAKEN_OUT = { ...PERSON, hqs: [OTHER_HQ] };
const DELETED = { ...PERSON, hqs: [...deletedPerson(true).hqs, OTHER_HQ] };

/** Logged in on this phone with this about their HQ. */
const inHqAs = (hq: Partial<HqSummary>) => {
  const me = personWithHq(hq);
  return { path: () => "/hq", me, before: () => logIn(page, me) };
};
const OWNER = inHqAs({ role: "owner" });
const ADMIN = inHqAs({ role: "admin", cover: "wide" });

/** The tuner is at its lowest reference, and hears a note. */
async function lowReference() {
  await page.evaluateOnNewDocument(() => localStorage.setItem("stereo-set:tuner-a4", "415"));
  await hearTone(page, 175);
}

const pressRow = (title: string) => page.locator(row(title)).click();

async function copyBlocked() {
  await press("Copy code");
  await page.waitForSelector(".invite .note.bad");
}

async function failToBringBack() {
  await press("Bring it back");
  await page.waitForSelector('.scene-form [role="alert"]');
}

// `shows`: a button (or a link, by `role`) that is there once the page is, so nothing passes on a page that is still
// empty. `me`: who is logged in, null for nobody. `before`: what is set up before the page is opened, on the phone or
// in how its requests are answered. `hq`: what the HQ page shows of the HQ instead.
it.each<{ what: string; path: () => string; before?: () => Promise<unknown>; opens?: () => Promise<void>; me?: Me | null; hq?: Partial<HqDetails>; shows: string; role?: "link" }>([
  { what: "Gigs", path: () => "/", shows: "Show past gigs" },
  { what: "Gigs, with none yet", path: () => "/", before: () => answers(page, "/gigs", "[]"), opens: async () => void (await page.waitForSelector(".gigs-page .empty")), shows: "New gig" },
  { what: "Gigs, without signal", path: () => "/", before: () => answers(page, "/gigs"), opens: async () => void (await page.waitForSelector('.gigs-page [role="alert"]')), shows: "New gig" },
  { what: "the first gig", path: () => "/", before: () => answers(page, "/gigs", "[]"), opens: () => page.waitForSelector(".gigs-page .empty").then(() => press("New gig")), shows: "Create gig" },
  { what: "a new gig", path: () => "/", opens: () => press("New gig"), shows: "Create gig" },
  { what: "a gig", path: gig, shows: "Save for offline" },
  { what: "a gig's menu", path: gig, opens: () => press("More actions"), shows: "Delete gig" },
  { what: "a gig's details being edited", path: gig, opens: () => press("More actions").then(() => press("Edit details")), shows: "Save" },
  { what: "Import Playlist", path: importPage, shows: "Paste track list" },
  { what: "Import Playlist, with its songs", path: importPage, before: () => answerPlaylist(page, 3), opens: () => loadPlaylist(".playlist-row input", typePlaylist), shows: "Add 3 songs" },
  { what: "a new gig with songs from a playlist", path: () => "/", before: () => answerPlaylist(page, 3, { cover: `/api/hq/${HQ_ID}/covers/wide` }), opens: () => loadPlaylist(".playlist-row input"), shows: "Paste track list" },
  { what: "a new gig with a playlist that couldn't load", path: () => "/", before: () => answers(page, "/playlist"), opens: () => loadPlaylist("textarea"), shows: "Load" },
  { what: "a gig's setlist being edited", path: gig, opens: () => press("Edit setlist"), shows: "Save setlist" },
  { what: "both of a gig's edits", path: gig, opens: () => press("Edit setlist").then(() => press("More actions")).then(() => press("Edit details")), shows: "Save setlist" },
  { what: "a gig's Stage PDF sheet", path: gig, opens: () => press("More actions").then(() => press("Save stage PDF")), shows: "Close" },
  { what: "a gig's lyrics to print", path: gig, opens: () => press("More actions").then(() => press("Print lyrics")), shows: "Lyrics only" },
  { what: "the calendar's month", path: () => "/calendar", shows: "Next month" },
  { what: "the calendar's list", path: () => "/calendar", opens: () => press("List"), shows: "Show past" },
  { what: "a day's sheet", path: () => "/calendar", opens: () => openToday(page), shows: "Close" },
  { what: "an event's sheet", path: () => "/calendar", opens: () => openRehearsal(page), shows: "Delete" },
  { what: "a new event", path: () => "/calendar/new", shows: "Save event" },
  { what: "a new event's new category", path: () => "/calendar/new", opens: newCategory, shows: "Add category" },
  { what: "an event being edited", path: () => `/calendar/events/${app.eventId}`, shows: "Save event" },
  { what: "Categories", path: () => "/calendar/categories", shows: "Add a category" },
  { what: "Songs", path: () => "/songs", shows: "No chords" },
  { what: "Songs, with none yet", path: () => "/songs", before: () => answers(page, "/songs", "[]"), opens: async () => void (await page.waitForSelector(".songs-page .empty")), shows: "Add song", role: "link" },
  { what: "Songs, where the search finds nothing", path: () => "/songs", opens: searchForNothing, shows: "No chords" },
  { what: "Songs, without signal", path: () => "/songs", before: () => answers(page, "/songs"), opens: async () => void (await page.waitForSelector('.songs-page [role="alert"]')), shows: "Add song", role: "link" },
  { what: "a new song's details", path: () => "/songs/new", shows: "Save" },
  { what: "a song's details", path: () => `${song()}/edit`, shows: "Delete song" },
  { what: "a song's chords in the form", path: () => `${song()}/edit`, opens: () => pressTab("Chords"), shows: "Import" },
  { what: "a song's chords in the form, as they will look", path: () => `${song()}/edit`, opens: () => pressTab("Chords").then(() => press("Preview")), shows: "Import" },
  { what: "a new song's chords in the form", path: () => "/songs/new", opens: () => pressTab("Chords"), shows: "Import from link" },
  { what: "a song's videos in the form", path: () => `/songs/${app.songIds[1]}/edit`, opens: () => pressTab("Links"), shows: "Remove video 1" },
  { what: "a song's links in the form", path: () => `${song()}/edit`, opens: () => pressTab("Links"), shows: "Save" },
  { what: "a song", path: song, shows: "Autoscroll" },
  { what: "a song with its tools open", path: () => `/songs/${app.songIds[1]}`, opens: () => press("Song tools"), shows: "Print lyrics" },
  { what: "a song's lyrics to print", path: song, opens: () => pressTool("Print lyrics"), shows: "Lyrics only" },
  { what: "a song's Listen sheet", path: () => `/songs/${app.songIds[1]}`, opens: () => pressTool("Listen"), shows: "Close" },
  { what: "a song's metronome", path: song, opens: () => pressTool("Metronome, 120 BPM"), shows: "Tap tempo" },
  { what: "a gig's song", path: () => `${song()}?gig=${app.gigId}`, shows: "Autoscroll" },
  { what: "a gig's song with its tools open", path: () => `${song()}?gig=${app.gigId}`, opens: () => press("Song tools"), shows: "Transpose up" },
  { what: "a song on stage", path: song, opens: () => pressTool("Stage"), shows: "Notes" },
  { what: "Stage tools", path: song, opens: openStageWithTools, shows: "Bigger text" },
  { what: "stage's Colours", path: song, opens: () => openStageWithTools().then(() => press("Colours")), shows: "Automatic" },
  { what: "stage's Save panel", path: () => `${song()}?gig=${app.gigId}`, opens: () => openStageWithTools().then(() => press("Save")), shows: "Save stage PDF" },
  { what: "a note on stage", path: song, opens: () => pressTool("Stage").then(() => press("Notes")).then(() => page.locator(".stage-row:nth-child(3)").click()), shows: "Done" },
  { what: "Original Songs", path: () => "/tracks", shows: "Upload recording" },
  { what: "Original Songs, with none yet", path: () => "/tracks", before: () => answers(page, "/tracks", "[]"), shows: "Upload recording" },
  { what: "Original Songs that couldn't load", path: () => "/tracks", before: () => answers(page, "/tracks"), shows: "Upload recording" },
  { what: "a recording to upload", path: () => "/tracks", opens: () => press("Upload recording"), shows: "Upload" },
  { what: "a recording being uploaded", path: () => "/tracks", before: () => neverSends(page), opens: () => sendRecording(".upload-progress"), shows: "More for Made Up Recording 1" },
  { what: "a recording that couldn't be uploaded", path: () => "/tracks", opens: () => sendRecording(".upload-form .note.bad"), shows: "Retry upload" },
  { what: "a recording's More", path: () => "/tracks", opens: () => press("More for Made Up Recording 1"), shows: "Rename" },
  { what: "a recording being renamed", path: () => "/tracks", opens: () => press("More for Made Up Recording 1").then(() => press("Rename")), shows: "Save" },
  { what: "a recording playing", path: () => "/tracks", opens: () => press("Play Made Up Recording 1"), shows: "Mute" },
  { what: "a recording playing in one line, over a setlist being edited", path: () => "/tracks", opens: editSetlistWhilePlaying, shows: "Save setlist" },
  { what: "the tuner", path: () => "/tools", shows: "Start tuner" },
  { what: "the tuner, hearing a note, at its lowest reference", path: () => "/tools", before: lowReference, opens: () => startTuner(page), shows: "Reset to 440" },
  { what: "the tuner, where the microphone is blocked", path: () => "/tools", before: () => refuseMicrophone(page, "NotAllowedError"), opens: () => failToStartTuner(page), shows: "Start tuner" },
  { what: "the metronome", path: () => "/tools", opens: () => pressTab("Metronome"), shows: "Start" },
  { what: "the metronome playing", path: () => "/tools", opens: () => pressTab("Metronome").then(() => press("Start")), shows: "Stop" },
  { what: "Tools, for someone without an HQ", path: () => "/tools", me: { ...PERSON, hqs: [] }, before: () => logIn(page, { ...PERSON, hqs: [] }), shows: "Start tuner" },
  { what: "Tools, logged out", path: () => "/tools", me: null, opens: async () => void (await page.waitForSelector(".tools-sign-up")), shows: "Start tuner" },
  { what: "Log in", path: () => "/", me: null, shows: "Forgot password?" },
  { what: "Sign up", path: () => "/?login=signup", me: null, shows: "Sign up" },
  { what: "Log in, from an invite", path: () => `/join/${INVITE_CODE}`, me: null, opens: () => press("Log in to join"), shows: "Forgot password?" },
  { what: "Sign up, from an invite", path: () => `/join/${INVITE_CODE}`, me: null, opens: () => press("Sign up to join"), shows: "Sign up" },
  { what: "Check your email", path: () => "/?login=signup", me: null, opens: signUp, shows: "Send it again" },
  { what: "an invite", path: () => `/join/${INVITE_CODE}`, shows: "Join Another Made Up Band With A Very Long Name HQ" },
  { what: "an invite that couldn't be joined", path: () => `/join/${INVITE_CODE}`, opens: joinWithoutConnection, shows: "Join Another Made Up Band With A Very Long Name HQ" },
  { what: "an invite, logged out", path: () => `/join/${INVITE_CODE}`, me: null, shows: "Sign up to join" },
  { what: "an invite that has ended", path: () => "/join/nonsense", me: null, shows: "Log in or sign up", role: "link" },
  { what: "entering an invite code", path: () => "/join", shows: "Continue" },
  { what: "No HQ yet", path: () => "/", me: { ...PERSON, hqs: [] }, shows: "Just use the tuner and metronome", role: "link" },
  { what: "Forgot your password?", path: () => "/forgot", me: null, shows: "Send the link" },
  { what: "an email link's page to finish signing up", path: () => "/confirm?token_hash=x", me: null, shows: "Finish signing up" },
  { what: "an email link's page for a new password", path: () => "/new-password?token_hash=x", me: null, shows: "Save and log in" },
  { what: "an email link that has ended", path: () => "/confirm", me: null, shows: "Send the link" },
  { what: "the page that asks for a name", path: () => "/", me: { ...PERSON, displayName: "", suggestedName: "Nobody" }, shows: "Continue" },
  { what: "Switch HQ", path: () => "/hq", opens: () => press(`${PERSON.hqs[0].name}. Switch HQ`), shows: "Close" },
  { what: "Create an HQ", path: () => "/hq/new", shows: "Create HQ" },
  { what: "Create an HQ, with a photo picked", path: () => "/hq/new", opens: () => pickPhoto(page), shows: "Remove photo" },
  { what: "an HQ just created without its photo", path: () => "/hq/new", opens: () => createHqWithoutItsPhoto(page), shows: "Try the photo again" },
  { what: "the HQ page", path: () => "/hq", shows: "New invite" },
  { what: "the HQ page, for its owner", ...OWNER, shows: "Manage Jo" },
  { what: "the HQ page, for an admin, with a photo", ...ADMIN, shows: "Remove photo" },
  { what: "the HQ page without an invite", path: () => "/hq", hq: { invite: null }, shows: "Create an invite" },
  { what: "the HQ page, where copying is blocked", path: () => "/hq", before: () => blockCopying(page), opens: copyBlocked, shows: "Copy code" },
  { what: "the HQ page that couldn't load", path: () => "/hq", before: () => answers(page, `/hq/${HQ_ID}`), shows: "Try again" },
  { what: "making a new invite", ...OWNER, opens: () => press("New invite"), shows: "Make a new invite" },
  { what: "managing a member", ...OWNER, opens: () => press("Manage Jo"), shows: "Remove from HQ" },
  { what: "removing a member", ...OWNER, opens: () => press("Manage Jo").then(() => press("Remove from HQ")), shows: "Remove Jo" },
  { what: "renaming the HQ", ...OWNER, opens: () => pressRow("Rename HQ"), shows: "Save" },
  { what: "handing over the HQ", ...OWNER, opens: () => pressRow("Hand over"), shows: "Hand over" },
  { what: "leaving the HQ", path: () => "/hq", opens: () => pressRow("Leave this HQ"), shows: "Leave" },
  { what: "deleting the HQ", ...OWNER, opens: () => pressRow("Delete HQ"), shows: "Delete HQ" },
  { what: "Account", path: () => "/account", shows: "Delete account" },
  { what: "Account, for someone without an HQ", path: () => "/account", me: { ...PERSON, hqs: [] }, before: () => logIn(page, { ...PERSON, hqs: [] }), shows: "Delete account" },
  { what: "Account, where the name couldn't be saved", path: () => "/account", opens: saveNameWithoutSignal, shows: "Save" },
  { what: "Account, once a password link is sent", path: () => "/account", opens: askForPasswordLink, shows: "Delete account" },
  { what: "logging out", path: () => "/account", opens: () => pressRow("Log out"), shows: "Cancel" },
  { what: "deleting an account", path: () => "/account", opens: () => press("Delete account"), shows: "Cancel" },
  { what: "deleting the account of an owner", ...OWNER, path: () => "/account", opens: () => press("Delete account"), shows: `Go to ${PERSON.hqs[0].name}` },
  { what: "an HQ they are no longer in", path: () => "/", me: TAKEN_OUT, before: () => logIn(page, TAKEN_OUT), shows: "Go to another HQ" },
  { what: "an HQ they are no longer in, with no other", path: () => "/", me: { ...PERSON, hqs: [] }, before: () => logIn(page, { ...PERSON, hqs: [] }), shows: "Join with a code", role: "link" },
  { what: "a deleted HQ", path: () => "/", me: DELETED, before: () => logIn(page, DELETED), shows: "Bring it back" },
  { what: "a deleted HQ that couldn't be brought back", path: () => "/", me: DELETED, before: () => logIn(page, DELETED).then(() => answers(page, "/restore")), opens: failToBringBack, shows: "Bring it back" },
  { what: "a deleted HQ that only others can bring back, with no other", path: () => "/", me: deletedPerson(false), before: () => logIn(page, deletedPerson(false)), shows: "Join with a code", role: "link" },
  { what: "an address with no page", path: () => "/nowhere", shows: "All gigs", role: "link" },
  { what: "Can't reach the site", path: () => "/", me: null, before: () => answers(page, "/api/me"), shows: "Try again" },
  { what: "a page that went wrong", path: () => "/songs", before: () => answers(page, "/songs", "[null]"), shows: "Reload" },
  { what: "Privacy", path: () => "/privacy", me: null, shows: "Log in", role: "link" },
])("every button holds its icon and words on a phone, on $what", async ({ path, before, opens, me = PERSON, hq = {}, shows, role = "button" as const }) => {
  app.answerMe(me);
  app.answerHq(hq);
  // Nothing kept on this phone about who was logged in before.
  if (me !== PERSON) await page.evaluateOnNewDocument(() => localStorage.clear());
  await before?.();
  await open(path());
  await opens?.();
  await page.waitForSelector(button(shows, role));
  expect(await badButtons()).toEqual([]);
  expect(await page.evaluate(findSmall)).toEqual([]);
  expect(await page.evaluate(findSecondYellow)).toEqual([]);
  expect(await page.evaluate(findSameWhenOff)).toEqual([]);
});

it.each([
  { what: "Gigs", path: () => "/", row: ".next-gig-actions" },
  { what: "a gig", path: gig, row: ".gig-primary" },
])("the buttons of $what are side by side while it loads too, so they don't jump", async ({ path, row }) => {
  await holdAnswers(page);
  await open(path());
  await page.waitForSelector(row);
  const tops = await page.$$eval(`${row} > *`, (all) => all.map((one) => one.getBoundingClientRect().top));
  expect(tops).toHaveLength(2);
  expect(tops[0]).toBe(tops[1]);
});

it.each([
  { what: "Original Songs", path: () => "/tracks", shows: "Upload recording" },
  { what: "a gig's setlist being edited", path: gig, opens: () => press("Edit setlist"), shows: "Save setlist" },
])("a line divides the rows on $what", async ({ path, opens, shows }) => {
  await open(path());
  await opens?.();
  await page.waitForSelector(button(shows));
  await page.waitForSelector(".list > li + li");
  const lines = await page.$$eval(".list > li + li", (rows) => rows.map((row) => getComputedStyle(row).borderTopWidth));
  expect(new Set(lines)).toEqual(new Set(["1px"]));
});

it("a row being dragged isn't cut off by its list", async () => {
  await open(gig());
  await press("Edit setlist");
  const grip = (await page.waitForSelector(".list .drag-handle"))!;
  await grip.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const handle = await grip.boundingBox();
  await page.mouse.move(handle!.x + 10, handle!.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 10, handle!.y - 40, { steps: 5 });
  await page.waitForSelector(".list > .dragging");
  expect(await page.$eval(".dragging", (row) => getComputedStyle(row.parentElement!).overflow)).toBe("visible");
  await page.mouse.up();
});

it("the menu and the account button keep their room beside a long HQ name, also in a wide font", async () => {
  await open("/songs");
  await page.waitForSelector(button("No chords"));
  // Where the menu has the least room: a narrow phone, and in the top bar with its tight spacing (900) and its usual one (960).
  expect(await badButtons([360, 900, 960])).toEqual([]);
  expect(await page.evaluate(findSmall)).toEqual([]);
});

// So the check of every page can't pass just because something isn't noticed.
it.each([
  { what: "an icon that shrinks", css: ".btn .icon { flex: 0 1 auto; } .btn { max-width: 120px; }", line: `"Save for offline" squashes its icon (360 px, this computer's font)` },
  { what: "words that don't fit in a wide font", css: ".gig-primary { display: grid; grid-template-columns: 1fr 1fr; } .gig-primary .btn { min-width: 0; }", line: `"Save for offline" is too narrow for its words (360 px, a wide font)` },
  { what: "a button too wide for the screen", css: ".gig-primary .btn { flex-shrink: 0; min-width: 400px; }", line: `"Save for offline" reaches past the side of the screen (360 px, this computer's font)` },
])("notices $what", async ({ css, line }) => {
  await open(gig());
  await page.waitForSelector(button("Save for offline"));
  await page.addStyleTag({ content: css });
  expect(await badButtons()).toContain(line);
});

it.each<{ what: string; path: () => string; opens?: () => Promise<void>; me?: null; shows: string; css: string; line: string }>([
  { what: "a switch that looks as usual when switched off", path: () => "/", me: null, shows: "Forgot password?", css: ".seg > button:disabled { opacity: 1; }", line: `"Sign up" doesn't look switched off` },
  { what: "the same of a button switched off by aria-disabled", path: () => `${song()}/edit`, shows: "Delete song", css: `.btn[aria-disabled="true"] { opacity: 1; }`, line: `"Delete song" doesn't look switched off` },
  { what: "the same of a button that is off when the page opens", path: () => "/tracks", opens: () => press("Upload recording"), shows: "Upload", css: ".btn:disabled { opacity: 1; }", line: `"Upload" doesn't look switched off` },
  { what: "the same of a drag handle, which has both", path: gig, opens: () => press("Edit setlist"), shows: "Save setlist", css: ".drag-handle:disabled { opacity: 1; }", line: `"Drag Made Up Song With A Long Title 1" doesn't look switched off` },
])("notices $what", async ({ path, opens, me, shows, css, line }) => {
  app.answerMe(me === null ? null : PERSON);
  if (me === null) await page.evaluateOnNewDocument(() => localStorage.clear());
  await open(path());
  await opens?.();
  await page.waitForSelector(button(shows));
  await page.addStyleTag({ content: css });
  expect(await page.evaluate(findSameWhenOff)).toContain(line);
});
