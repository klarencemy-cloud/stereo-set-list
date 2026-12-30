import { expect, it } from "vitest";
import { todayISO } from "../../src/app/formatDate";
import { addDays } from "../../src/shared/calendar";
import type { Gig } from "../../src/shared/types";
import { button, setScreen, settled, wordLines } from "./chrome";
import { app, hasFocus, open, page, press, usePhone, wholePhoto } from "./coveredPhone";
import { changed } from "./focusPages";

usePhone();

/** Gigs, with this about the next one. */
async function openWith(next: Partial<Gig>) {
  await changed((path, json) => (path.endsWith("/gigs") ? JSON.stringify((JSON.parse(json) as Gig[]).map((gig) => (gig.id === app.gigId ? { ...gig, ...next } : gig))) : json));
  await open("/");
  await page.waitForSelector(".next-gig.deep");
  await settled(page);
}

const SCREENS = [{ width: 360, height: 740 }, { width: 1280, height: 800 }];

it.each(
  SCREENS.flatMap((screen) =>
    [
      { days: 0, says: ["Today"] },
      { days: 1, says: ["Tomorrow"] },
      { days: 6, says: ["6", "days to go"] },
      { days: 365, says: ["365", "days to go"] },
      { days: 1234, says: ["1234", "days to go"] },
    ].map((gig) => ({ ...screen, ...gig })),
  ),
)("at $width px, a gig $days days away has its words inside its ring", async ({ width, height, days, says }) => {
  await setScreen(page, width, height);
  await openWith({ date: addDays(todayISO(), days) });
  const [lines] = await wordLines(page, ".next-gig .ring");
  expect(lines.map(({ words }) => words)).toEqual(says);
  const ring = await page.$eval(".next-gig .ring", (el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    // The inner side of its line, in the drawing of 438 wide: 184 from the middle.
    return { x: left + width / 2, y: top + height / 2, inside: (width * 184) / 438 };
  });
  // It is narrower above and below its middle, so what counts is how far each corner of a line is from there.
  for (const { words, left, right, top, bottom } of lines) {
    const farthest = Math.hypot(Math.max(ring.x - left, right - ring.x), Math.max(ring.y - top, bottom - ring.y));
    expect(farthest, words).toBeLessThanOrEqual(ring.inside);
  }
});

it.each(SCREENS)("at $width px, the next gig's photo is whole", async ({ width, height }) => {
  await setScreen(page, width, height);
  await openWith({ cover: "wide" });
  const photo = '.next-gig .gig-cover[data-loaded][style*="/covers/wide"]';
  await page.waitForSelector(photo);
  const { top, bottom } = await page.$eval(photo, (el) => el.getBoundingClientRect().toJSON() as DOMRect);
  expect(await wholePhoto(photo)).toEqual({ size: "contain", top, bottom });
  expect(bottom - top).toBeGreaterThanOrEqual(150);
});

it("a press on the next gig's photo opens the gig", async () => {
  await openWith({});
  const { x, y, width, height } = (await (await page.$(".next-gig .gig-cover"))!.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await page.waitForSelector(".gig-page");
  expect(new URL(page.url()).pathname).toBe(`/gigs/${app.gigId}`);
});

it("after Cancel at the end of a new gig, New gig has the focus and is in sight", async () => {
  // So low that the form's end and New gig aren't in sight together.
  await setScreen(page, 390, 500);
  await openWith({});
  // Chrome moves the page along with what is under the form. Not every browser does.
  await page.addStyleTag({ content: "html { overflow-anchor: none; }" });
  await press(button("New gig"));
  await press(button("Cancel"));
  await page.waitForSelector(button("New gig"));
  expect(await hasFocus(button("New gig"))).toBe(true);
  const { top, bar } = await page.$eval(".page-head .btn", (el) => ({ top: el.getBoundingClientRect().top, bar: document.querySelector(".topbar")!.getBoundingClientRect().bottom }));
  expect(top).toBeGreaterThanOrEqual(Math.max(bar, 0));
});
