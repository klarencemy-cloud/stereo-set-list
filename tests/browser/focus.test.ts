import type { HTTPRequest } from "puppeteer-core";
import { expect, it } from "vitest";
import { button, takeTime } from "./chrome";
import { app, hasFocus, open, type Path, page, PHOTO_BUTTON, press, usePhone } from "./coveredPhone";
import { asOwner, changed, fromMenu, gig, GIGS_AND_SONGS, loggedOut, noButtonLosesTheFocus, noSignalFor, openStage, OTHER_PAGES, song } from "./focusPages";
import { insteadLeftOut, pagesLeftOut } from "./pagesWith";

// Chrome takes the focus from a button that is switched off, as most are while something is sent. A person who
// uses the keyboard or a screen reader then loses their place.

usePhone();

const SEND = 'main form [type="submit"]';
const SAYS_WHY = '[role="alert"]';

const pickPhoto = async () => {
  const input = (await page.waitForSelector(PHOTO_BUTTON))!;
  await input.focus();
  await input.uploadFile("public/logo-192.png");
};

it.each<{ what: string; path: Path; before?: () => Promise<void>; sends: () => Promise<void>; focus: string }>([
  {
    what: "a form",
    path: "/",
    before: loggedOut,
    sends: async () => {
      await page.locator('input[type="email"]').fill("somebody@example.com");
      await page.locator('input[type="password"]').fill("made up password");
      await press(SEND);
    },
    focus: SEND,
  },
  {
    what: "a sheet, which stays open",
    path: "/calendar/categories",
    sends: async () => {
      await press(button("Add a category"));
      await page.locator(".action-sheet input").fill("Made Up Category");
      await press(button("Add category"));
    },
    focus: button("Add category"),
  },
  { what: "the HQ's photo", path: "/hq", before: asOwner, sends: pickPhoto, focus: PHOTO_BUTTON },
  {
    what: "removing the HQ's photo",
    path: "/hq",
    before: async () => {
      await asOwner();
      await noSignalFor("PUT", /./);
    },
    sends: () => press(button("Remove photo")),
    focus: button("Remove photo"),
  },
  { what: "a gig's photo", path: () => `/gigs/${app.gigId}`, sends: pickPhoto, focus: PHOTO_BUTTON },
])("once $what couldn't be sent, the focus is back on what sent it", async ({ path, before, sends, focus }) => {
  await before?.();
  await takeTime(page);
  // Wide enough for a gig's photo buttons to stand on the page.
  await page.setViewport({ width: 1280, height: 800 });
  await open(path);
  await sends();
  await page.waitForSelector(SAYS_WHY);
  await page.waitForFunction(() => !document.querySelector(".file-btn.disabled"));
  expect(await hasFocus(focus)).toBe(true);
});

it.each<{ what: string; path: string; opens?: () => Promise<void> }>([
  { what: "Create an HQ", path: "/hq/new" },
  { what: "a new gig", path: "/", opens: () => press(button("New gig")) },
])("in $what, the focus stays with the photo's buttons while one is picked and removed", async ({ path, opens }) => {
  await takeTime(page);
  await open(path);
  await opens?.();
  await pickPhoto();
  await page.waitForSelector(button("Remove photo"));
  expect(await hasFocus(PHOTO_BUTTON), "after picking").toBe(true);
  await press(button("Remove photo"));
  await page.waitForSelector(button("Remove photo"), { hidden: true });
  expect(await hasFocus(PHOTO_BUTTON), "after removing").toBe(true);
});

noButtonLosesTheFocus(OTHER_PAGES);

/** Where nothing has it, after a last change of the page has been drawn. */
const focusIsNowhere = () =>
  page.evaluate(async () => {
    for (let frames = 0; frames < 5; frames++) await new Promise(requestAnimationFrame);
    return document.activeElement === document.body;
  });

it("a button doesn't have the focus back once an empty place on the page was clicked", async () => {
  const sent: HTTPRequest[] = [];
  await page.setRequestInterception(true);
  page.on("request", (request) => void (request.method() === "GET" ? request.continue() : sent.push(request)));
  await open(song);
  await press(button("Transpose up"));
  await page.waitForSelector('[aria-label="Transpose up"]:disabled');
  await expect.poll(focusIsNowhere).toBe(true);
  await page.mouse.click(5, 500);
  await sent[0].respond({ status: 500 });
  await page.waitForSelector('[aria-label="Transpose up"]:enabled');
  expect(await focusIsNowhere()).toBe(true);
  // So Space moves the page, and doesn't press the button again.
  await page.keyboard.press("Space");
  await page.waitForFunction(() => scrollY > 0);
  expect(sent).toHaveLength(1);
});

it("stage's controls stay hidden after a break, where the columns pressed before are off", async () => {
  await changed((path, json) => {
    if (!path.endsWith(gig())) return json;
    const { setlist, ...rest } = JSON.parse(json) as { setlist: object[] };
    return JSON.stringify({ ...rest, setlist: [setlist[0], { type: "break", id: "b1", label: "Made Up Break" }, ...setlist.slice(1)] });
  });
  await page.setViewport({ width: 1280, height: 800 });
  await open(() => `${song()}?gig=${app.gigId}`);
  await openStage();
  await press(button("2 columns"));
  await page.mouse.move(600, 300);
  await page.waitForSelector(".stage-idle");
  const columnsAreOff = () => page.$eval('[aria-label="2 columns"]', (columns) => (columns as HTMLButtonElement).disabled);
  for (let slides = 0; slides < 10 && !(await columnsAreOff()); slides++) {
    await page.keyboard.press("PageDown");
    await focusIsNowhere();
  }
  expect(await columnsAreOff(), "on the break").toBe(true);
  await page.keyboard.press("PageUp");
  await page.waitForSelector('[aria-label="2 columns"]:enabled');
  expect(await focusIsNowhere()).toBe(true);
  expect(await page.$(".stage-idle")).not.toBeNull();
});

it.each<{ what: string; path: Path; opens: () => Promise<unknown>; focus: string }>([
  { what: "a song", path: song, opens: () => press(button("Print lyrics")), focus: button("Print lyrics") },
  { what: "a gig", path: gig, opens: () => fromMenu("Print lyrics"), focus: "::-p-xpath(//h2[starts-with(., 'Setlist')])" },
])("once the lyrics of $what to print are closed, the focus is back on the page", async ({ path, opens, focus }) => {
  await takeTime(page);
  await open(path);
  await opens();
  await (await page.waitForSelector(button("Lyrics only")))!.focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector(".print-editor");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".print-editor", { hidden: true });
  await expect.poll(() => hasFocus(focus)).toBe(true);
});

it("every page with buttons that can be off is among those checked", () => {
  const pages = [...GIGS_AND_SONGS, ...OTHER_PAGES];
  const part = /<button|<\w+Button/;
  expect([...pagesLeftOut(part, pages), ...insteadLeftOut(part, pages)]).toEqual([]);
});
