import type { Browser, BrowserContext, Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, inject, it } from "vitest";
import { button, logIn, newPhone, openChrome } from "./chrome";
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

it("a printed setlist keeps its own letters", async () => {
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
