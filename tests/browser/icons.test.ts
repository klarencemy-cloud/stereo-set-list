import type { Browser } from "puppeteer-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openChrome } from "./chrome";
import { HQ_ID, PERSON, startApp } from "./server";

// A button's words can't wrap, so where there is no room for them its icon was squashed instead. The service worker
// stays on here, unlike in nothingCovered: without one the gig page has no Save for offline.

let app: Awaited<ReturnType<typeof startApp>>;
let browser: Browser;

beforeAll(async () => {
  app = await startApp();
  browser = await openChrome();
});
afterAll(async () => {
  await browser?.close();
  app?.stop();
});

it.each([360, 375])("the icons in a gig's buttons keep their size on a phone %i px wide", async (width) => {
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.setViewport({ width, height: 667, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument((id, me) => {
      localStorage.setItem("stereo-set:hq", id);
      localStorage.setItem("stereo-set:me", me);
    }, HQ_ID, JSON.stringify(PERSON));
    await page.goto(`${app.url}/gigs/${app.gigId}`);
    await page.waitForSelector(".setlist-row");

    const icons = await page.$$eval(".btn .icon", (all) =>
      all
        .filter((icon) => icon.checkVisibility())
        .map((icon) => {
          const btn = icon.closest(".btn")!;
          const content = document.createRange();
          content.selectNodeContents(btn);
          const inside = content.getBoundingClientRect();
          const box = btn.getBoundingClientRect();
          return {
            button: btn.textContent,
            drawn: Math.round(icon.getBoundingClientRect().width * 10) / 10,
            meant: Number(icon.getAttribute("width")),
            spills: inside.left < box.left || inside.right > box.right,
          };
        }),
    );
    // So this can't pass by finding no icons.
    expect(icons.map((icon) => icon.button)).toContain("Save for offline");
    expect(icons.filter((icon) => icon.drawn !== icon.meant || icon.spills)).toEqual([]);
  } finally {
    await context.close();
  }
});
