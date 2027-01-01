import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { findBadButtons } from "./buttons";
import { answerPlaylist, answers, button, logIn, newPhone, openChrome, settled, typePlaylist } from "./chrome";

import { findCovered } from "./covered";
import { PERSON, startApp } from "./server";

export const STATUS = "Added 13 events, up to 19 March.";

export let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
let context: BrowserContext;
export let page: Page;

/** Gives each test in the file that calls this a phone of its own, as `page`, on one app and one Chrome for the whole file. */
export function usePhone() {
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
}

/** A path is a function where it is only known once the app has started. */
export type Path = string | (() => string);
export const open = (path: Path) => page.goto(app.url + (typeof path === "string" ? path : path()));
export const press = (selector: string) => page.locator(selector).click();

/** Presses a button as in Safari, which doesn't focus it: the nearest part around it that can have the focus gets it, or else nothing. It never scrolls first. */
export const pressInSafari = async (selector: string) => {
  const button = await page.locator(selector).waitHandle();
  await button.evaluate((button) => {
    const around = button.parentElement!.closest<HTMLElement>("[tabindex]");
    if (around) around.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement).blur();
    (button as HTMLElement).click();
  });
};

export async function look(within?: string) {
  await settled(page);
  return page.evaluate(findCovered, within);
}

/** A name someone else chose can be too long for a button. */
export const badButtons = (within: string) => page.evaluate(findBadButtons, within);

/** Where an open sheet is: from the bottom on a phone, in the middle on a computer, and never past the screen. */
export const placeOf = (sheet: string) =>
  page.$eval(sheet, (el) => {
    const { left, right, top, bottom, width } = el.getBoundingClientRect();
    const near = (a: number, b: number) => Math.abs(a - b) <= 1;
    if (top < 0 || left < 0 || right > innerWidth || bottom > innerHeight + 1) return "past the screen";
    if (near(bottom, innerHeight) && near(width, innerWidth)) return "from the bottom";
    return near(left + right, innerWidth) && near(top + bottom, innerHeight) ? `in the middle, ${width} px wide` : `at ${left}, ${top}`;
  });

/** The least room between two things under each other in a sheet. */
export const smallestGap = (sheet: string) =>
  page.$eval(sheet, (el) => {
    const parts = [...el.querySelectorAll(":scope > :not(form), :scope > form > *")].map((part) => part.getBoundingClientRect()).filter(({ height }) => height > 0);
    return Math.min(...parts.slice(1).map(({ top }, i) => top - parts[i].bottom));
  });

/** How much of the screen the top bar takes while the page scrolls: none on a phone on its side, where it scrolls away. */
export const barStays = () => page.$eval(".topbar", (bar) => (getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().height : 0));

/** Goes to a page of the app as a link does, without loading it all again, so what plays goes on. */
export const goTo = (path: string, state: object | null = null) =>
  page.evaluate((path, usr) => {
    history.pushState({ usr, key: "made-up", idx: 1 }, "", path);
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, path, state);

/** Opens the calendar with something just done, as the event form does after saving. */
export async function sayOnCalendar() {
  await goTo("/calendar", { status: STATUS });
  await page.waitForSelector(`::-p-text(${STATUS})`);
}

/** Whether each of `parts` is all in sight, between the bar, where that stays, and the menu. */
export const inSight = (parts: string) =>
  page.evaluate((parts) => {
    const menu = document.querySelector(".bottom-nav")?.getBoundingClientRect();
    const screen = { top: Math.max(0, document.querySelector(".topbar")!.getBoundingClientRect().bottom), bottom: menu?.height && menu.top > innerHeight / 2 ? menu.top : innerHeight };
    return [...document.querySelectorAll(parts)].map((part) => {
      const { top, bottom, height } = part.getBoundingClientRect();
      return height > 0 && top >= screen.top && bottom <= screen.bottom;
    });
  }, parts);

/** Sends what is in `within` twice, as the same words come back the second time, and checks each time that they and the
 *  buttons are in sight. `within`: where the message shows, with what is pressed. `press`: the button to press. `buttons`:
 *  those that must be in sight with the message, by default that one. `things`: how many the message and they are.
 *  `answer`: what else to wait for, asked for before the press. */
export async function failsInSight({ within = ".scene-form", press = '[type="submit"]', buttons = press, things = 2, answer }: { within?: string; press?: string; buttons?: string; things?: number; answer?: () => Promise<unknown> } = {}) {
  for (const time of ["first", "second"]) {
    await page.evaluate(() => window.scrollTo(0, 0));
    const answered = answer?.();
    // Not with a press by Puppeteer, which may scroll first.
    await page.$eval(`${within} ${press}`, (submit) => (submit as HTMLElement).click());
    await answered;
    await page.waitForSelector(`${within} [role="alert"]`);
    await page.waitForSelector(`${within} ${press}:not(:disabled, [aria-disabled="true"])`);
    await settled(page);
    const seen = await inSight(`${within} :is([role="alert"], ${buttons})`);
    expect(seen, `the ${time} time`).toEqual(Array(things).fill(true));
  }
}

/** Checks that the button that sends, pressed after a failure, is still under the finger while the answer is awaited, and
 *  then still says what went wrong last. */
export async function staysUnderTheFinger(submit: string, says: string) {
  await page.evaluate(() => void (window.fetch = () => new Promise(() => {})));
  const at = () => page.$eval(submit, (button) => { const { left, top } = button.getBoundingClientRect(); return [left, top].map(Math.round); });
  const before = await at();
  await page.$eval(submit, (button) => (button as HTMLElement).click());
  await page.waitForSelector(`${submit}[aria-disabled="true"]`);
  await settled(page);
  expect(await at()).toEqual(before);
  expect(await page.$$eval('[role="alert"]', (notes) => notes.map((note) => note.textContent))).toEqual([says]);
}

export const hasFocus = (selector: string) => page.$eval(selector, (el) => el === document.activeElement);

/** The whole photo is what a banner draws over its blurred copy: how it fits it in there, and where. */
export const wholePhoto = (banner = ".hq-banner") =>
  page.$eval(banner, (banner) => {
    const { display, backgroundSize, top, bottom } = getComputedStyle(banner, "::after");
    if (display === "none") return null;
    const box = banner.getBoundingClientRect();
    return { size: backgroundSize, top: box.top + parseFloat(top), bottom: box.bottom - parseFloat(bottom) };
  });

/** How far the page can be moved sideways, which it never should. */
export const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
export const [{ name: LONG_NAME }] = PERSON.hqs;
export const SWITCHER = button(`${LONG_NAME}. Switch HQ`);

export async function openGigSong() {
  await press(`.next-gig-actions a[href="/gigs/${app.gigId}"]`);
  await press(`.setlist-row[href="/songs/${app.songIds[0]}?gig=${app.gigId}"]`);
  await page.waitForSelector(".song-bar .bar-next-title");
}

export const LAST_RECORDING = button("Play Made Up Recording 8");
export const recordingsShown = () => page.waitForSelector(LAST_RECORDING);

export async function openList() {
  await press(button("List"));
  await page.waitForSelector(".cal-list");
}

export async function playRecording() {
  await open("/tracks");
  await press(button("Play Made Up Recording 1"));
  // Now playing says Resume until the recording has started.
  await page.waitForSelector(`.now-playing ${button("Pause")}`);
}

export async function editSetlist() {
  await press(button("Edit setlist"));
  await page.waitForSelector(".save-bar");
}

/** A form with a Save bar, opened while a recording plays. */
export async function editWhilePlaying(path: string, opens = async () => {}) {
  await playRecording();
  await goTo(path);
  await opens();
  await page.waitForSelector(".save-bar");
}

/** What the server says of a song that isn't among the made-up ones, whose address is /songs/s1. */
export const answerSong = (over: object) =>
  answers(page, "/songs/s1", JSON.stringify({ id: "s1", title: "Made Up Song", artist: "Nobody", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0, bpm: null, beatsPerBar: null, content: "", spotifyTrackId: "", referenceVideos: [], updatedAt: "x", ...over }));

export const importPage = () => `/gigs/${app.gigId}/import`;

/** Opens Import Playlist and loads a playlist of `count` songs there. Waits for them, or for what `waitsFor` finds. */
export async function loadPlaylist(count: number, { waitsFor = ".import-page .playlist-row input", goes = () => open(importPage) as Promise<unknown>, ...over }: Parameters<typeof answerPlaylist>[2] & { waitsFor?: string; goes?: () => Promise<unknown> } = {}) {
  await answerPlaylist(page, count, over);
  await goes();
  await typePlaylist(page);
  await press(button("Load"));
  await page.waitForSelector(waitsFor, { visible: true });
}

export async function pasteSongs(list = "A Made Up Song - Nobody") {
  await press(button("Paste track list"));
  await page.locator(".import-page textarea").fill(list);
}

export async function leaveSongForm() {
  await page.locator("#song-panel-details input").fill("Another Made Up Title");
  await press('::-p-aria([name="Cancel"][role="link"])');
}

export async function changeFloorSheet() {
  await press(".pe-page");
  await page.keyboard.type("Made up");
  await press(button("Close"));
}

/** What the keyboard moves to with something that stays in sight over it, or over the line around it: from the start of the page down, and from its end up. `least` is how often it has to stop outside the bars, so it is known to have looked: less on a page with few fields. */
export async function hiddenFromKeyboard(least = 6) {
  return [...(await hiddenOnTheWay(false, least)), ...(await hiddenOnTheWay(true, least))];
}

async function hiddenOnTheWay(backwards: boolean, least: number) {
  await page.evaluate((backwards) => {
    window.scrollTo(0, backwards ? document.documentElement.scrollHeight : 0);
    const all = [...document.querySelectorAll<HTMLElement>("main :is(a, button, input, select, textarea)")].filter((el) => el.checkVisibility() && !el.matches(":disabled"));
    all[backwards ? all.length - 1 : 0].focus();
  }, backwards);
  const hidden: string[] = [];
  let seen = 0;
  for (let press = 0; press <= 30; press++) {
    if (press) {
      if (backwards) await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      if (backwards) await page.keyboard.up("Shift");
    }
    const found = await page.evaluate((backwards) => {
      const at = document.activeElement!;
      const LINE = 5;
      // A box of many lines can be taller than the room there is: its first lines show. Chrome moves one to type in only
      // until the line being typed on does.
      const TALLEST = 120;
      // The song form's chords are as high as all the room on a phone held sideways, so less of them shows by then.
      const TALLEST_TYPED = innerHeight <= 500 && at.matches(".sheet-input") ? 40 : 60;
      // From 1200 px the chords stand still beside the rest of the form: a part of the page, not a bar over what is in it.
      const column = at.closest(".panel-chords");
      const stays = [...document.querySelectorAll("body *")].filter((el) => el !== column && ["fixed", "sticky"].includes(getComputedStyle(el).position) && el.checkVisibility());
      if (!at.closest("main") || stays.some((bar) => bar.contains(at))) return null;
      const box = at.getBoundingClientRect();
      const { left, right, height } = box;
      const beside = stays.map((bar) => bar.getBoundingClientRect()).filter((its) => its.left < right && its.right > left);
      const [above, below] = [true, false].map((atTop) => beside.filter((its) => its.top + its.bottom < innerHeight === atTop));
      const room = Math.min(innerHeight, ...below.map((its) => its.top)) - Math.max(0, ...above.map((its) => its.bottom));
      // One to read that is higher than the room between the bars shows its last lines when the keyboard comes from under it.
      const top = backwards && at.matches('[role="region"]') && height > room ? box.bottom - TALLEST : box.top;
      const bottom = top + Math.min(height, at.matches("textarea") ? TALLEST_TYPED : TALLEST);
      const over = stays.filter((bar) => {
        const its = bar.getBoundingClientRect();
        return its.left < right && its.right > left && its.top < bottom + LINE && its.bottom > top - LINE;
      });
      return over.map((bar) => `"${at.getAttribute("aria-label") || at.textContent || at.id}" at ${Math.round(top)} is under ${bar.className || bar.tagName}`);
    }, backwards);
    if (found) seen++;
    hidden.push(...(found ?? []));
  }
  expect(seen).toBeGreaterThanOrEqual(least);
  return hidden;
}

/** Every save under `part` finds that a bandmate has saved `theirs` meanwhile. */
export async function bandmateSaved(part: string, theirs: object) {
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (request.method() === "GET" || !request.url().includes(part)) return void request.continue();
    const current = { ...(await (await fetch(request.url())).json()), ...theirs, updatedAt: "2099-01-01T00:00:00.000Z" };
    await request.respond({ status: 409, contentType: "application/json", body: JSON.stringify({ message: "Someone else changed this.", current }) });
  });
}
