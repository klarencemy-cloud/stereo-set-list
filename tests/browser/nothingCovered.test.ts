import puppeteer, { type Browser, type BrowserContext, type Page } from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findCovered } from "./covered";
import { startApp } from "./server";

// The other tests run in a pretend browser that lays nothing out, so they can't see one thing lying over another. This
// opens the built app in the Chrome on this computer. It has happened three times: the next song's title over the Speed
// button, the Now playing card over a page's last line, and the stage controls over the bottom lines with Notes on.

const SCREENS = [
  { screen: "phone upright", width: 375, height: 667 },
  { screen: "phone sideways", width: 667, height: 375 },
  { screen: "tablet", width: 820, height: 1180 },
  { screen: "computer", width: 1280, height: 800 },
];

let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;
let context: BrowserContext;
let page: Page;

beforeAll(async () => {
  app = await startApp();
  browser = await puppeteer.launch({
    channel: "chrome",
    args: [
      // Nothing but the test's own server: no fonts, players or anything else from the internet.
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      // GitHub's machines don't always allow Chrome's sandbox. The only site opened is the app's own.
      ...(process.env.CI ? ["--no-sandbox"] : []),
    ],
  });
});
afterAll(async () => {
  await browser?.close();
  app?.stop();
});
// A context of its own, so nothing one test saves on "the phone" reaches the next.
beforeEach(async () => {
  context = await browser.createBrowserContext();
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  // The same on every computer, whatever its own setting.
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  // No offline copies: every page comes from this run's build.
  await page.evaluateOnNewDocument(() => void Reflect.deleteProperty(Navigator.prototype, "serviceWorker"));
});
afterEach(() => context.close());

const open = (path: string) => page.goto(app.url + path);
/** Presses the first thing matching, as a person would, once it is there. */
const press = (selector: string) => page.locator(selector).click();
const button = (name: string) => `::-p-aria([name="${name}"][role="button"])`;

/** Waits until nothing on the page has moved for a few frames: sizes are measured and used after things are drawn. */
const settled = () =>
  page.evaluate(async () => {
    const places = () => JSON.stringify([...document.querySelectorAll("body *")].map((e) => Object.values(e.getBoundingClientRect().toJSON())));
    let last = "";
    for (let still = 0, frames = 0; still < 10; frames++) {
      if (frames > 300) throw new Error("the page keeps moving");
      await new Promise(requestAnimationFrame);
      const now = places();
      still = now === last && document.getAnimations().length === 0 ? still + 1 : 0;
      last = now;
    }
  });

async function look() {
  await settled();
  return page.evaluate(findCovered);
}

async function openGigSong() {
  await press(`.next-gig-actions a[href="/gigs/${app.gigId}"]`);
  await press(`.setlist-row[href="/songs/${app.songIds[0]}?gig=${app.gigId}"]`);
  await page.waitForSelector(".song-bar .bar-next-title");
}

async function playRecording() {
  await open("/tracks");
  await press(button("Play Made Up Recording 1"));
  await page.waitForSelector(".now-playing");
}

describe.each(SCREENS)("on a $screen ($width x $height), nothing lies over", ({ width, height }) => {
  beforeEach(() => page.setViewport({ width, height, isMobile: true, hasTouch: true }));

  it("a song", async () => {
    await open(`/songs/${app.songIds[0]}`);
    await page.waitForSelector(".sheet-line");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Autoscroll", "Stage", "Made up words for line number 24"]));
  });

  it("a gig's song, with the bar for the songs around it", async () => {
    await open("/");
    await openGigSong();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Autoscroll", "Speed: 1", "Made up words for line number 24"]));
  });

  it("Original Songs, while a recording plays", async () => {
    await playRecording();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Play Made Up Recording 8", "Mute"]));
  });

  it("a gig's song, while a recording plays", async () => {
    await playRecording();
    await press('nav a[href="/"]');
    await openGigSong();
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Mute", "Speed: 1", "Made up words for line number 24"]));
  });

  it("stage's lines, with Notes on", async () => {
    await open(`/songs/${app.songIds[0]}`);
    await press(button("Stage"));
    await press(button("Notes"));
    await page.waitForSelector(".stage-note-panel");
    const { checked, problems } = await look();
    expect(problems).toEqual([]);
    expect(checked).toEqual(expect.arrayContaining(["Notes", "Made up words for line number 1"]));
  });
});

// So the checks above can't pass just because something isn't noticed.
const LAYER = "position: absolute; inset: 0;";
it.each([
  { what: "an empty box that takes the taps", css: `.in-the-way { ${LAYER} }`, by: '<div class="in-the-way">' },
  { what: "a solid black box that lets taps through", css: `.in-the-way { ${LAYER} background: #000; pointer-events: none; }`, by: '<div class="in-the-way">' },
  { what: "words that let taps through", words: "In the way", css: `.in-the-way { ${LAYER} pointer-events: none; }`, by: "In the way" },
  { what: "an empty ::after that takes the taps", css: `.tool-row::after { content: ""; ${LAYER} }`, by: "Song tools (its ::before or ::after)" },
  { what: "a coloured ::before that lets taps through", css: `.tool-row::before { content: ""; ${LAYER} z-index: 1; background: red; pointer-events: none; }`, by: "Song tools (its ::before or ::after)" },
])("notices $what over a button", async ({ words = "", css, by }) => {
  await page.setViewport({ width: 375, height: 667 });
  await open(`/songs/${app.songIds[0]}`);
  await page.waitForSelector(".sheet-line");
  await page.addStyleTag({ content: `.tool-row { position: relative; } ${css}` });
  await page.evaluate((words) => {
    const box = document.createElement("div");
    box.className = "in-the-way";
    box.textContent = words;
    document.querySelector(".tool-row")!.append(box);
  }, words);
  expect((await look()).problems).toContain(`"Autoscroll" is covered by "${by}"`);
});
