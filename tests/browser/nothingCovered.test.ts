import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ElementHandle, Target } from "puppeteer-core";
import { answers, blockCopying, button, pressSongTool, createHqWithoutItsPhoto, dropFile, gone, logIn, loseSignal, neverSends, openRehearsal, openToday, PHOTO_BUTTON, pickPhoto, pickRecording, row, setMotion, setScreen, settled, takeTime, wordLines } from "./chrome";
import { app, badButtons, barStays, editSetlist, failsInSight, goTo, hasFocus, hiddenFromKeyboard, inSight, LAST_RECORDING, LONG_NAME, look, open, openGigSong, openList, page, type Path, playRecording, press, recordingsShown, sayOnCalendar, sideways, SWITCHER, usePhone, wholePhoto } from "./coveredPhone";
import { COULD_NOT_READ_PHOTO } from "../../src/shared/types";
import { INVITE_CODE, PERSON, UNBROKEN_NAME, deletedPerson, personWithHq } from "./server";

// The other tests run in a pretend browser that lays nothing out, so they can't see one thing lying over another. This
// opens the built app in the Chrome on this computer. It has happened three times: the next song's title over the Speed
// button, the Now playing card over a page's last line, and the stage controls over the bottom lines with Notes on.
// What is looked at on every screen size is in nothingLiesOver.ts; here is the rest.

usePhone();

const SIDEWAYS = { where: "a small phone held sideways", width: 568, height: 320 };
const LOW_WINDOW = { where: "a low window on a computer", width: 1280, height: 400 };

it.each<{ what: string; where: string; width: number; height: number; path: Path; opens: () => Promise<void>; sheet: string }>([
  ...[SIDEWAYS, LOW_WINDOW].flatMap((screen) => [
    { what: "a day", ...screen, path: "/calendar", opens: () => openToday(page), sheet: ".calendar-sheet" },
    { what: "Listen", ...screen, path: () => `/songs/${app.songIds[1]}`, opens: () => pressSongTool(page, "Listen"), sheet: ".listen-sheet" },
    { what: "Switch HQ", ...screen, path: "/", opens: () => press(SWITCHER), sheet: ".hq-list" },
  ]),
  // On a computer More isn't a sheet.
  { what: "More", ...SIDEWAYS, path: () => `/gigs/${app.gigId}`, opens: () => press(button("More actions")), sheet: ".gig-actions" },
])("$what, too long for $where, moves inside itself, and the page behind it stays", async ({ width, height, path, opens, sheet }) => {
  app.answerMe({ ...PERSON, hqs: [...PERSON.hqs, ...Array.from({ length: 12 }, (_, i) => ({ ...PERSON.hqs[0], id: `hq-${i}`, name: `Made Up Band ${i}` }))] });
  await page.setViewport({ width, height });
  await open(path);
  await opens();
  await page.waitForSelector(sheet);
  await settled(page);
  const before = await page.evaluate(() => scrollY);
  const lastButtonShows = () =>
    page.$eval(sheet, (el) => {
      const { bottom } = [...el.querySelectorAll("a, button")].pop()!.getBoundingClientRect();
      return bottom <= el.getBoundingClientRect().bottom;
    });
  expect(await lastButtonShows()).toBe(false);
  const middle = await page.$eval(sheet, (el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  });
  await page.mouse.move(middle.x, middle.y);
  // Twice: once at its end, it doesn't pass the rest on to the page.
  for (let turn = 0; turn < 2; turn++) {
    await page.mouse.wheel({ deltaY: 2000 });
    await settled(page);
  }
  expect(await lastButtonShows()).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

describe("opening a sheet", () => {
  /** The calendar on a phone that is set to `motion`, whatever this computer itself is set to. */
  async function openCalendar(motion: "no-preference" | "reduce") {
    await setMotion(page, motion);
    await page.setViewport({ width: 375, height: 667 });
    await open("/calendar");
    // Each time the sheet gets fainter than it was, it starts sliding in.
    await page.evaluate(() => {
      let [was, count] = [1, 0];
      const watch = () => {
        const sheet = document.querySelector(".bottom-sheet");
        const now = sheet ? Number(getComputedStyle(sheet).opacity) : 1;
        if (now < was) count++;
        document.body.dataset.slides = `${count}`;
        was = now;
        requestAnimationFrame(watch);
      };
      watch();
    });
  }
  const slides = () => page.evaluate(() => document.body.dataset.slides);

  it("slides it in once, also when it leads to another", async () => {
    await openCalendar("no-preference");
    await openToday(page);
    await settled(page);
    expect(await slides()).toBe("1");
    await press(button("Close"));
    await gone(page, ".bottom-sheet");
    await settled(page);
    await openRehearsal(page);
    await press(button("Delete"));
    await page.waitForSelector("::-p-text(This cannot be undone)");
    await settled(page);
    expect(await slides()).toBe("2");
  });

  it("doesn't slide it on a phone that is set to reduce motion", async () => {
    await openCalendar("reduce");
    await openToday(page);
    await page.waitForSelector(".bottom-sheet");
    await settled(page);
    expect(await slides()).toBe("0");
  });
});

it("a long HQ name leaves the whole top bar on the narrowest phone", async () => {
  await page.setViewport({ width: 320, height: 568, isMobile: true, hasTouch: true });
  await open("/");
  const right = await (await page.waitForSelector(".account-link"))!.evaluate((link) => link.getBoundingClientRect().right);
  // The room the bar keeps at its sides.
  const SIDE = 14;
  expect(right).toBeLessThanOrEqual(320 - SIDE);
  expect(await sideways()).toBe(0);
});

const box = (selector: string) => page.$eval(selector, (el) => el.getBoundingClientRect().toJSON() as DOMRect);

describe("the frame of the site", () => {
  const menuWords = () => page.$$eval('nav[aria-label="Main"] a', (links) => links.map((link) => (link as HTMLElement).innerText.trim()));

  it("has the menu at the bottom up to 899 px wide, and in the top bar from 900 px", async () => {
    await page.setViewport({ width: 899, height: 700 });
    await open("/songs");
    await page.waitForSelector('nav[aria-label="Main"]');
    expect((await box('nav[aria-label="Main"]')).bottom).toBe(700);
    expect(await menuWords()).toEqual(["Gigs", "Calendar", "Songs", "Originals", "Tools"]);

    await page.setViewport({ width: 900, height: 700 });
    await settled(page);
    const [bar, menu] = [await box(".topbar"), await box('nav[aria-label="Main"]')];
    expect([menu.top >= bar.top, menu.bottom <= bar.bottom]).toEqual([true, true]);
    expect(await menuWords()).toEqual(["Gigs", "Calendar", "Songs", "Original Songs", "Tools"]);
    expect(await sideways()).toBe(0);
    // Each on one line, beside an HQ's name that is too long.
    expect(await badButtons(".topbar")).toEqual([]);
    expect(await page.$$eval('nav[aria-label="Main"] a', (links) => links.filter((link) => link.getBoundingClientRect().height > 45).length)).toBe(0);
  });

  it.each([375, 1280])("stays in sight at the top as the page moves (%d px)", async (width) => {
    await page.setViewport({ width, height: 600 });
    await open("/tracks");
    await page.waitForSelector(LAST_RECORDING);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    expect((await box(".topbar")).top).toBe(0);
  });

  it("scrolls away on a phone on its side, which has no room for it", async () => {
    await page.setViewport({ width: 667, height: 375 });
    await open("/tracks");
    await page.waitForSelector(LAST_RECORDING);
    await page.evaluate(() => window.scrollTo(0, 200));
    expect((await box(".topbar")).top).toBe(-200);
  });

  it("draws the line around what the keyboard is at in the menu within a phone's screen", async () => {
    await page.setViewport({ width: 375, height: 667 });
    await open("/");
    await page.waitForSelector(".bottom-nav a");
    await page.focus(".bottom-nav a");
    // Back and forth, so it is the keyboard that got there.
    await page.keyboard.press("Tab");
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    const line = await page.evaluate(() => {
      const at = document.activeElement!;
      const { left, bottom } = at.getBoundingClientRect();
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(at);
      const out = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      return { at: at.textContent, drawn: outlineStyle !== "none", inside: left - out >= 0 && bottom + out <= innerHeight };
    });
    expect(line).toEqual({ at: "Gigs", drawn: true, inside: true });
  });

  it("leaves no room for a menu on a page without one", async () => {
    await page.setViewport({ width: 375, height: 667 });
    app.answerMe(null);
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await open("/tools");
    await page.waitForSelector(".tools-sign-up");
    expect(await page.$(".bottom-nav")).toBeNull();
    expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe("4px");
  });

  it.each<{ what: string; path: Path; shows: string; lost?: true; opens?: () => Promise<unknown>; width?: number; height?: number }>([
    { what: "Original Songs", path: "/tracks", shows: LAST_RECORDING },
    { what: "Original Songs, playing", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, height: 667 },
    { what: "a gig's song", path: "/", shows: ".next-gig-actions a", opens: openGigSong },
    { what: "Original Songs, access lost", path: "/tracks", shows: ".access-bar", lost: true, opens: recordingsShown, width: 320 },
    { what: "Original Songs, access lost, on a computer", path: "/tracks", shows: ".access-bar", lost: true, opens: recordingsShown, width: 900 },
    { what: "Original Songs, playing, on a computer", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, width: 1280 },
    { what: "Original Songs, playing, on a phone on its side", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, width: 667, height: 375 },
    { what: "Original Songs, playing, in a low window", path: "/tracks", shows: LAST_RECORDING, opens: playRecording, width: 1280, height: 440 },
    { what: "Original Songs, access lost, on a phone on its side", path: "/tracks", shows: ".access-bar", lost: true, opens: recordingsShown, width: 667, height: 375 },
    { what: "the calendar's list, on a computer", path: "/calendar", shows: button("List"), opens: openList, width: 900 },
    { what: "the calendar's month", path: "/calendar", shows: ".cal-month button.cal-day" },
    { what: "the calendar's list", path: "/calendar", shows: button("List"), opens: openList },
  ])("doesn't cover what the keyboard moves to ($what)", async ({ path, shows, lost, opens, width = 375, height = 600 }) => {
    await page.setViewport({ width, height });
    if (lost) {
      app.answerMe(personWithHq({ name: UNBROKEN_NAME }));
      await open(path);
      await page.waitForSelector(".hq-button");
      app.answerMe({ ...PERSON, hqs: [] });
    }
    await open(path);
    await page.waitForSelector(shows);
    await opens?.();
    await settled(page);
    expect(await hiddenFromKeyboard()).toEqual([]);
  });

  it.each([
    { width: 900, height: 700 },
    { width: 1280, height: 440 },
  ])("keeps the form for a recording, once the page is scrolled, clear of the top bar and Now playing, with all of it to be reached ($width x $height)", async ({ width, height }) => {
    await page.setViewport({ width, height });
    await playRecording();
    await pickRecording(page);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await settled(page);
    const form = await box(".upload-form");
    expect(form.top).toBeGreaterThanOrEqual((await box(".topbar")).bottom);
    expect(form.bottom).toBeLessThanOrEqual((await box(".now-playing")).top);
    const outOfSight = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".upload-form :is(input, button)")]
        .filter((el) => el.checkVisibility())
        .filter((el) => {
          el.focus();
          const { left, top, width, height } = (el.closest("label.file-box") ?? el).getBoundingClientRect();
          // Its top and its end: one of them alone may be in sight.
          return ![top + 2, top + height - 2].every((y) => el.closest(".upload-form")!.contains(document.elementFromPoint(left + width / 2, y)));
        })
        .map((el) => el.getAttribute("aria-label") ?? el.textContent ?? el.tagName),
    );
    expect(outOfSight).toEqual([]);
  });

  it.each([
    { what: "downloaded", width: 390, inRow: "[aria-label^='Download']", then: [] },
    { what: "downloaded", width: 1280, inRow: "[aria-label^='Download']", then: [] },
    { what: "deleted", width: 390, inRow: "[aria-label^='More for']", then: [".track-more .danger", ".question-sheet .danger"] },
    { what: "deleted", width: 1280, inRow: ".track-changes .danger", then: [".question-sheet .danger"] },
  ])("says in sight that the last recording couldn't be $what, also when it says the same again ($width px)", async ({ width, inRow, then }) => {
    // Lower, and the top bar would scroll away.
    await page.setViewport({ width, height: 600 });
    await open("/tracks");
    await recordingsShown();
    await loseSignal(page);
    for (const time of ["first", "second"]) {
      await page.evaluate(() => {
        document.querySelector("main .note")?.setAttribute("data-before", "");
        scrollTo(0, document.documentElement.scrollHeight);
      });
      expect(await inSight(".track-card:first-child"), time).toEqual([false]);
      // Not with a press by Puppeteer, which may scroll first.
      for (const pressed of [`.track-card:last-child ${inRow}`, ...then]) await (await page.waitForSelector(pressed))!.evaluate((el) => (el as HTMLElement).click());
      await page.waitForSelector("main .note:not([data-before])");
      await page.waitForSelector(".sheet-backdrop", { hidden: true });
      await settled(page);
      expect(await inSight("main .note"), time).toEqual([true]);
    }
  });

  it.each([900, 1280])("opens the switcher right under the HQ's name (%d px)", async (width) => {
    await page.setViewport({ width, height: 700 });
    await open("/songs");
    await press(SWITCHER);
    await page.waitForSelector(".hq-list");
    await settled(page);
    expect((await box(".hq-list")).left).toBe((await box(".hq-button")).left);
  });

  it("has its open switcher over what the calendar just said", async () => {
    await page.setViewport({ width: 375, height: 667 });
    await open("/songs");
    await page.waitForSelector(SWITCHER);
    await sayOnCalendar();
    await press(SWITCHER);
    await page.waitForSelector(".hq-list");
    expect((await look(".hq-list")).problems).toEqual([]);
  });
});

describe("a file dropped where one is chosen", () => {
  let folder: string;
  const made = (name: string, bytes = 7) => {
    const path = join(folder, name);
    writeFileSync(path, "made up");
    truncateSync(path, bytes);
    return path;
  };
  beforeAll(() => void (folder = mkdtempSync(join(tmpdir(), "dropped-"))));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const BOX = ".upload-form .file-box";
  const says = (selector: string, words: string) => page.waitForFunction((selector, words) => document.querySelector(selector)?.textContent?.includes(words), { timeout: 5_000 }, selector, words);
  const openBox = async () => {
    await open("/tracks");
    await page.waitForSelector(".track-card");
    await page.waitForSelector(BOX);
  };

  it("is picked, and one that can't be uploaded is turned down in the same words", async () => {
    await page.setViewport({ width: 1280, height: 800 });
    await openBox();
    for (const [name, bytes, problem] of [["notes.txt", 7, "Only mp3 files"], ["Long Set.mp3", 25 * 1024 * 1024 + 1, "That file is over 25 MB"]] as const) {
      await dropFile(page, BOX, made(name, bytes));
      await says(BOX, name);
      await press(button(await page.$(".upload-form .note.bad") ? "Retry upload" : "Upload"));
      await says(".upload-form .note.bad", problem);
    }
  });

  it("is left alone while one is being uploaded, and doesn't open beside the app", async () => {
    await page.setViewport({ width: 1280, height: 800 });
    await neverSends(page);
    await openBox();
    await dropFile(page, BOX, made("First.mp3"));
    await says(BOX, "First.mp3");
    await press(button("Upload"));
    await page.waitForSelector(".upload-progress");
    const opened: string[] = [];
    const sees = (target: Target) => void opened.push(target.url());
    page.browser().on("targetcreated", sees);
    await dropFile(page, BOX, made("Second.mp3"));
    // Chrome opens a file that nothing takes in a new tab, which takes it a moment.
    await new Promise((done) => setTimeout(done, 500));
    page.browser().off("targetcreated", sees);
    expect(opened).toEqual([]);
    expect(await page.$eval(BOX, (box) => box.textContent)).toBe("First.mp3");
  });

  it("is a photo, on the box that adds one, also over the drawing in it", async () => {
    const owner = personWithHq({ role: "owner" });
    app.answerMe(owner);
    await logIn(page, owner);
    await open("/hq");
    await dropFile(page, ".cover-buttons .file-btn", made("notes.txt"));
    await says("main", COULD_NOT_READ_PHOTO);
    await open("/");
    await press(button("New gig"));
    await dropFile(page, ".new-gig .cover-buttons .file-btn svg", made("notes.txt"));
    await says(".new-gig-photo", COULD_NOT_READ_PHOTO);
  });
});

/** Holds back a band's photo until it is told, by `answer`, whether the photo comes. `hold` does the same for the next time. */
async function holdPhoto() {
  let tell = (_comes: boolean) => {};
  let comes: Promise<boolean>;
  const hold = () => void (comes = new Promise((done) => (tell = done)));
  hold();
  await page.setCacheEnabled(false);
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (!/\/(photo|covers\/\w+)$/.test(request.url()) || (await comes)) await request.continue();
    else await request.abort();
  });
  return { hold, answer: (comes: boolean) => tell(comes) };
}

describe("the scene of a page about logging in or joining", () => {
  /** Where the scene and what is beside or under it are, in whole pixels. `under`: how far down the top bar goes. */
  const places = () =>
    page.evaluate(() => {
      const place = (selector: string) => {
        const { left, right, top, bottom } = document.querySelector(selector)!.getBoundingClientRect();
        return { left: Math.round(left), right: Math.round(right), top: Math.round(top), bottom: Math.round(bottom) };
      };
      return { scene: place(".scene"), form: place(".scene-form"), under: place(".topbar").bottom };
    });
  const openLoggedOut = async (path: Path, width: number, height: number) => {
    app.answerMe(null);
    await page.evaluateOnNewDocument(() => localStorage.clear());
    await page.setViewport({ width, height });
    await open(path);
    await page.waitForSelector(".scene");
    await settled(page);
  };

  /**
   * How many heads, as big as on a phone, are in sight left and right of the form. Counted in one line of the picture, at
   * the height of the back row's heads: what is another colour once the crowd is hidden, and as wide as a head.
   */
  const headsBeside = async (width: number) => {
    const { top, left, right } = await page.evaluate(() => {
      const form = document.querySelector(".scene-form")!.getBoundingClientRect();
      return { top: Math.round(document.querySelector(".scene-crowd")!.getBoundingClientRect().top), left: form.left, right: form.right };
    });
    const line = () => page.screenshot({ encoding: "base64", clip: { x: 0, y: top + 40, width, height: 1 } });
    const withCrowd = await line();
    await page.addStyleTag({ content: ".scene-crowd { visibility: hidden; }" });
    const people = await page.evaluate(async (...pictures: string[]) => {
      const [a, b] = await Promise.all(
        pictures.map(async (picture) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
          const canvas = new OffscreenCanvas(image.width, 1).getContext("2d")!;
          canvas.drawImage(image, 0, 0);
          return canvas.getImageData(0, 0, image.width, 1).data;
        }),
      );
      const parts: { from: number; to: number }[] = [];
      for (let x = 0; x * 4 < a.length; x++) {
        if ([0, 1, 2].every((i) => Math.abs(a[x * 4 + i] - b[x * 4 + i]) < 10)) continue;
        if (parts.at(-1)?.to === x) parts.at(-1)!.to++;
        else parts.push({ from: x, to: x + 1 });
      }
      return parts;
    }, withCrowd, await line());
    const heads = people.filter(({ from, to }) => to - from >= 8 && to - from <= 20);
    return { left: heads.filter((h) => h.to <= left).length, right: heads.filter((h) => h.from >= right).length };
  };

  it.each<{ what: string; path: Path }>([
    { what: "Log in", path: "/" },
    { what: "Forgot your password?", path: "/forgot" },
    { what: "entering an invite code", path: "/join" },
    { what: "an invite that has ended", path: "/join/nonsense" },
  ])("has a crowd along its whole width, on $what", async ({ path }) => {
    for (const [width, height] of [[700, 900], [760, 360], [844, 390], [899, 700]]) {
      await openLoggedOut(path, width, height);
      const { left, right } = await headsBeside(width);
      // A head stands every 25 px or so.
      const enough = Math.floor((width - 460) / 2 / 25) - 2;
      expect(left, `left of the form, ${width} px`).toBeGreaterThanOrEqual(enough);
      expect(right, `right of the form, ${width} px`).toBeGreaterThanOrEqual(enough);
    }
  });

  it("shows why logging in failed, and the button to try again, on a small phone", async () => {
    await openLoggedOut("/", 360, 640);
    await page.locator('input[type="email"]').fill("somebody@example.com");
    await page.locator('input[type="password"]').fill("made up password");
    await failsInSight({ answer: () => page.waitForResponse((answer) => answer.url().endsWith("/api/auth/login")) });
  });

  it("shows why joining failed, and the button to try again, on a small phone", async () => {
    await page.setViewport({ width: 360, height: 640 });
    await open(`/join/${INVITE_CODE}`);
    await page.waitForSelector(".invited-by b");
    await page.setOfflineMode(true);
    await failsInSight();
  });

  it("shows why a deleted HQ wasn't brought back, and the button to try again, on a small phone", async () => {
    app.answerMe(deletedPerson(true));
    await logIn(page, deletedPerson(true));
    await page.setViewport({ width: 360, height: 640 });
    await open("/");
    await page.waitForSelector('.scene-form [type="submit"]');
    await page.setOfflineMode(true);
    await failsInSight();
  });

  it.each([
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ])("shows all of a band's photo on its invite once it has loaded, and the letter until then or without it ($width px)", async ({ width, height }) => {
    /** What is in front in the middle of the scene. */
    const middle = () =>
      page.evaluate(() => {
        const { left, top, width, height } = document.querySelector(".scene")!.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2)!.closest(".hq-banner, .ring-in")?.classList[0];
      });
    await page.setViewport({ width, height });
    const photo = await holdPhoto();
    const asked = async () => {
      await page.waitForSelector(".scene .hq-banner img");
      await settled(page);
    };
    // Not waiting for the page's "load", which waits for the photo.
    await page.goto(`${app.url}/join/${INVITE_CODE}`, { waitUntil: "domcontentloaded" });
    await asked();
    expect(await middle(), "while the photo is on its way").toBe("ring-in");

    photo.answer(true);
    await page.waitForSelector(".scene .ring-in", { hidden: true });
    expect(await middle()).toBe("hq-banner");
    const scene = await box(".scene");
    expect(await box(".scene .hq-banner")).toEqual(scene);
    // The whole photo is what the banner draws over its blurred copy. On a phone it ends where the form begins.
    const whole = await wholePhoto();
    const form = await box(".scene-form");
    expect(whole).toEqual({ size: "contain", top: scene.top, bottom: width < 900 ? form.top : scene.bottom });
    // On a phone the form's round top lies over the blurred copy.
    if (width < 900) {
      expect(
        await page.evaluate(() => {
          const { left, width, top } = document.querySelector(".scene-form")!.getBoundingClientRect();
          return !!document.elementFromPoint(left + width / 2, top + 4)!.closest(".scene-form");
        }),
      ).toBe(true);
    }

    photo.hold();
    await page.reload({ waitUntil: "domcontentloaded" });
    await asked();
    expect(await middle(), "while the photo is on its way").toBe("ring-in");
    photo.answer(false);
    await page.waitForSelector(".scene .hq-tile");
    await settled(page);
    expect(await middle(), "without the photo").toBe("ring-in");
  });

  it.each<{ what: string; path: Path }>([
    { what: "Log in", path: "/" },
    { what: "Forgot your password?", path: "/forgot" },
    { what: "entering an invite code", path: "/join" },
    { what: "an invite", path: `/join/${INVITE_CODE}` },
  ])("is above the form up to 899 px wide, and beside it down to the bottom from 900 px, on $what", async ({ path }) => {
    for (const [width, height] of [[360, 640], [760, 360], [844, 390], [899, 700]]) {
      await openLoggedOut(path, width, height);
      const { scene, form, under } = await places();
      expect(scene, `${width} px`).toMatchObject({ left: 0, right: width, top: under });
      // The form's round top lies a little over the scene.
      expect(form.top, `${width} px`).toBeGreaterThan(scene.top + (scene.bottom - scene.top) / 2);
      expect(form.bottom, `${width} px`).toBeGreaterThan(scene.bottom);
      expect(await sideways(), `${width} px`).toBe(0);
    }
    for (const [width, height] of [[900, 700], [1280, 800]]) {
      await openLoggedOut(path, width, height);
      const { scene, form, under } = await places();
      expect(scene, `${width} px`).toEqual({ left: width / 2, right: width, top: under, bottom: height });
      expect(form.right, `${width} px`).toBeLessThanOrEqual(scene.left);
      expect(await sideways(), `${width} px`).toBe(0);
    }
  });
});

describe("Create an HQ", () => {
  const openForm = async (width: number, height: number) => {
    await page.setViewport({ width, height });
    await page.goto(`${app.url}/hq/new`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".hq-new h1");
    await settled(page);
  };
  const PARTS = ["main h1", 'main input[name="hqName"]', "main .hq-new-photo", 'main [type="submit"]', ".hq-new > a.btn"];

  it.each([360, 899])("has title, name, photo, Create HQ and Cancel under each other at %i px wide", async (width) => {
    await openForm(width, 800);
    const parts = await Promise.all(PARTS.map(box));
    for (const [i, part] of parts.slice(1).entries()) expect(part.top).toBeGreaterThanOrEqual(parts[i].bottom);
    expect(parts[0].top - (await box(".topbar")).bottom).toBe(16);
    expect(await sideways()).toBe(0);
  });

  it.each([900, 1280])("has the photo left of the rest at %i px wide", async (width) => {
    await openForm(width, 800);
    const [title, name, photo, create, cancel] = await Promise.all(PARTS.map(box));
    for (const part of [title, name, create, cancel]) expect(part.left).toBeGreaterThan(photo.right);
    expect(photo.top).toBeLessThan(name.top);
    expect(create.top).toBeGreaterThanOrEqual(name.bottom);
    // The rest stays together, however tall the photo is.
    expect(create.top - name.bottom).toBeLessThan(80);
    expect(await page.$eval(".photo-frame .muted", (words) => getComputedStyle(words).fontSize)).toBe("16px");
    expect(await sideways()).toBe(0);
  });

  /** A picked photo, whole in its banner. */
  const showsWholePhoto = async () => {
    await page.waitForSelector(".hq-banner[data-loaded]");
    const { top, bottom } = await box(".hq-banner");
    expect(await wholePhoto()).toEqual({ size: "contain", top, bottom });
  };

  it("has the photo, whole, left of the rest once the HQ is ready, at 1280 px wide", async () => {
    await openForm(1280, 800);
    await pickPhoto(page);
    await showsWholePhoto();
    await createHqWithoutItsPhoto(page);
    await showsWholePhoto();
    const photo = await box("main .hq-new-photo");
    for (const part of ["main h1", "main .actions"]) expect((await box(part)).left).toBeGreaterThan(photo.right);
  });

  it("is one narrow column once the HQ is ready without a photo, at 1280 px wide", async () => {
    await openForm(1280, 800);
    await page.locator('input[name="hqName"]').fill("Made Up HQ");
    // This phone can't keep the choice of HQ, so the page stays.
    await page.evaluate(() => void (Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }));
    await page.locator('main [type="submit"]').click();
    await page.waitForSelector("main .actions");
    const [card, title, open] = await Promise.all([".hq-new", "main h1", "main .actions .btn"].map(box));
    expect(card.width).toBeLessThanOrEqual(480);
    expect(Math.abs(card.left + card.width / 2 - 640)).toBeLessThan(10);
    expect(title.left).toBe(open.left);
    // As tall as Create HQ before it.
    expect(open.height).toBeGreaterThanOrEqual(52);
  });

  /** How much of the card is left under its last button, and how much room the page has under the card at its end. */
  const underTheCard = async (last: string) => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const [card, button] = [await box(".hq-new"), await box(last)];
    return { inCard: card.bottom - button.bottom, after: (await page.evaluate(() => innerHeight)) - card.bottom };
  };

  it("keeps its card to what is in it, while a recording plays on a wide screen", async () => {
    await page.setViewport({ width: 1280, height: 800 });
    await playRecording();
    await goTo("/hq/new");
    await page.waitForSelector(".hq-new h1");
    expect((await underTheCard(".hq-new > a.btn")).inCard).toBeLessThan(40);
    await createHqWithoutItsPhoto(page);
    await settled(page);
    expect((await underTheCard(".hq-new .actions")).inCard).toBeLessThan(40);
  });

  it("has room under its card at the end of the page, on a low wide screen", async () => {
    await openForm(1280, 440);
    expect((await underTheCard(".hq-new > a.btn")).after).toBeGreaterThan(23);
    await createHqWithoutItsPhoto(page);
    await settled(page);
    expect((await underTheCard(".hq-new .actions")).after).toBeGreaterThan(23);
  });

  it("shows why the HQ wasn't created, and the button to try again, on a small phone", async () => {
    await openForm(360, 640);
    await page.locator('input[name="hqName"]').fill("Made Up HQ");
    await pickPhoto(page);
    await page.waitForSelector(".hq-banner");
    await page.setOfflineMode(true);
    await failsInSight({ within: "main" });
  });

  it("shows why a photo couldn't be read", async () => {
    await openForm(SIDEWAYS.width, SIDEWAYS.height);
    // Add photo at the bottom of the screen, where the message under it would be out of sight.
    const input = (await page.waitForSelector(PHOTO_BUTTON)) as ElementHandle<HTMLInputElement>;
    await input.evaluate((el) => el.closest(".cover-buttons")!.scrollIntoView({ block: "end" }));
    await input.uploadFile("package.json");
    await page.waitForSelector('main [role="alert"]');
    await settled(page);
    expect(await inSight('main [role="alert"]')).toEqual([true]);
  });

  it("shows why the photo wasn't added as soon as the HQ is ready, on a phone held sideways", async () => {
    await openForm(844, 390);
    await createHqWithoutItsPhoto(page);
    await settled(page);
    expect(await inSight('main [role="alert"]')).toEqual([true]);
  });

  it("shows why the photo wasn't added again, with both buttons, on a phone held sideways", async () => {
    await openForm(844, 390);
    await createHqWithoutItsPhoto(page);
    await failsInSight({ within: "main", press: ".actions .btn:first-child", buttons: ".actions .btn", things: 3 });
  });
});

describe("the HQ page", () => {
  const openHq = async (width: number, height = 800) => {
    const me = personWithHq({ role: "owner", cover: "wide" });
    app.answerMe(me);
    await logIn(page, me);
    await page.setViewport({ width, height });
    await page.goto(`${app.url}/hq`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".member");
    await settled(page);
  };
  const boxes = (selector: string) => page.$$eval(selector, (all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
  const LEFT = [".hq-banner", ".hq-head h1", ".hq-photo-buttons", ".invite"];
  const RIGHT = [".hq-columns section:not(.invite)"];

  it.each([360, 899])("has everything under each other at %i px wide: photo, name, photo buttons, invite, members and This HQ", async (width) => {
    await openHq(width);
    const parts = (await Promise.all([...LEFT, ...RIGHT].map(boxes))).flat();
    expect(parts).toHaveLength(6);
    for (const [i, part] of parts.slice(1).entries()) expect(part.top).toBeGreaterThanOrEqual(parts[i].bottom);
    expect(await sideways()).toBe(0);
  });

  it.each([900, 1280])("has the invite under the name, and the members beside them, at %i px wide", async (width) => {
    await openHq(width);
    const [photo, name, photoButtons, invite] = (await Promise.all(LEFT.map(boxes))).flat();
    const [members, thisHq] = await boxes(RIGHT[0]);
    expect(name.top).toBeGreaterThanOrEqual(photo.bottom);
    expect(photoButtons.top).toBeGreaterThanOrEqual(photo.bottom);
    expect(invite.top).toBeGreaterThanOrEqual(Math.max(name.bottom, photoButtons.bottom));
    expect(members.top).toBe(photo.top);
    expect(members.left).toBeGreaterThan(photo.right);
    expect(thisHq.left).toBe(members.left);
    expect(thisHq.top).toBeGreaterThanOrEqual(members.bottom);
    expect(await sideways()).toBe(0);
  });

  it.each([
    { width: 390, where: "under both the link and the code" },
    { width: 1280, where: "each beside what it copies" },
  ])("has Copy link and Copy code $where at $width px wide, and the keyboard goes along the invite's buttons as they are seen", async ({ width }) => {
    await openHq(width);
    const [link, code] = await boxes(".invite-link, .invite-code");
    const [copyLink, copyCode] = await boxes(".invite-copy .btn");
    if (width < 900) {
      expect(copyLink.top).toBeGreaterThanOrEqual(code.bottom);
      expect(copyCode.top).toBe(copyLink.top);
    } else {
      for (const [button, what] of [[copyLink, link], [copyCode, code]]) {
        expect(button.left).toBeGreaterThanOrEqual(what.right);
        expect([button.top, button.bottom]).toEqual([what.top, what.bottom]);
      }
    }
    await page.focus(".invite .btn");
    const reached = [];
    for (let i = 0; i < 4; i++) {
      if (i) await page.keyboard.press("Tab");
      reached.push(await page.evaluate(() => {
        const { left, top } = document.activeElement!.getBoundingClientRect();
        return { name: document.activeElement!.textContent, left, top: top + scrollY };
      }));
    }
    expect(reached.map(({ name }) => name)).toEqual(["Copy link", "Copy code", "New invite", "Cancel invite"]);
    expect([...reached].sort((a, b) => a.top - b.top || a.left - b.left)).toEqual(reached);
  });

  it.each([390, 1280])("selects all of the link or the code when copying is blocked (%i px)", async (width) => {
    await blockCopying(page);
    await takeTime(page);
    await openHq(width);
    for (const [what, text] of [["link", `${app.url}/join/${INVITE_CODE}`], ["code", INVITE_CODE]]) {
      await press(button(`Copy ${what}`));
      await page.waitForSelector(`::-p-text(The ${what} is selected)`);
      expect(await page.evaluate(() => getSelection()!.toString())).toBe(text);
      expect(await hasFocus(button(`Copy ${what}`))).toBe(true);
    }
  });

  /** Has a button right above the menu, so what stands under it is out of sight. */
  const scrollLowest = async (name: string) => (await page.waitForSelector(button(name)))!.evaluate((el) => el.scrollIntoView({ block: "end" }));
  const noteIsClear = () =>
    page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const { top, bottom } = box("main .note");
      return top >= box(".topbar").bottom && bottom <= box(".bottom-nav").top;
    });
  const MANY = Array.from({ length: 25 }, (_, n) => ({ id: `b${n}`, name: `Bandmate ${n}`, role: "member" as const, isYou: false }));
  it.each([
    // Near the top of the page, so only out of sight on a low screen. Its button goes with the photo.
    { what: "a photo", height: 480, pressed: "Remove photo", says: "Photo removed", focus: PHOTO_BUTTON },
    { what: "copying", pressed: "Copy link", says: "Link copied" },
    { what: "the first of many members", pressed: "Manage Bandmate 0", opens: () => press(button("Make admin")), says: "Bandmate 0 is now an admin" },
    {
      what: "the HQ itself",
      pressed: `Rename HQ ${LONG_NAME}`,
      opens: async () => {
        await page.locator(".action-sheet input").fill("New Name HQ");
        await press(button("Save"));
      },
      says: "Saved",
      focus: button("Rename HQ New Name HQ"),
    },
  ])("moves to where it says how it went, clear of the bars, without taking the focus there ($what)", async ({ height = 844, pressed, opens, says, focus = button(pressed) }) => {
    await takeTime(page);
    app.answerHq({ members: MANY });
    await openHq(390, height);
    await scrollLowest(pressed);
    await press(button(pressed));
    await opens?.();
    await page.waitForSelector(".sheet-backdrop", { hidden: true });
    await page.waitForSelector(`main ::-p-text(${says})`);
    await settled(page);
    expect(await noteIsClear()).toBe(true);
    expect(await hasFocus(focus)).toBe(true);
  });

  it("moves to where it says so again when the same comes twice, and stays put when that is in sight", async () => {
    await openHq(390, 844);
    const copy = async () => {
      await page.evaluate(() => document.querySelector("main .note")?.setAttribute("data-before", ""));
      await press(button("Copy link"));
      await page.waitForSelector("main .note:not([data-before])");
      await settled(page);
      return page.evaluate(() => scrollY);
    };
    await scrollLowest("Copy link");
    const moved = await copy();
    expect(await noteIsClear()).toBe(true);
    await page.evaluate(() => window.scrollBy(0, 20));
    expect(await copy()).toBe(moved + 20);
    await scrollLowest("Copy link");
    expect(await noteIsClear()).toBe(false);
    expect(await copy()).toBe(moved);
  });

  it.each([390, 1280])("shows the band's whole photo once it has loaded, and the letter until then or without it (%i px)", async (width) => {
    const letter = () =>
      page.evaluate(() => {
        const { left, top, width, height } = document.querySelector(".hq-banner")!.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2)!.matches(".hq-tile");
      });
    const photo = await holdPhoto();
    await openHq(width);
    expect(await letter(), "while the photo is on its way").toBe(true);
    expect(await wholePhoto()).toBeNull();

    photo.answer(true);
    await page.waitForSelector(".hq-banner .hq-tile", { hidden: true });
    const [{ top, bottom }] = await boxes(".hq-banner");
    expect(await wholePhoto()).toEqual({ size: "contain", top, bottom });

    photo.hold();
    await openHq(width);
    photo.answer(false);
    await gone(page, ".hq-banner img");
    expect(await letter(), "without the photo").toBe(true);
  });
});

it("Now playing changes its shape while its recording plays on, with the keyboard still on Pause", async () => {
  const setWidth = (width: number) => page.setViewport({ width, height: 800, isMobile: true, hasTouch: true });
  const player = () =>
    page.$eval(".now-playing", (card) => {
      const { left, right, bottom } = card.getBoundingClientRect();
      const audio = card.querySelector("audio")!;
      const same = audio.classList.contains("the-first");
      audio.classList.add("the-first");
      return {
        sound: { same, plays: !audio.paused, time: audio.currentTime },
        sliders: card.querySelectorAll("input").length,
        overSaveBar: Math.abs(bottom - (document.querySelector(".save-bar")?.getBoundingClientRect().top ?? 0)) <= 1 && left === 0 && right === innerWidth,
      };
    });
  const LINE = { sliders: 0, overSaveBar: true };
  const WHOLE = { sliders: 2, overSaveBar: false };

  await setWidth(390);
  await playRecording();
  await page.waitForFunction(() => document.querySelector("audio")!.currentTime > 0);
  let { sound, ...shape } = await player();
  expect(shape).toEqual(WHOLE);
  const changed = async (to: typeof LINE) => {
    await settled(page);
    const before = sound.time;
    ({ sound, ...shape } = await player());
    expect(shape).toEqual(to);
    expect(sound).toMatchObject({ same: true, plays: true });
    expect(sound.time).toBeGreaterThan(before);
  };
  const focused = () => page.evaluate(() => document.activeElement!.getAttribute("aria-label"));

  await press('nav a[href="/"]');
  await press(`.next-gig-actions a[href="/gigs/${app.gigId}"]`);
  await editSetlist();
  await changed(LINE);
  await page.focus(".now-playing button");
  await setWidth(1280);
  await changed(WHOLE);
  expect(await focused()).toBe("Pause");
  await setWidth(390);
  await changed(LINE);
  expect(await focused()).toBe("Pause");
  await press(button("Cancel setlist changes"));
  await changed(WHOLE);
});

describe("the Account page", () => {
  const openAccount = async (width: number, height = 800) => {
    await page.setViewport({ width, height });
    await open("/account");
    await page.waitForSelector(".account-name .input");
    await settled(page);
  };

  it.each([360, 1280])("has Save beside the name's box, as tall as it, at %i px wide", async (width) => {
    await openAccount(width);
    const [input, save] = [await box(".account-name .input"), await box(".account-name .btn")];
    expect(save.left).toBeGreaterThanOrEqual(input.right);
    expect([save.top, save.bottom]).toEqual([input.top, input.bottom]);
  });

  it("has its blocks under each other up to 899 px wide, and two beside each other from 900 px", async () => {
    const corners = () => page.$$eval(".account-blocks > section", (all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
    await openAccount(899);
    const under = await corners();
    expect(under).toHaveLength(4);
    for (const [i, part] of under.slice(1).entries()) expect(part.top).toBeGreaterThanOrEqual(under[i].bottom);

    await page.setViewport({ width: 900, height: 800 });
    await settled(page);
    const [name, login, phone, ends] = await corners();
    expect([login.top, ends.top]).toEqual([name.top, phone.top]);
    expect(login.left).toBeGreaterThanOrEqual(name.right);
    expect(phone.top).toBeGreaterThanOrEqual(Math.max(name.bottom, login.bottom));
    const list = await box(".account-blocks > section:nth-child(3) .list");
    expect([(await box(".account-ends a")).top, (await box(".account-ends button")).top]).toEqual([list.top, list.top]);
    expect(await sideways()).toBe(0);
  });

  it("leaves no room of its own under a note at the end of a block", async () => {
    await openAccount(390);
    await loseSignal(page);
    await page.locator(row("Change password")).click();
    await page.waitForSelector('.account-page [role="alert"]');
    await settled(page);
    const block = await box(".account-blocks > section:nth-child(2)");
    expect((await box('.account-page [role="alert"]')).bottom).toBe(block.bottom);
  });

  it.each(["Log out", "Delete account"])("has the %s button as far under the sheet's words as the sheet's parts are apart", async (name) => {
    await openAccount(390);
    await page.locator(name === "Log out" ? row(name) : button(name)).click();
    await page.waitForSelector(".action-sheet");
    await settled(page);
    expect((await box(".action-sheet form button")).top - (await box(".action-sheet p")).bottom).toBe(12);
  });

  it("moves to where it says the name couldn't be saved, under Save", async () => {
    await openAccount(667, 375);
    await loseSignal(page);
    await page.locator(".account-name .input").fill("Another Name");
    // Save just above the menu, so what comes under it is out of sight.
    await page.$eval(".account-name .btn", (save) => {
      scrollBy(0, save.getBoundingClientRect().bottom - document.querySelector('nav[aria-label="Main"]')!.getBoundingClientRect().top + 2);
      (save as HTMLElement).click();
    });
    await page.waitForSelector('.account-name [role="alert"]');
    await settled(page);
    const note = await box('.account-name [role="alert"]');
    expect(note.top).toBeGreaterThanOrEqual((await box(".account-name .btn")).bottom);
    expect(note.bottom).toBeLessThanOrEqual((await box('nav[aria-label="Main"]')).top);
  });
});

// Chrome keeps what the router noted about a page when the same address loads again, which the pretend browser can't show.
describe("Continue, after losing access", () => {
  /** Presses Continue on the first page, whose fresh load finds access lost again, and says how often a page loaded. */
  async function continueAndCount() {
    app.answerMe({ ...PERSON, hqs: [] });
    await open("/");
    await page.waitForSelector(".access-bar");
    let loads = 0;
    page.on("request", (request) => void (request.isNavigationRequest() && loads++));
    await press(button("Continue"));
    await page.waitForNavigation({ waitUntil: "load" }).catch(() => {});
    await new Promise((done) => setTimeout(done, 1000));
    return loads;
  }

  it("loads the page once, and a second loss there shows the bar again", async () => {
    expect(await continueAndCount()).toBe(1);
    expect(await page.$(".access-bar")).not.toBeNull();
  });

  it("does the same when this phone's storage refuses every write", async () => {
    await page.evaluateOnNewDocument(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("full", "QuotaExceededError");
      };
    });
    expect(await continueAndCount()).toBe(1);
    expect(await page.$(".access-bar")).not.toBeNull();
  });
});

describe("a song's tools on a computer", () => {
  const tools = () => page.$eval(".song-tools", (el) => ({ hidden: el.scrollHeight - el.clientHeight, bottom: el.getBoundingClientRect().bottom }));
  const openLow = async (width: number, height: number) => {
    await page.setViewport({ width, height });
    await open(`/songs/${app.songIds[1]}?gig=${app.gigId}`);
    await page.waitForSelector(".song-turn a");
    await settled(page);
  };

  it.each([
    { width: 1366, height: 650 },
    { width: 900, height: 560 },
  ])("are all in sight in a low window ($width x $height)", async ({ width, height }) => {
    await openLow(width, height);
    const { hidden, bottom } = await tools();
    expect(hidden).toBe(0);
    expect(bottom).toBeLessThanOrEqual(height);
    expect(await badButtons(".song-tools")).toEqual([]);
  });

  it("leave nothing to scroll beside a short song in a low window", async () => {
    await openLow(1280, 650);
    const over = await page.evaluate(() => {
      document.querySelector(".sheet")!.replaceChildren();
      return document.documentElement.scrollHeight - innerHeight;
    });
    expect(over).toBe(0);
  });

  it("leave no gap beside the song on paper", async () => {
    await openLow(1280, 800);
    await page.emulateMediaType("print");
    const gap = await page.evaluate(() => {
      const [main, song] = ["main", ".song-main"].map((part) => document.querySelector(part)!);
      return main.getBoundingClientRect().right - parseFloat(getComputedStyle(main).paddingRight) - song.getBoundingClientRect().right;
    });
    await page.emulateMediaType("screen");
    expect(gap).toBeCloseTo(0);
  });

  it("are all within the keyboard's reach in a window too low for them", async () => {
    await openLow(1280, 400);
    expect((await tools()).hidden).toBeGreaterThan(0);
    const controls = await page.$$(".song-tools :is(a, button:enabled)");
    expect(controls.length).toBeGreaterThan(10);
    await controls[0].focus();
    for (const control of controls) {
      const seen = await control.evaluate((el) => {
        const [panel, { top, bottom }] = [el.closest(".song-tools")!.getBoundingClientRect(), el.getBoundingClientRect()];
        return { what: el.textContent, focused: el === document.activeElement, inSight: top >= panel.top && bottom <= Math.min(panel.bottom, innerHeight) };
      });
      expect(seen).toEqual({ what: seen.what, focused: true, inSight: true });
      await page.keyboard.press("Tab");
    }
  });
});

describe("the Songs list", () => {
  const song = (title: string, rest: object) => ({ id: title, title, artist: "", originalKey: "C", bandKey: "C", capo: 0, updatedAt: "x", hasChords: true, ...rest });
  const SONGS = [
    song("A", { artist: "Nobody" }),
    song("B", { trackId: "t1", originalKey: "F#m", bandKey: "F#m", hasChords: false }),
    song("C", {}),
    song("D", { artist: "Somebody With A Longer Name", trackId: "t2", hasChords: false, originalKey: "", bandKey: "" }),
    song(UNBROKEN_NAME, { artist: UNBROKEN_NAME, originalKey: "Ebm", bandKey: "Ebm", hasChords: false }),
  ];

  async function openSongs(width: number) {
    await setScreen(page, width, 800);
    await answers(page, "/songs", JSON.stringify(SONGS));
    await open("/songs");
    await page.waitForSelector(".song-row");
  }

  it.each([900, 1280])("has its columns in line from row to row, whatever a song has (%d px)", async (width) => {
    await openSongs(width);
    const lefts = (part: string) => page.$$eval(`.song-row ${part}`, (all) => [...new Set(all.map((el) => Math.round(el.getBoundingClientRect().left)))]);
    for (const part of ["strong", ".song-who", ".badge.missing", ".key-chip"]) expect([part, (await lefts(part)).length]).toEqual([part, 1]);
  });

  it.each([360, 899, 900])("keeps long words without a space clear of the key, inside its card (%d px)", async (width) => {
    await openSongs(width);
    const keys = await page.$$eval(".song-row .key-chip", (all) => all.map((key) => key.getBoundingClientRect().left));
    const reaching = (await wordLines(page, ".song-row .song-text")).flatMap((lines, row) => lines.filter(({ right }) => right > keys[row]));
    expect(reaching.map(({ words }) => words)).toEqual([]);
    // A badge is a box around its words, and the arrow has none.
    const boxes = await page.$$eval(".song-row", (rows) =>
      rows.flatMap((row) => {
        const key = row.querySelector(".key-chip")!.getBoundingClientRect();
        const end = row.querySelector(":scope > :last-child")!.getBoundingClientRect().right;
        const badges = [...row.querySelectorAll(".badge")].filter((el) => el.getBoundingClientRect().right > key.left);
        return [...badges.map((el) => el.textContent), ...(end > row.getBoundingClientRect().right ? ["the arrow"] : [])];
      }),
    );
    expect(boxes).toEqual([]);
  });

  it("has its search hint in the muted colour, and titles no heavier than other rows'", async () => {
    await openSongs(360);
    const [hint, muted, weight] = await page.evaluate(() => [
      getComputedStyle(document.querySelector(".search-box input")!, "::placeholder").color,
      getComputedStyle(document.querySelector(".song-under")!).color,
      getComputedStyle(document.querySelector(".song-row strong")!).fontWeight,
    ]);
    expect([hint, weight]).toEqual([muted, "500"]);
  });

  it("has a title with nothing under it in the middle of its row", async () => {
    await openSongs(360);
    const off = await page.$$eval(".song-row", (rows) => {
      const alone = rows.find((row) => row.querySelector("strong")!.textContent === "C")!;
      const middle = (el: Element) => (el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2;
      return middle(alone.querySelector("strong")!) - middle(alone);
    });
    expect(Math.abs(off)).toBeLessThan(1);
  });
});

describe("the calendar's list", () => {
  const scrolled = () => page.evaluate(() => Math.round(scrollY));
  const scrollBy = (y: number) => page.evaluate((y) => void window.scrollBy(0, y), y);
  const shownMonth = () => page.$eval(".cal-nav h2", (h) => h.textContent);
  const switchTop = () => page.$eval(".cal-switch", (el) => el.getBoundingClientRect().top);

  beforeEach(async () => {
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await open("/calendar");
    await press(button("List"));
    await page.waitForSelector(".cal-list");
  });

  it("is where it was left after opening a gig and coming back", async () => {
    await press(button("Show past"));
    await scrollBy(120);
    await settled(page);
    const left = await scrolled();
    expect(left).toBeGreaterThan(0);
    // Not with a press by Puppeteer, which may scroll first.
    await page.$eval('a.list-row[href^="/gigs/"]', (row) => (row as HTMLElement).click());
    await page.waitForFunction(() => location.pathname.startsWith("/gigs/"));
    await settled(page);
    await page.goBack();
    await page.waitForSelector(".cal-list");
    await settled(page);
    expect(await scrolled()).toBe(left);
  });

  it("keeps its bar in sight, and the month opens at the one the list was at", async () => {
    const months = await page.$$eval("[data-month] h2", (all) => all.map((h) => h.textContent));
    expect(months.length).toBeGreaterThan(2);
    await page.$$eval("[data-month]", (all) => window.scrollTo(0, all[1].getBoundingClientRect().top + scrollY - 60));
    await settled(page);
    expect(await page.$eval(".cal-tools", (bar) => bar.getBoundingClientRect().top)).toBe(await barStays());
    const month = await page.$$eval("[data-month] h2", (all) => all[1].getBoundingClientRect().top);
    expect(month).toBeGreaterThanOrEqual(await page.$eval(".cal-tools", (bar) => bar.getBoundingClientRect().bottom));
    const pressed = await switchTop();
    await page.$$eval(".cal-switch button", (all) => (all[0] as HTMLElement).click());
    await page.waitForSelector(".cal-month");
    expect(await shownMonth()).toBe(months[1]);
    // The buttons are where the finger was.
    expect(Math.abs((await switchTop()) - pressed)).toBeLessThanOrEqual(1);
  });

  it("has its buttons where the month has them", async () => {
    const inList = await switchTop();
    await press(button("Month"));
    await page.waitForSelector(".cal-month");
    expect(await switchTop()).toBe(inList);
  });

  it.each([
    { what: "the month on a phone", view: "Month", shows: ".cal-month", width: 375 },
    { what: "the list on a computer", view: "List", shows: ".cal-list", width: 1280 },
  ])("lets the buttons of $what scroll away", async ({ view, shows, width }) => {
    await page.setViewport({ width, height: 667 });
    await press(button(view));
    await page.waitForSelector(shows);
    await page.evaluate(() => window.scrollTo(0, 0));
    const before = await switchTop();
    await scrollBy(100);
    await settled(page);
    expect(await scrolled()).toBe(100);
    expect(await switchTop()).toBe(before - 100);
  });

  it.each([
    { lost: false, width: 375 },
    { lost: true, width: 375 },
    { lost: false, width: 1280 },
    { lost: true, width: 1280 },
  ])("opens at the month that was showing (access lost: $lost, at $width px)", async ({ lost, width }) => {
    // Low enough that the list can scroll that far.
    await page.setViewport({ width, height: 560 });
    if (lost) {
      app.answerMe({ ...PERSON, hqs: [] });
      await open("/calendar");
      await page.waitForSelector(".access-bar");
    }
    await press(button("Month"));
    await press(button("Next month"));
    await press(button("Next month"));
    const month = await shownMonth();
    await press(button("List"));
    await page.waitForSelector(".cal-list");
    await settled(page);
    const top = await page.evaluate((month) => {
      const heading = [...document.querySelectorAll("[data-month] h2")].find((h) => h.textContent === month)!;
      const bars = [...document.querySelectorAll(".topbar, .cal-tools, .access-bar")].map((bar) => bar.getBoundingClientRect().bottom);
      return heading.getBoundingClientRect().top - Math.max(...bars);
    }, month);
    expect(Math.abs(top)).toBeLessThan(12);
  });
});

// So the checks above can't pass just because something isn't noticed.
const LAYER = "position: absolute; inset: 0;";
it.each([
  { what: "an empty box that takes the taps", css: `.in-the-way { ${LAYER} }`, by: '<div class="in-the-way">' },
  { what: "a solid black box that lets taps through", css: `.in-the-way { ${LAYER} background: #000; pointer-events: none; }`, by: '<div class="in-the-way">' },
  { what: "words that let taps through", words: "In the way", css: `.in-the-way { ${LAYER} pointer-events: none; }`, by: "In the way" },
  { what: "an empty ::after that takes the taps", css: `.song-tools-bar::after { content: ""; ${LAYER} }`, by: "Autoscroll Song tools (its ::before or ::after)" },
  { what: "a coloured ::before that lets taps through", css: `.song-tools-bar::before { content: ""; ${LAYER} z-index: 1; background: red; pointer-events: none; }`, by: "Autoscroll Song tools (its ::before or ::after)" },
])("notices $what over a button", async ({ words = "", css, by }) => {
  await page.setViewport({ width: 375, height: 667 });
  await open(`/songs/${app.songIds[0]}`);
  await page.waitForSelector(".sheet-line");
  await page.addStyleTag({ content: `.song-tools-bar { position: relative; } ${css}` });
  await page.evaluate((words) => {
    const box = document.createElement("div");
    box.className = "in-the-way";
    box.textContent = words;
    document.querySelector(".song-tools-bar")!.append(box);
  }, words);
  expect((await look()).problems).toContain(`"Autoscroll" is covered by "${by}"`);
});
