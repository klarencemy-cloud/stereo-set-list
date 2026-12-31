import type { ElementHandle } from "puppeteer-core";
import { expect, it } from "vitest";
import { COULD_NOT_READ_PHOTO } from "../../src/shared/types";
import { answerPlaylist, button, PHOTO_BUTTON, pickPhoto, setScreen, settled, typeNewGigPlaylist } from "./chrome";
import { badButtons, failsInSight, hasFocus, inSight, look, open, page, press, sideways, staysUnderTheFinger, usePhone } from "./coveredPhone";
import { UNBROKEN_NAME } from "./server";

usePhone();

const SCREENS = [{ width: 360, height: 640 }, { width: 844, height: 390 }, { width: 1280, height: 440 }];
const NAME = ".new-gig .input";
const DATE = '.new-gig [type="date"]';

it.each(SCREENS)("at $width x $height, what keeps a gig with a long playlist from being created is in sight with the buttons, also the second time, and Create gig stays where it is when pressed again", async ({ width, height }) => {
  await setScreen(page, width, height);
  await answerPlaylist(page, 100);
  await open("/");
  await typeNewGigPlaylist(page);
  await press(button("Load"));
  await page.waitForSelector(".playlist-import > .list .playlist-row");
  const says = () => page.$$eval('.new-gig [role="alert"]', (notes) => notes.map((note) => note.textContent));
  const fails = () => failsInSight({ within: ".new-gig", buttons: ".gig-fields > .row .btn", things: 3 });
  await fails();
  expect(await says()).toEqual(["Enter a name and a date."]);

  // From further down too, with the buttons right under the top bar: the message is above them.
  await page.$eval(".gig-fields > .row", (row) => scrollBy({ top: row.getBoundingClientRect().top - document.querySelector(".topbar")!.getBoundingClientRect().bottom - 2, behavior: "instant" }));
  await page.$eval('.new-gig [type="submit"]', (submit) => (submit as HTMLElement).click());
  await settled(page);
  expect(await inSight('.gig-fields > :is([role="alert"], .row)')).toEqual([true, true]);

  await page.locator(NAME).fill("Another Made Up Gig");
  // Day and month alike, whichever this Chrome has first.
  await page.type(DATE, "01012001");
  await fails();
  expect(await says()).toEqual(["The date can't be in the past."]);

  // Typing goes on in the year until the box is left.
  await page.$eval(DATE, (box) => (box as HTMLElement).blur());
  await page.type(DATE, "01012099");
  await page.setOfflineMode(true);
  await fails();
  expect(await says()).toEqual(["You need a connection to create a gig."]);
  await page.setOfflineMode(false);
  await staysUnderTheFinger('.new-gig [type="submit"]', "You need a connection to create a gig.");
});

// Only where the screen is this low can the message be out of sight.
it.each([{ width: 568, height: 320 }, { width: 1280, height: 440 }])("at $width x $height, a photo that can't be read is said in sight, also the second time", async ({ width, height }) => {
  await setScreen(page, width, height);
  await open("/");
  await press(button("New gig"));
  for (const time of ["first", "second"]) {
    // Add photo at the bottom of the screen, where the message under it would be out of sight.
    const input = (await page.waitForSelector(PHOTO_BUTTON)) as ElementHandle<HTMLInputElement>;
    await input.evaluate((el) => {
      const room = document.querySelector(".bottom-nav")!.getBoundingClientRect();
      const end = room.height && room.top > innerHeight / 2 ? room.top : innerHeight;
      scrollBy({ top: el.getBoundingClientRect().bottom - end, behavior: "instant" });
    });
    await input.uploadFile("package.json");
    await page.waitForFunction((words) => document.querySelector(".new-gig-photo [role='alert']")?.textContent === words, {}, COULD_NOT_READ_PHOTO);
    await page.waitForSelector(`${PHOTO_BUTTON}:not(:disabled)`);
    await settled(page);
    expect(await inSight('.new-gig [role="alert"]'), time).toEqual([true]);
  }
});

it("after Cancel the form is gone from the page and the focus is on New gig; opened again it has everything still in it, with its wheel closed", async () => {
  await setScreen(page, 1280, 800);
  await answerPlaylist(page, 3);
  await open("/");
  await typeNewGigPlaylist(page);
  await press(button("Load"));
  await press(".playlist-import > .list .playlist-row");
  await press(".time-field");
  await page.waitForSelector(".time-wheel");
  const link = '.new-gig [type="url"]';
  const holds = () => page.$$eval(`.new-gig .time-field, ${link}, .playlist-row input`, (parts) => parts.map((el) => (el instanceof HTMLInputElement ? (el.type === "checkbox" ? el.checked : el.value) : el.textContent)));
  const before = await holds();
  expect(before).toEqual(["19:00", expect.stringContaining("spotify"), false, true, true]);
  await press(".gig-fields > .row .btn:not(.primary)");
  await page.waitForFunction(() => !document.querySelector(".new-gig")!.checkVisibility());
  expect(await page.$eval(button("New gig"), (el) => el === document.activeElement)).toBe(true);
  await press(button("New gig"));
  await page.waitForFunction(() => document.querySelector(".new-gig")!.checkVisibility());
  await settled(page);
  expect(await hasFocus(NAME)).toBe(true);
  expect(await holds()).toEqual(before);
  expect(await page.$(".time-wheel")).toBeNull();
});

it.each([
  { width: 360, height: 640 },
  { width: 500, height: 800 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 899, height: 800 },
  { width: 900, height: 800 },
  { width: 1280, height: 800 },
])("at $width x $height, with a photo, an open wheel and a long name and place, everything has its room in the form", async ({ width, height }) => {
  await setScreen(page, width, height);
  await open("/");
  await press(button("New gig"));
  await page.locator(NAME).fill(UNBROKEN_NAME);
  await page.locator('.new-gig [maxlength="200"]').fill(UNBROKEN_NAME);
  await pickPhoto(page);
  await page.waitForSelector(button("Remove photo"));
  await press(".time-field");
  await page.waitForSelector(".time-wheel");
  expect((await look(".new-gig")).problems).toEqual([]);
  expect(await sideways()).toBe(0);
  expect(await badButtons(".new-gig")).toEqual([]);
  const outside = await page.$eval(".new-gig", (form) => {
    const { left, right } = form.getBoundingClientRect();
    return [...form.querySelectorAll("*")].filter((el) => { const its = el.getBoundingClientRect(); return its.width > 0 && (its.left < left || its.right > right); }).map((el) => el.className || el.tagName);
  });
  expect(outside).toEqual([]);
});

it.each([900, 1280])("at %i px wide the boxes stand in two columns, the open wheel under its own, and the playlist part, also with the track list to paste, across both", async (width) => {
  await setScreen(page, width, 800);
  await open("/");
  await press(button("New gig"));
  await press(".time-field");
  await press(button("Import Playlist"));
  await press(button("Paste track list"));
  await page.waitForSelector(".new-gig textarea");
  const places = await page.evaluate(() => {
    const at = (part: string) => document.querySelector(`.new-gig ${part}`)!.getBoundingClientRect();
    const [name, date, time, location, wheel, playlist, row] = [".input", '[type="date"]', ".time-field", '[maxlength="200"]', ".time-wheel", ".playlist-import", ".gig-fields > .row"].map(at);
    const column = ({ left, right }: DOMRect) => [Math.round(left), Math.round(right)];
    return { left: [name, time, wheel].map(column), right: [date, location].map(column), beside: [name.top - date.top, time.top - location.top].map(Math.round), both: [playlist, row].map(column) };
  });
  const [[start, middle]] = places.left;
  const [[next, end]] = places.right;
  expect(next).toBeGreaterThan(middle);
  expect(places).toEqual({ left: Array(3).fill([start, middle]), right: Array(2).fill([next, end]), beside: [0, 0], both: Array(2).fill([start, end]) });
});

it("the wheel sets the start time by finger, by mouse and by keyboard", async () => {
  // Not setScreen: with isMobile changed the page loads again. This Chrome takes fingers and a mouse.
  await page.setViewport({ width: 1280, height: 800, hasTouch: true });
  await open("/");
  await press(button("New gig"));
  const time = (words: string) => page.waitForSelector(button(`Start time: ${words}`), { timeout: 5_000 });
  await time("Not set");
  await press(".time-field");
  await time("19:00");
  await settled(page);
  const [hour, minutes] = (await page.$$(".time-column"))!;
  const middle = async (column: ElementHandle) => {
    const { x, y, width, height } = (await column.boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };

  /** Once `column` has stood still for longer than it waits before it goes back to the middle one of its copies. */
  const rests = (column: ElementHandle) =>
    column.evaluate(async (el) => {
      for (let was = -1, still = 0; still < 20; was = el.scrollTop) {
        await new Promise(requestAnimationFrame);
        still = el.scrollTop === was ? still + 1 : 0;
      }
    });

  // A row is 40 px high, and how far a finger throws it is the browser's.
  const { x, y } = await middle(hour);
  await page.touchscreen.touchStart(x, y);
  for (let moved = 10; moved <= 90; moved += 10) await page.touchscreen.touchMove(x, y - moved);
  await page.touchscreen.touchEnd();
  await rests(hour);
  const rolled = Number(await hour.evaluate((el) => el.getAttribute("aria-valuenow")));
  expect(rolled).not.toBe(19);
  await time(`${rolled}:00`);

  const at = await middle(minutes);
  // The number under the one in the middle, then the mouse's wheel by one more.
  await page.mouse.click(at.x, at.y + 40);
  await time(`${rolled}:05`);
  await rests(minutes);
  await page.mouse.wheel({ deltaY: 40 });
  await time(`${rolled}:10`);

  await hour.focus();
  await page.keyboard.type("18");
  await page.keyboard.press("ArrowUp");
  await time("17:10");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".time-wheel"));
  expect(await hasFocus(".time-field")).toBe(true);
  await time("17:10");
});
