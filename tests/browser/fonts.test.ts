import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, inject, it } from "vitest";
import { findBadButtons } from "./buttons";
import { button, logIn, newPhone, openChrome, settled } from "./chrome";
import { startApp } from "./server";

// The site is in Rubik. Chord sheets, stage's slides and printed pages are not: there, another font or line height moves
// a chord off its word, or a line to the next page.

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

const open = (path: string) => page.goto(app.url + path);
const press = (selector: string) => page.locator(selector).click();

/** How the first text matching `selector` is written. */
async function writing(selector: string) {
  await page.waitForSelector(selector);
  return page.$eval(selector, (element) => {
    const { fontFamily, fontSize, lineHeight, letterSpacing } = getComputedStyle(element);
    return { font: fontFamily.split(",")[0].replaceAll('"', ""), lineHeight: +(parseFloat(lineHeight) / parseFloat(fontSize)).toFixed(2), letterSpacing };
  });
}

it("a page is in Rubik, which comes from the site itself, in the colours the phone is set to", async () => {
  await open("/songs");
  for (const text of ["h1", 'input[type="search"]', "nav a", "button"]) expect((await writing(text)).font, text).toBe("Rubik");
  expect(await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].some((font) => font.family.includes("Rubik") && font.status === "loaded")))).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe({ light: "rgb(250, 250, 247)", dark: "rgb(20, 20, 22)" }[inject("look")]);
});

it("a chord sheet, and stage's slides, keep letters of one width", async () => {
  await open(`/songs/${app.songIds[0]}`);
  expect((await writing(".sheet-line")).font).toBe("ui-monospace");
  await press(button("Stage"));
  expect(await writing(".stage-slide")).toEqual({ font: "ui-monospace", lineHeight: 1.3, letterSpacing: "normal" });
  expect(await writing(".stage-title")).toEqual({ font: "ui-monospace", lineHeight: 1.4, letterSpacing: "normal" });
});

it("stage's controls are in Rubik, the slide counter with them", async () => {
  await open(`/songs/${app.songIds[0]}`);
  await press(button("Stage"));
  for (const part of [".stage-count", ".stage-controls button", ".stage-tools-btn"]) expect((await writing(part)).font, part).toBe("Rubik");
});

// The slides of a PDF are drawn with the device's fonts only.
it("the slide counter in stage's PDF isn't in Rubik", async () => {
  await page.setViewport({ width: 390, height: 844 });
  await open(`/songs/${app.songIds[0]}`);
  await press(button("Stage"));
  await press(button("Stage tools"));
  await press(button("Save"));
  // Each page is on the site only while it is being pictured.
  const drawn = page.evaluate(
    () =>
      new Promise((done) => {
        new MutationObserver((_, watching) => {
          const count = document.querySelector(".stage-pdf-count");
          if (!count) return;
          watching.disconnect();
          const { left, bottom } = count.getBoundingClientRect();
          done({ font: getComputedStyle(count).fontFamily.split(",")[0], left, bottom: innerHeight - bottom });
        }).observe(document.body, { childList: true, subtree: true });
      }),
  );
  await press(button("Save stage PDF"));
  expect(await drawn).toEqual({ font: "system-ui", left: 8, bottom: 8 });
});

// With Notes on, the lines get the room the controls leave: a second row of them cuts the song into other slides.
it.each([
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 540, height: 320 },
  { width: 844, height: 390 },
  { width: 1040, height: 800 },
])("at $width by $height, stage's bar keeps to one row, with everything in it inside", async ({ width, height }) => {
  await page.setViewport({ width, height });
  await open(`/songs/${app.songIds[0]}?gig=${app.gigId}`);
  await press(button("Stage"));
  await page.waitForSelector(".stage-bar");
  await settled(page);
  const { height: tall, outside } = await page.$eval(".stage-bar", (bar) => {
    const { left, right, height } = bar.getBoundingClientRect();
    const inside = (part: Element) => part.getBoundingClientRect().left >= left && part.getBoundingClientRect().right <= right + 0.5;
    return { height, outside: [...bar.querySelectorAll("button, .stage-count")].filter((part) => !inside(part)).map((part) => part.textContent) };
  });
  expect(tall).toBeLessThanOrEqual(66);
  expect(outside).toEqual([]);
  expect(await page.evaluate(findBadButtons, ".stage-controls")).toEqual([]);
});

it("a song's key is on pale blue on its own page, as it is in a setlist", async () => {
  const ground = async (selector: string) => {
    await page.waitForSelector(selector);
    return page.$eval(selector, (element) => getComputedStyle(element).backgroundColor);
  };
  await open(`/gigs/${app.gigId}`);
  const inSetlist = await ground(".key-chip");
  expect(inSetlist).toBe({ light: "rgb(222, 243, 249)", dark: "rgb(33, 65, 75)" }[inject("look")]);
  await open(`/songs/${app.songIds[0]}?gig=${app.gigId}`);
  expect(await ground(".song-info .key-chip")).toBe(inSetlist);
});

it("a floor sheet keeps its own letters", async () => {
  await open(`/gigs/${app.gigId}`);
  await press(button("More actions"));
  await press("::-p-xpath(//button[contains(., 'Print setlist')])");
  expect(await writing(".pe-page")).toEqual({ font: "Arial Black", lineHeight: 1.15, letterSpacing: "normal" });
});

it("a printed lyric sheet's title keeps its own letters", async () => {
  await open(`/songs/${app.songIds[0]}`);
  await press(button("Print lyrics"));
  await press(button("Lyrics only"));
  expect(await writing(".print-song-title")).toEqual({ font: "Arial", lineHeight: 1.15, letterSpacing: "normal" });
});
