import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { button, logIn, newPhone, openChrome, settled } from "./chrome";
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

async function openStage({ width, height, textSize = null, gig = false }: { width: number; height: number; textSize?: number | null; gig?: boolean }) {
  await page.setViewport({ width, height });
  await page.evaluateOnNewDocument((size) => localStorage.setItem("stereo-set:stage-text-size", JSON.stringify(size)), textSize);
  await page.goto(`${app.url}/songs/${app.songIds[0]}${gig ? `?gig=${app.gigId}` : ""}`);
  await press(button("Stage"));
  await page.waitForSelector(".stage-row");
  await settled(page);
}

/** The number of the last line on each slide, turning them with the clicker's key. */
async function lastLines(): Promise<number[]> {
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

// Written down from stage as it was before its controls became one block.
it.each([
  { width: 390, height: 844, textSize: null, lines: [15, 24] },
  { width: 390, height: 844, textSize: 24, lines: [5, 11, 17, 23, 24] },
  { width: 844, height: 390, textSize: null, lines: [6, 12, 18, 24] },
  { width: 1280, height: 800, textSize: null, lines: [14, 24] },
  { width: 1280, height: 800, textSize: 42, lines: [5, 10, 15, 20, 24] },
])("at $width by $height with text size $textSize, a song is cut into slides after lines $lines", async ({ lines, ...stage }) => {
  await openStage(stage);
  expect(await lastLines()).toEqual(lines);
});

it.each([
  { width: 390, height: 844 },
  { width: 844, height: 390 },
])("at $width by $height, Stage tools and the panels lie over the slide and don't move it", async (size) => {
  await openStage(size);
  const slide = () => page.$eval(".stage-slide", (element) => ({ ...element.getBoundingClientRect().toJSON(), words: element.textContent }));
  const before = await slide();
  for (const [name, shows] of [["Stage tools", ".stage-tools"], ["Colours", ".stage-colours"], ["Colours", ".stage-bar"], ["Stage tools", ".stage-tools"], ["Save", ".stage-download"]]) {
    await press(button(name));
    await page.waitForSelector(shows);
    await settled(page);
    expect(await slide(), name).toEqual(before);
  }
});

const hidden = () => page.$eval(".stage-view", (stage) => stage.classList.contains("stage-idle"));
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("the controls stay while the mouse is on a button, also into the next song, and hide once it is off", async () => {
  await openStage({ width: 1280, height: 800, gig: true });
  await page.hover(button("Notes"));
  await wait(3400);
  expect(await hidden()).toBe(false);
  await lastLines();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector(".stage-title")?.textContent?.includes("Title 2"));
  await wait(3400);
  expect(await hidden()).toBe(false);
  await page.mouse.move(640, 300);
  await page.waitForSelector(".stage-idle", { timeout: 5000 });
  expect(await page.$eval(".stage-controls", (controls) => getComputedStyle(controls).pointerEvents)).toBe("none");
});

it("on a wide screen, a click beside the open panel reaches the slide, not the controls around it", async () => {
  await openStage({ width: 1280, height: 800 });
  await press(button("Save"));
  await page.waitForSelector(".stage-download");
  const { top } = await page.$eval(".stage-download", (panel) => panel.getBoundingClientRect().toJSON());
  const bar = await page.$eval(".stage-bar", (element) => element.getBoundingClientRect().toJSON());
  expect(await page.evaluate((x, y) => !!document.elementFromPoint(x, y)!.closest(".stage-controls"), bar.right - 20, top + 10)).toBe(false);
});
