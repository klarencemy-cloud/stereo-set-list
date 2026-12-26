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

async function openStage({ width, height, textSize = null }: { width: number; height: number; textSize?: number | null }) {
  await page.setViewport({ width, height });
  await page.evaluateOnNewDocument((size) => localStorage.setItem("stereo-set:stage-text-size", JSON.stringify(size)), textSize);
  await page.goto(`${app.url}/songs/${app.songIds[0]}`);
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
