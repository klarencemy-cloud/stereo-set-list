import puppeteer, { type Browser } from "puppeteer-core";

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
