import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { inject } from "vitest";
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

/** Whether the phone asks for less movement. Setting one thing resets the others, so its look is set again with it. */
export const setMotion = (page: Page, motion: "no-preference" | "reduce") =>
  page.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: inject("look") },
    { name: "prefers-reduced-motion", value: motion },
  ]);

/** Every page opened from now on finds PERSON logged in, with their HQ open. */
export const logIn = (page: Page) =>
  page.evaluateOnNewDocument((id, me) => {
    localStorage.setItem("stereo-set:hq", id);
    localStorage.setItem("stereo-set:me", me);
  }, HQ_ID, JSON.stringify(PERSON));

/** Finds a button by the name a screen reader says. */
export const button = (name: string) => `::-p-aria([name="${name}"][role="button"])`;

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

/** Waits until nothing on the page has moved for a few frames: sizes are measured and used after things are drawn. */
export const settled = (page: Page) =>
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
