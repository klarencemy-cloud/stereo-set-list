import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, inject, it, onTestFinished } from "vitest";
import { findBadButtons } from "./buttons";
import { button, logIn, newPhone, openChrome, openStageTools, settled } from "./chrome";
import { startApp } from "./server";

// What stage does only in a real browser: how a song is cut into slides goes by measured letters, and what the mouse is
// on by where things are drawn.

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
});
afterEach(() => context.close());

const press = (selector: string) => page.locator(selector).click();

interface Opened {
  width: number;
  height: number;
  textSize?: number | null;
  gig?: boolean;
  /** What stage has kept on this phone for the song, by the setting's name. */
  kept?: Record<string, unknown>;
}

async function openStage({ width, height, textSize = null, gig = false, kept = {} }: Opened) {
  await page.setViewport({ width, height });
  const settings = { "text-size": textSize, ...Object.fromEntries(Object.entries(kept).map(([name, value]) => [`${name}:${app.songIds[0]}`, value])) };
  await page.evaluateOnNewDocument((all) => {
    for (const [name, value] of Object.entries(all)) localStorage.setItem(`stereo-set:stage-${name}`, JSON.stringify(value));
  }, settings);
  await page.goto(`${app.url}/songs/${app.songIds[0]}${gig ? `?gig=${app.gigId}` : ""}`);
  await press(button("Stage"));
  await page.waitForSelector(".stage-row");
  await settled(page);
}

/** Where the slide showing starts, and the size of its letters. */
const slideStart = () =>
  page.$eval(".stage-slide", (element) => ({ top: Math.round(element.getBoundingClientRect().top), letters: Math.round(parseFloat(getComputedStyle(element).fontSize)) }));

const slide = () => page.$eval(".stage-slide", (element) => ({ ...element.getBoundingClientRect().toJSON(), words: element.textContent }));

/** Turns to the last slide, and gives the number of the last line on each: with the clicker's key. */
async function turnToEnd(): Promise<number[]> {
  const ends: number[] = [];
  for (;;) {
    const { count, words } = await page.evaluate(() => ({
      count: document.querySelector(".stage-count")!.textContent!,
      words: document.querySelector(".stage-slide")!.textContent!,
    }));
    ends.push(Number([...words.matchAll(/number (\d\d?)(?!\d)/g)].at(-1)![1]));
    const [at, of] = count.split(" / ");
    if (at === of) return ends;
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((was) => document.querySelector(".stage-count")!.textContent !== was, {}, count);
  }
}

const NOTE = { id: "n1", part: "Verse 1", sourceIndex: 1, line: "Made up words for line number 1", text: "A made up note, carried onto a line" };

// Written down from stage as it was before its controls became one block. Only cases that come out
// the same on computers with wider letters, such as GitHub's.
it.each<Opened & { lines: number[]; top: number; letters: number }>([
  { width: 390, height: 844, lines: [15, 24], top: 51, letters: 19 },
  { width: 390, height: 844, textSize: 24, lines: [5, 11, 17, 23, 24], top: 51, letters: 24 },
  { width: 844, height: 390, lines: [6, 12, 18, 24], top: 50, letters: 19 },
  { width: 1280, height: 800, lines: [14, 24], top: 74, letters: 19 },
  { width: 1280, height: 800, textSize: 42, lines: [5, 10, 15, 20, 24], top: 74, letters: 42 },
  { width: 844, height: 390, kept: { "mode:song": "lyrics" }, lines: [13, 24], top: 50, letters: 18 },
  { width: 1280, height: 800, kept: { "mode:song": "lyrics" }, lines: [24], top: 74, letters: 22 },
  { width: 1280, height: 800, kept: { columns: { "Verse 1": 2 } }, lines: [24], top: 74, letters: 19 },
  { width: 844, height: 390, kept: { columns: { "Verse 1": 2 } }, lines: [13, 24], top: 50, letters: 18 },
  { width: 390, height: 844, kept: { notes: [NOTE] }, lines: [14, 24], top: 51, letters: 19 },
])("at $width by $height with text size $textSize and $kept, a song is cut into slides after lines $lines", async ({ lines, top, letters, ...stage }) => {
  await openStage(stage);
  expect({ ...(await slideStart()), lines: await turnToEnd() }).toEqual({ top, letters, lines });
});

it("with chords only, the slide starts in the same place with letters of the same size as before", async () => {
  await openStage({ width: 390, height: 844, kept: { "mode:song": "chords" } });
  expect({ ...(await slideStart()), count: await page.$eval(".stage-count", (count) => count.textContent) }).toEqual({ top: 51, letters: 24, count: "1 / 1" });
});

it.each([
  { width: 390, height: 844 },
  { width: 844, height: 390 },
])("at $width by $height, Stage tools and the panels lie over the slide and don't move it", async (size) => {
  await openStage(size);
  const before = await slide();
  for (const [name, shows] of [["Stage tools", ".stage-tools"], ["Colours", ".stage-colours"], ["Colours", ".stage-bar"], ["Stage tools", ".stage-tools"], ["Save", ".stage-save"]]) {
    await press(button(name));
    await page.waitForSelector(shows);
    await settled(page);
    expect(await slide(), name).toEqual(before);
  }
});

it.each([
  { width: 300, height: 700 },
  { width: 568, height: 320 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
])("at $width by $height, opening a note doesn't move the lines under the finger", async (size) => {
  await openStage(size);
  await press(button("Notes"));
  await page.waitForSelector(".stage-note-panel p");
  await settled(page);
  const before = await slide();
  await press(".stage-row:nth-child(3)");
  await page.waitForSelector(".stage-note-panel input");
  await settled(page);
  const { height, top } = await slide();
  expect({ height, top }).toEqual({ height: before.height, top: before.top });
});

// With Notes on, the lines get the room the controls leave: a second row of them cuts the song into other slides.
it.each([
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 540, height: 320 },
  { width: 844, height: 390 },
  { width: 1040, height: 800 },
])("at $width by $height, the bar keeps to one row, with everything in it inside", async (size) => {
  await openStage({ ...size, gig: true });
  const { height, outside } = await page.$eval(".stage-bar", (bar) => {
    const { left, right, height } = bar.getBoundingClientRect();
    const inside = (part: Element) => part.getBoundingClientRect().left >= left && part.getBoundingClientRect().right <= right + 0.5;
    return { height, outside: [...bar.querySelectorAll("button, .stage-count")].filter((part) => !inside(part)).map((part) => part.textContent) };
  });
  expect(height).toBeLessThanOrEqual(66);
  expect(outside).toEqual([]);
  expect(await page.evaluate(findBadButtons, ".stage-controls")).toEqual([]);
});

it("a wide font still leaves the bar inside a window just wide enough for Stage tools", async () => {
  await openStage({ width: 1040, height: 800, gig: true });
  await page.addStyleTag({ content: "button { letter-spacing: 0.15em; }" });
  await settled(page);
  const { left, right } = await page.$eval(".stage-bar", (bar) => bar.getBoundingClientRect().toJSON());
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(1040);
  expect(await page.evaluate(findBadButtons, ".stage-controls")).toEqual([]);
});

it("Enter in a note finishes it, and doesn't open Notes again", async () => {
  await openStage({ width: 390, height: 844 });
  await press(button("Notes"));
  await press(".stage-row:nth-child(3)");
  await page.locator(".stage-note-panel input").fill("softer");
  await page.keyboard.press("Enter");
  await settled(page);
  expect(await page.$(".stage-note-panel")).toBeNull();
  expect(await page.evaluate(() => document.activeElement!.textContent)).toBe("Notes");
});

// The controls are taller than they were, so with Notes on the lines have less room than before.
it.each([
  { width: 390, height: 844, lines: [13, 24] },
  { width: 1280, height: 800, lines: [11, 22, 24] },
])("with Notes on at $width by $height, a song is cut into slides after lines $lines", async ({ lines, ...size }) => {
  await openStage(size);
  await press(button("Notes"));
  await page.waitForSelector(".stage-note-panel");
  await settled(page);
  expect(await turnToEnd()).toEqual(lines);
});

async function openColours() {
  await openStageTools(page);
  await press(button("Colours"));
  await page.waitForSelector(".stage-colours");
  await settled(page);
}

it.each([300, 320, 332, 379, 390, 480, 600, 679, 680, 760, 820, 1040])("in a window %i px wide, every colour is at least 44 by 44 px to press", async (width) => {
  await openStage({ width, height: 700 });
  await openColours();
  const sizes = await page.$$eval(".stage-swatch", (all) => all.map((one) => one.getBoundingClientRect()).map(({ width, height }) => Math.min(width, height)));
  expect(sizes).toHaveLength(14);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
});

it.each([
  { width: 300, height: 360 },
  { width: 320, height: 200 },
  { width: 500, height: 200 },
  { width: 1040, height: 150 },
])("in a window of only $width by $height, everything in Colours can be scrolled to", async (size) => {
  await openStage(size);
  await openColours();
  const outOfReach = await page.$$eval(".stage-colours button", (all) =>
    all.filter((one) => {
      one.scrollIntoView({ block: "center" });
      const { left, top, width, height } = one.getBoundingClientRect();
      return !one.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }).map((one) => one.textContent || one.getAttribute("aria-label")),
  );
  expect(outOfReach).toEqual([]);
  expect(await page.$eval(".stage-bar", (bar) => bar.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
});

// The controls' own edge is no part of the panel, and once that has closed, the finger comes up over the slide.
it.each([3, 387])("on a phone, a tap at %i px across, beside the open Colours, closes them and doesn't turn the slide", async (x) => {
  await openStage({ width: 390, height: 844 });
  if (x === 3) await turnToEnd();
  const count = () => page.$eval(".stage-count", (element) => element.textContent);
  const before = await count();
  await openColours();
  const { top } = await page.$eval(".stage-colours", (panel) => panel.getBoundingClientRect().toJSON());
  await page.touchscreen.tap(x, top + 20);
  await page.waitForFunction(() => !document.querySelector(".stage-colours"));
  await settled(page);
  expect(await count()).toBe(before);
  await page.touchscreen.tap(x, 300);
  await page.waitForFunction((was) => document.querySelector(".stage-count")!.textContent !== was, {}, before);
});

const hidden = () => page.$eval(".stage-view", (stage) => stage.classList.contains("stage-idle"));
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

// Once is enough: these waits are long, and the look makes no difference to them.
it.runIf(inject("look") === "light")("the controls stay while the mouse is on a button, also into the next song, and hide once it is off", async () => {
  const tablet = await openChrome({ mainlyTouch: true });
  onTestFinished(() => tablet.close());
  await context.close();
  ({ context, page } = await newPhone(tablet));
  await logIn(page);
  await openStage({ width: 1280, height: 800, gig: true });
  await page.hover(button("Notes"));
  await wait(3400);
  expect(await hidden()).toBe(false);
  await turnToEnd(); // to the last slide, so the next press goes to the next song
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector(".stage-title")?.textContent?.includes("Title 2"));
  await wait(3400);
  expect(await hidden()).toBe(false);
  await page.mouse.move(640, 300);
  await page.waitForSelector(".stage-idle", { timeout: 5000 });
  expect(await page.$eval(".stage-controls", (controls) => getComputedStyle(controls).pointerEvents)).toBe("none");
});

it.runIf(inject("look") === "light")("a pen resting on a button doesn't keep the controls up", async () => {
  await openStage({ width: 1280, height: 800 });
  const { x, y } = (await (await page.waitForSelector(button("Notes")))!.clickablePoint())!;
  const chrome = await page.createCDPSession();
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, pointerType: "pen" });
  await page.waitForSelector(".stage-idle", { timeout: 5000 });
});

it("on a wide screen, a click beside the open panel reaches the slide, not the controls around it", async () => {
  await openStage({ width: 1280, height: 800 });
  await press(button("Save"));
  await page.waitForSelector(".stage-save");
  const { top } = await page.$eval(".stage-save", (panel) => panel.getBoundingClientRect().toJSON());
  const bar = await page.$eval(".stage-bar", (element) => element.getBoundingClientRect().toJSON());
  expect(await page.evaluate((x, y) => !!document.elementFromPoint(x, y)!.closest(".stage-controls"), bar.right - 20, top + 10)).toBe(false);
});
