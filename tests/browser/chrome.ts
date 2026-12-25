import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { HQ_ID, PERSON } from "./server";

/**
 * The Chrome on this computer. `remembersPages`: keeps a page that was left in memory, for Back, as it does for people.
 * Puppeteer turns that off otherwise.
 */
export function openChrome({ remembersPages = false } = {}): Promise<Browser> {
  return puppeteer.launch({
    channel: "chrome",
    ignoreDefaultArgs: remembersPages ? ["--disable-back-forward-cache"] : [],
    args: [
      // Nothing but the test's own server: no fonts, players or anything else from the internet.
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      // GitHub's machines don't always allow Chrome's sandbox. The only site opened is the app's own.
      ...(process.env.CI ? ["--no-sandbox"] : []),
    ],
  });
}

/** A phone of its own, so nothing one test saves on it reaches the next. */
export async function newPhone(browser: Browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  return { context, page };
}

/** Every page opened from now on finds PERSON logged in, with their HQ open. */
export const logIn = (page: Page) =>
  page.evaluateOnNewDocument((id, me) => {
    localStorage.setItem("stereo-set:hq", id);
    localStorage.setItem("stereo-set:me", me);
  }, HQ_ID, JSON.stringify(PERSON));
