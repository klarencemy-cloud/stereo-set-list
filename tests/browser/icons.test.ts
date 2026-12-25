import type { Browser } from "puppeteer-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { logIn, newPhone, openChrome } from "./chrome";
import { startApp } from "./server";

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

// Phones and computers differ in how wide the site's font is. Space between the letters stands in for a wide one.
it.each([
  [360, "this computer's font", "normal"],
  [375, "this computer's font", "normal"],
  [360, "a wide font", "3px"],
  [375, "a wide font", "3px"],
])("a gig's buttons hold their icons and words on a phone %i px wide, in %s", async (width, _font, letterSpacing) => {
  const { context, page } = await newPhone(browser);
  try {
    await page.setViewport({ width, height: 667, isMobile: true, hasTouch: true });
    await logIn(page);
    await page.goto(`${app.url}/gigs/${app.gigId}`);
    await page.waitForSelector(".setlist-row");
    await page.addStyleTag({ content: `.btn { letter-spacing: ${letterSpacing}; }` });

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
