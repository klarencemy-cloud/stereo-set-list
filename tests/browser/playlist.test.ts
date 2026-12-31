import { beforeEach, expect, it } from "vitest";
import { answerPlaylist, answers, button, holdAddress, setScreen, settled, typeNewGigPlaylist, wordLines } from "./chrome";
import { badButtons, hasFocus, inSight, open, page, press, pressInSafari, sideways, usePhone } from "./coveredPhone";
import { HQ_ID } from "./server";

usePhone();
const PHONE = { width: 360, height: 740 };
beforeEach(() => setScreen(page, PHONE.width, PHONE.height));

const COMPUTER = { width: 1280, height: 800 };
const LINK_BOX = ".import-row .input";
const LOAD = ".import-row .btn";
const HEAD = ".playlist-import > .playlist-head";
const ROWS = ".playlist-import > .list .playlist-row";
// Longer than a row on a computer.
const UNBROKEN = "MadeUpWordsWithoutAnySpaceInThemWhichGoOnAndOn".repeat(5);

/** Every address a change is sent to from now on. */
function sent() {
  const addresses: string[] = [];
  page.on("request", (request) => void (request.method() !== "GET" && addresses.push(new URL(request.url()).pathname)));
  return addresses;
}

async function newGigWithDetails() {
  await open("/");
  await typeNewGigPlaylist(page);
  await page.locator(".new-gig .input").fill("Another Made Up Gig");
  // Day and month alike, whichever this Chrome has first.
  await page.type('.new-gig [type="date"]', "01012099");
}

it("Enter in the link box loads the playlist, and never creates the gig", async () => {
  const addresses = sent();
  await newGigWithDetails();
  await page.focus(LINK_BOX);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".playlist-import .note.bad");
  expect(addresses).toEqual(["/api/playlist"]);
  expect(await hasFocus(LINK_BOX)).toBe(true);

  await page.$eval(LINK_BOX, (box) => (box as HTMLInputElement).select());
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await settled(page);
  expect(addresses).toEqual(["/api/playlist"]);
  expect(await page.$(".new-gig")).not.toBeNull();
});

it.each([
  { on: "a computer", screen: COMPUTER, at: LINK_BOX },
  // The box would open the keyboard there.
  { on: "a phone", screen: PHONE, at: ".new-gig" },
])("on $on, Import Playlist in a new gig brings the link box into sight, with the focus on $at", async ({ screen, at }) => {
  await setScreen(page, screen.width, screen.height);
  await open("/");
  await press(button("New gig"));
  // The button at the screen's very edge: what takes its place is taller.
  const opener = await page.locator(button("Import Playlist")).waitHandle();
  const { width, height } = await opener.evaluate((el) => ({ width: innerWidth, height: Math.ceil(el.getBoundingClientRect().bottom + scrollY) }));
  await setScreen(page, width, height);
  await page.evaluate(() => scrollTo(0, 0));
  await opener.evaluate((el) => {
    // Focusing it may not scroll: that alone would bring what takes its place into sight.
    (el as HTMLElement).focus({ preventScroll: true });
    (el as HTMLElement).click();
  });
  await page.waitForSelector(LINK_BOX);
  await settled(page);
  expect(await hasFocus(at)).toBe(true);
  expect(await page.$eval(LINK_BOX, (box) => box.getBoundingClientRect().bottom - innerHeight)).toBeLessThanOrEqual(0);
});

it.each([
  { width: 390, height: 664 },
  { width: 390, height: 500 },
  { width: 844, height: 390 },
])("pressed in Safari at the end of a screen of $width x $height px, Import Playlist in a new gig brings the link box into sight", async ({ width, height }) => {
  await setScreen(page, width, height);
  await open("/");
  await press(button("New gig"));
  await page.$eval(button("Import Playlist"), (opener) => opener.scrollIntoView({ block: "end" }));
  await pressInSafari(button("Import Playlist"));
  await page.waitForSelector(LINK_BOX);
  await settled(page);
  expect(await hasFocus(".new-gig")).toBe(true);
  expect(await inSight(LINK_BOX)).toEqual([true]);
});

it.each([PHONE, COMPUTER])("at $width px, Paste track list puts the focus in the box it brings", async ({ width, height }) => {
  await setScreen(page, width, height);
  await open("/");
  await press(button("New gig"));
  await press(button("Import Playlist"));
  await press(button("Paste track list"));
  expect(await hasFocus(".playlist-import textarea")).toBe(true);
});

it.each([PHONE, COMPUTER])("at $width px, the longest words stay in their place", async ({ width, height }) => {
  await setScreen(page, width, height);
  await answerPlaylist(page, 0, { name: UNBROKEN, cover: `/api/hq/${HQ_ID}/covers/wide`, truncated: true, tracks: [{ title: UNBROKEN, artist: UNBROKEN }, { title: "Another Made Up Song", artist: "" }] });
  await open("/");
  await typeNewGigPlaylist(page);
  await press(button("Load"));
  await page.waitForSelector(ROWS);
  await settled(page);
  expect(await sideways()).toBe(0);
  expect(await badButtons(".playlist-import")).toEqual([]);
  const side = (part: string, side: "left" | "right") => page.$eval(part, (el, side) => el.getBoundingClientRect()[side], side);
  const places = [
    { part: `${HEAD} .grow`, from: await side(`${HEAD} .gig-cover`, "right"), to: await side(HEAD, "right") },
    { part: `${ROWS} .grow`, from: await side(`${ROWS} input`, "right"), to: await side(`${ROWS} .badge`, "left") },
    { part: `${ROWS} .badge`, from: await side(`${ROWS} .grow`, "right"), to: await side(ROWS, "right") },
  ];
  for (const { part, from, to } of places) {
    const [lines] = await wordLines(page, part);
    expect(lines.length, part).toBeGreaterThan(0);
    for (const { left, right } of lines) {
      expect(left, part).toBeGreaterThanOrEqual(from);
      expect(right, part).toBeLessThanOrEqual(to);
    }
  }
});

it("a playlist of a hundred songs is a list of its own height, to go through with the page", async () => {
  await answerPlaylist(page, 100);
  await open("/");
  await typeNewGigPlaylist(page);
  await press(button("Load"));
  await page.waitForSelector(ROWS);
  expect(await page.$$eval(ROWS, (rows) => rows.length)).toBe(100);
  expect(await page.$eval(".playlist-import .list", (list) => list.scrollHeight - list.clientHeight)).toBe(0);
});

it.each([PHONE, COMPUTER])("at $width px, nothing jumps when a playlist with just a name arrives, and Load stays as wide and keeps the focus", async ({ width, height }) => {
  await setScreen(page, width, height);
  await answerPlaylist(page, 6);
  const come = await holdAddress(page, "/playlist");
  await open("/");
  await typeNewGigPlaylist(page);
  const placesOf = (part: string) => page.$$eval(part, (parts) => parts.map((el) => el.getBoundingClientRect()).map(({ left, top, width, height }) => ({ left, top, width, height })));
  const load = await placesOf(LOAD);
  await press(button("Load"));
  await page.waitForSelector(".playlist-import .skeleton .playlist-row", { visible: true });
  await settled(page);
  expect(await page.$eval(LOAD, (el) => el.textContent)).toBe("Loading...");
  expect(await placesOf(LOAD)).toEqual(load);
  const parts = async (within: string) => ({
    head: await placesOf(`${within} > .playlist-head`),
    rows: await placesOf(`${within} > .list .playlist-row`),
    boxes: await placesOf(`${within} > .list .playlist-row > :first-child`),
    words: (await placesOf(`${within} > .list .playlist-row > :nth-child(2)`)).map(({ left }) => left),
  });
  const shapes = await parts(".playlist-import > .skeleton");
  await come();
  await page.waitForSelector(ROWS);
  await settled(page);
  expect(await parts(".playlist-import")).toEqual(shapes);
  expect(await hasFocus(LOAD)).toBe(true);
});

it("what went wrong is brought into sight, also a second time", async () => {
  // So low that the box to paste in, under it, would fill the screen.
  await setScreen(page, 360, 400);
  await answers(page, "/playlist");
  await open("/");
  await typeNewGigPlaylist(page);
  for (const time of ["first", "second"]) {
    await page.focus(LINK_BOX);
    await page.evaluate(() => scrollTo(0, 0));
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => {
      const note = document.querySelector(".playlist-import .note.bad")?.getBoundingClientRect();
      return note && note.top >= 0 && note.bottom <= innerHeight;
    }, { timeout: 5_000 }).catch(() => expect.fail(`out of sight the ${time} time`));
  }
});
