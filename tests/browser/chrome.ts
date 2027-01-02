import puppeteer, { type Browser, type ElementHandle, type Page } from "puppeteer-core";
import { inject } from "vitest";
import type { Me } from "../../src/shared/hq";
import type { PlaylistResult } from "../../src/shared/playlist";
import { HQ_ID, PERSON } from "./server";

declare module "vitest" {
  export interface ProvidedContext {
    /** What the phone is set to. The checks run once for each (vitest.browser.workspace.ts). */
    look: "light" | "dark";
  }
}

/**
 * The Chrome on this computer. `remembersPages`: keeps a page that was left in memory, for Back, as it does for people.
 * Puppeteer turns that off otherwise. `mainlyTouch`: says its main pointer can't rest on a button, as a tablet with a
 * mouse does.
 */
export function openChrome({ remembersPages = false, mainlyTouch = false } = {}): Promise<Browser> {
  return puppeteer.launch({
    channel: "chrome",
    ignoreDefaultArgs: remembersPages ? ["--disable-back-forward-cache"] : [],
    args: [
      // Nothing but the test's own server: no fonts, players or anything else from the internet.
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      // GitHub's machines don't always allow Chrome's sandbox. The only site opened is the app's own.
      ...(process.env.CI ? ["--no-sandbox"] : []),
      ...(mainlyTouch ? ["--blink-settings=primaryHoverType=1,availableHoverTypes=1"] : []),
    ],
  });
}

/** A phone of its own, so nothing one test saves on it reaches the next. */
export async function newPhone(browser: Browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  // Never what this computer itself is set to.
  await setMotion(page, "reduce");
  return { context, page };
}

/** A screen of this size. One too narrow to be a computer's is touched, as a phone's or a tablet's is. */
export const setScreen = (page: Page, width: number, height: number) => page.setViewport({ width, height, isMobile: width < 900, hasTouch: width < 900 });

/**
 * For each part of the page that `within` finds, its lines of words where they are drawn: words can run out of their
 * box, which then says nothing about where they are. `top` and `bottom` are those of the letters, not of the line.
 */
export const wordLines = (page: Page, within: string) =>
  page.$$eval(within, (parts) =>
    parts.map((part) =>
      [part, ...part.querySelectorAll("*")].flatMap((one) =>
        [...one.childNodes].flatMap((node) => {
          if (node.nodeType !== Node.TEXT_NODE || !one.checkVisibility()) return [];
          const range = document.createRange();
          range.selectNodeContents(node);
          const drawing = document.createElement("canvas").getContext("2d")!;
          drawing.font = getComputedStyle(one).font;
          const letters = drawing.measureText(node.textContent!);
          return [...range.getClientRects()].filter(({ width }) => width > 1).map(({ left, right, top }) => {
            const foot = top + letters.fontBoundingBoxAscent;
            return { words: node.textContent!, left, right, top: foot - letters.actualBoundingBoxAscent, bottom: foot + letters.actualBoundingBoxDescent };
          });
        }))));

/** Whether the phone asks for less movement. Setting one thing resets the others, so its look is set again with it. */
export const setMotion = (page: Page, motion: "no-preference" | "reduce") =>
  page.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: inject("look") },
    { name: "prefers-reduced-motion", value: motion },
  ]);

/** Every page opened from now on finds `me` logged in, with their HQ open. */
export const logIn = (page: Page, me: Me = PERSON) =>
  page.evaluateOnNewDocument((id, me) => {
    localStorage.setItem("stereo-set:hq", id);
    localStorage.setItem("stereo-set:me", me);
  }, HQ_ID, JSON.stringify(me));

/**
 * Keeps back every answer about a band or an invite, so a page stays loading. What it returns lets them come, from then
 * on too. `only`: just the ones from these addresses. `from`: just the ones asked for once it says so. `rewrite` changes
 * what an address answers.
 */
export async function holdAnswers(page: Page, { only = /./, from = (): boolean => true, rewrite = (_path: string, json: string) => json } = {}) {
  let release = () => {};
  const come = new Promise<void>((done) => (release = done));
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const { pathname } = new URL(request.url());
    if (!/^\/api\/(hq|invites)\//.test(pathname) || /\/(covers|photo)\b/.test(pathname)) return void request.continue();
    if (only.test(pathname) && from()) await come;
    const answer = await fetch(request.url());
    const body = rewrite(pathname, await answer.text());
    // The page can be closed by now.
    await request.respond({ status: answer.status, contentType: "application/json", body }).catch(() => {});
  });
  return release;
}

/** From now on this page finds no signal. Not by taking the network away, which the service worker's own requests don't notice. */
export const loseSignal = (page: Page) => page.evaluate(() => void (window.fetch = () => Promise.reject(new TypeError("Failed to fetch"))));

/** From now on, a request to an address that ends in `address` gets `body` instead, or without one finds no signal. */
export const answers = (page: Page, address: string, body: string | null = null) =>
  page.evaluateOnNewDocument((address, body) => {
    const real = window.fetch;
    window.fetch = (path, init) =>
      !String(path).endsWith(address) ? real(path, init) : body === null ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(new Response(body));
  }, address, body);

/** On the next page opened, what is asked of an address that ends in `address` waits for what this returns to be called. */
export async function holdAddress(page: Page, address: string) {
  await page.evaluateOnNewDocument((address) => {
    const real = window.fetch;
    const wait = new Promise<void>((done) => Object.assign(window, { come: done }));
    window.fetch = async (path, init) => {
      if (String(path).endsWith(address)) await wait;
      return real(path, init);
    };
  }, address);
  return () => page.evaluate(() => (window as unknown as { come: () => void }).come());
}

/** On every page opened from now on, a Spotify link gets a playlist of `count` songs, or with more of `over`. */
export const answerPlaylist = (page: Page, count: number, over: Partial<PlaylistResult> = {}) => {
  const tracks = Array.from({ length: count }, (_, i) => ({ title: `Made Up Song ${i + 1}`, artist: "Somebody" }));
  return answers(page, "/playlist", JSON.stringify({ name: "Made Up Playlist", tracks, truncated: false, ...over }));
};

/** In the form for a new gig: the songs from a playlist, with a link typed. */
export async function typeNewGigPlaylist(page: Page) {
  await page.locator(button("New gig")).click();
  await page.locator(button("Import Playlist")).click();
  await typePlaylist(page);
}

export const typePlaylist = (page: Page) => page.locator(".playlist-import .input").fill("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");

/** On every page opened from now on, a change that is sent stays on its way. */
export const neverSends = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    const real = window.fetch;
    window.fetch = (path, init) => ((init?.method ?? "GET") === "GET" ? real(path, init) : new Promise(() => {}));
  });

/** Finds a button, or a link, by the name a screen reader says. */
export const button = (name: string, role: "button" | "link" | "tab" = "button") => `::-p-aria([name="${name}"][role="${role}"])`;

/** A row of the page that opens a sheet, by a part of its words. */
export const row = (words: string) => `::-p-xpath(//main//button[contains(., "${words}")])`;

/** Add photo or Change photo: the box to pick a file in lies unseen behind its words. */
export const PHOTO_BUTTON = '.cover-buttons input[type="file"]';

/** Picks `file` there, as someone at the keyboard does. */
export async function pickPhoto(page: Page, file = "public/logo-192.png") {
  const input = (await page.waitForSelector(PHOTO_BUTTON)) as ElementHandle<HTMLInputElement>;
  await input.focus();
  await input.uploadFile(file);
}

/** Drops the file at `path` on the middle of `target`, as dragged in from a folder. */
export async function dropFile(page: Page, target: string, path: string) {
  const { x, y, width, height } = (await (await page.waitForSelector(target))!.boundingBox())!;
  const drag = await page.createCDPSession();
  const data = { items: [], files: [path], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const) await drag.send("Input.dispatchDragEvent", { type, x: x + width / 2, y: y + height / 2, data });
  await drag.detach();
}

/** On Original Songs: picks a made-up recording, which gives it its title too. On a phone it opens the form for it first. */
export async function pickRecording(page: Page) {
  await page.waitForSelector(".track-card");
  const opens = await page.$(button("Upload recording"));
  await opens?.click();
  await page.waitForSelector(".upload-form");
  await page.$eval('.upload-form [type="file"]', (input) => {
    const picked = new DataTransfer();
    picked.items.add(new File(["made up"], "Made Up Recording.mp3"));
    (input as HTMLInputElement).files = picked.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForSelector('.upload-form [type="submit"]:enabled');
}

/** On Create an HQ: an HQ whose photo the made-up site has nowhere to put, which leaves the page that says it is ready. */
export async function createHqWithoutItsPhoto(page: Page) {
  await page.locator('input[name="hqName"]').fill("Made Up HQ");
  await pickPhoto(page);
  await page.waitForSelector(".hq-banner");
  await page.locator('main [type="submit"]').click();
  await page.waitForSelector("main .actions");
}

/** Every page opened from now on finds copying refused, as a browser can. */
export const blockCopying = (page: Page) =>
  page.evaluateOnNewDocument(() => void (navigator.clipboard.writeText = () => Promise.reject(new Error("blocked"))));

/**
 * On every page opened from now on, copying, reading a picked photo, asking for the microphone (the answer is no),
 * sending a change and, once a key is pressed, anything else asked of the site take a tenth of a second, as they can for
 * people. On a fast computer they are done before the screen is drawn again, and only then does Chrome take the focus
 * from a button that is switched off.
 */
export const takeTime = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    let pressed = false;
    addEventListener("keydown", () => (pressed = true), true);
    const wait = () => new Promise((done) => setTimeout(done, 100));
    const { fetch, createImageBitmap } = window;
    const writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text) => wait().then(() => writeText(text));
    window.createImageBitmap = (...from: unknown[]) => wait().then(() => Reflect.apply(createImageBitmap, window, from));
    navigator.mediaDevices.getUserMedia = () => wait().then(() => Promise.reject(new DOMException("", "NotAllowedError")));
    window.fetch = async (what, how) => {
      if (pressed || (how?.method ?? "GET") !== "GET") await wait();
      return fetch(what, how);
    };
  });

/** On every page opened from now on, the microphone hears a steady tone of `hz`. */
export const hearTone = (page: Page, hz: number) =>
  page.evaluateOnNewDocument((hz) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const room = new AudioContext();
      const tone = room.createOscillator();
      const microphone = room.createMediaStreamDestination();
      tone.frequency.value = hz;
      tone.connect(microphone);
      tone.start();
      return microphone.stream;
    };
  }, hz);

/** On every page opened from now on, asking for the microphone ends in the error a browser calls `name`. */
export const refuseMicrophone = (page: Page, name: string) =>
  page.evaluateOnNewDocument((name) => void (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("", name))), name);

/** On Tools: starts the tuner, up to where it shows what it hears. */
export async function startTuner(page: Page) {
  await page.locator(button("Start tuner")).click();
  await page.waitForSelector(".tuner-cents");
}

/** The same, up to where it says why it can't. */
export async function failToStartTuner(page: Page) {
  await page.locator(button("Start tuner")).click();
  await page.waitForSelector('.tuner [role="alert"]');
}

/** On a song's page: presses one of its tools, in the part of the phone's bar that opens, or in the computer's panel. */
export async function pressSongTool(page: Page, name: string) {
  await page.waitForSelector("button.pad");
  const closed = `${button("Song tools")}[aria-expanded="false"]`;
  if (await page.$(closed)) await page.locator(closed).click();
  await page.locator(button(name)).click();
}

/** On stage: opens Stage tools, where the screen isn't so wide that they are in the bar. */
export async function openStageTools(page: Page) {
  await page.waitForSelector(".stage-bar");
  if (await page.$(".stage-tools-btn")) await page.locator(button("Stage tools")).click();
}

/** From the calendar's month: today's sheet, and from there the sheet of today's rehearsal. */
export const openToday = (page: Page) => page.locator('.cal-day[aria-current="date"]').click();
export async function openRehearsal(page: Page) {
  await openToday(page);
  await page.locator('::-p-xpath(//*[@role="dialog"]//button[contains(., "Made Up Rehearsal")])').click();
  await page.waitForSelector(".cal-facts");
}

/**
 * Waits until the page has nothing that the CSS `selector` finds. Not Puppeteer's `hidden: true`, which is content with
 * something that is still there but has no box of its own, such as an image that is never drawn.
 */
export const gone = (page: Page, selector: string) => page.waitForFunction((selector) => !document.querySelector(selector), {}, selector);

/**
 * Waits until nothing on the page has moved for a few frames: sizes are measured and used after things are drawn. All but
 * the parts of the tuner's dial that turn with the needle, which follows every reading.
 */
export const settled = (page: Page) =>
  page.evaluate(async () => {
    const places = () => JSON.stringify([...document.querySelectorAll("body *:not(.tuner-turned, .tuner-turned *)")].map((e) => Object.values(e.getBoundingClientRect().toJSON())));
    let last = "";
    for (let still = 0, frames = 0; still < 10; frames++) {
      if (frames > 300) throw new Error("the page keeps moving");
      await new Promise(requestAnimationFrame);
      const now = places();
      still = now === last && document.getAnimations().length === 0 ? still + 1 : 0;
      last = now;
    }
  });
