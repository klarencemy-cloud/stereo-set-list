import { beforeEach, describe, expect, it } from "vitest";
import type { Gig, SongSummary } from "../../src/shared/types";
import type { ElementHandle } from "puppeteer-core";
import { answers, button, gone, holdAddress, neverSends, PHOTO_BUTTON, pickPhoto, setMotion, setScreen, settled, wordLines } from "./chrome";
import { editSetlist, failsInSight, goTo, hasFocus, inSight, open, page, playRecording, press, pressInSafari, sideways, usePhone } from "./coveredPhone";
import { changed, fromMenu, gig, noSignalFor, pasteSongs } from "./focusPages";
import { UNBROKEN_NAME } from "./server";

usePhone();

const LONG_NOTE = "Made up words about who starts, who waits and who sings the second verse, longer than anyone would write them";
const TITLES = ["Uncharacteristically Made Up Song Of Uncompromising Words", UNBROKEN_NAME, "Mia"];

/** The gig with a setlist of `length` songs, long and short titles by turns, half of them with a note, without a key or without chords. */
async function openLong(length: number) {
  const songs = Array.from({ length }, (_, i): Partial<SongSummary> & { id: string } => ({
    id: `s${i}`,
    title: TITLES[i % 3],
    artist: "",
    originalKey: i % 2 ? "" : "F#m",
    bandKey: "",
    hasChords: i % 4 > 1,
  }));
  await answers(page, "/songs", JSON.stringify(songs));
  await changed((path, json) =>
    path.endsWith(gig())
      ? JSON.stringify({
          ...(JSON.parse(json) as Gig),
          name: UNBROKEN_NAME,
          location: UNBROKEN_NAME,
          setlist: songs.map(({ id }, i) => ({ type: "song", songId: id, ...(i % 2 && { note: i % 4 === 1 ? LONG_NOTE : UNBROKEN_NAME }) })),
        } satisfies Gig)
      : json,
  );
  await open(gig);
  await page.waitForSelector(".setlist-row .badge.missing");
  await settled(page);
}

/** The words of at most 20 letters that begin on one line and end on another. */
const brokenWords = (within = ".gig-page .setlist-row, .gig-head") =>
  page.$$eval(within, (parts) =>
    parts.flatMap((part) => {
      const words: string[] = [];
      const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode())
        for (const { 0: word, index } of text.textContent!.matchAll(/\S{2,20}(?!\S)/g)) {
          if (/\S/.test(text.textContent![index - 1] ?? " ")) continue;
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) words.push(word);
        }
      return words;
    }),
  );

describe.each([360, 390, 700, 899, 900, 1280])("a setlist with long titles and notes, at %d px", (width) => {
  beforeEach(async () => {
    await setScreen(page, width, 844);
    await openLong(12);
  });

  it("breaks no word a line has room for, and lets nothing past the edge", async () => {
    expect(await brokenWords()).toEqual([]);
    expect(await sideways()).toBe(0);
  });

  it("keeps a title, its note, its badge and its key off each other", async () => {
    const over = await page.$$eval(".setlist-row", (rows) =>
      rows.flatMap((row, i) => {
        const parts = [...row.querySelectorAll(".setlist-num, .setlist-title, .setlist-note, .badge, .key-chip")].map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return { what: el.className, ...(range.getBoundingClientRect().toJSON() as DOMRect) };
        });
        return parts.flatMap((a, n) =>
          parts.slice(n + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `row ${i + 1}: ${a.what} over ${b.what}`),
        );
      }),
    );
    expect(over).toEqual([]);
  });
});

describe.each([320, 360, 390, 900, 1280])("Add songs with long titles, at %d px", (width) => {
  beforeEach(async () => {
    await setScreen(page, width, 844);
    const songs = [
      { id: "s0", title: "Extraordinarily Uncompromising Misunderstandings", hasChords: false },
      { id: "s1", title: UNBROKEN_NAME, hasChords: false },
      { id: "s2", title: "Mia", hasChords: false },
      { id: "s3", title: "Mia Too", hasChords: true },
    ].map((song) => ({ artist: "", originalKey: "F#m", bandKey: "", ...song }));
    await answers(page, "/songs", JSON.stringify(songs));
    await changed((path, json) => (path.endsWith(gig()) ? JSON.stringify({ ...(JSON.parse(json) as Gig), setlist: [] }) : json));
    await open(gig);
    await press(button("Edit setlist"));
    if (width < 900) await press(button("Add songs"));
    await page.waitForSelector(".add-songs .tick-row");
    await settled(page);
  });

  it("breaks no word a line has room for, and keeps a title off its badge and its key", async () => {
    expect(await brokenWords(".add-songs .tick-row")).toEqual([]);
    const over = await page.$$eval(".add-songs .tick-row", (rows) =>
      rows.flatMap((row, i) => {
        const parts = [...row.querySelectorAll("input, .grow, .badge, .key-chip")].map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const box = el.tagName === "INPUT" ? el.getBoundingClientRect() : range.getBoundingClientRect();
          return { what: el.className || el.tagName, ...(box.toJSON() as DOMRect) };
        });
        return parts.flatMap((a, n) =>
          parts
            .slice(n + 1)
            .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
            .map((b) => `row ${i + 1}: ${a.what} over ${b.what}`),
        );
      }),
    );
    expect(over).toEqual([]);
    const under = await page.$$eval(".add-songs .tick-row", (rows) =>
      rows.filter((row) => row.querySelector(".grow")!.getBoundingClientRect().top >= row.querySelector("input")!.getBoundingClientRect().bottom).map((row) => row.textContent),
    );
    expect(under).toEqual([]);
    expect(await page.$eval(".add-songs-list", (list) => list.scrollWidth - list.clientWidth)).toBe(0);
  });

  // The setlist's own rows are `.list-row` too: their styles must not reach these.
  it("has a short title's box, words and key on one line", async () => {
    const tops = await page.$$eval(".add-songs .tick-row", (rows) =>
      rows
        .filter((row) => row.querySelector(".grow")!.textContent === "Mia Too")
        .flatMap((row) => [...row.querySelectorAll("input, .grow, .key-chip")].map((el) => el.getBoundingClientRect()))
        .map((box) => (box.top + box.bottom) / 2),
    );
    expect(tops).toHaveLength(3);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(3);
  });
});

it("a note beside a long title has room for more than a word on each line", async () => {
  await setScreen(page, 1280, 800);
  await openLong(12);
  const widths = await page.$$eval(".setlist-note", (notes) => notes.map((note) => note.getBoundingClientRect().width));
  expect(Math.min(...widths)).toBeGreaterThan(150);
});

it.each([390, 1280])("the numbers of a setlist of a hundred songs stay clear of the titles, at %d px", async (width) => {
  await setScreen(page, width, 844);
  await openLong(102);
  const rows = await wordLines(page, ".setlist-row");
  const [number, title] = rows[100];
  expect(number.words).toMatch(/^101/);
  expect(title.left - number.right).toBeGreaterThanOrEqual(4);
});

/** The open menu or sheet, how many of them there are, and whether the keyboard is in it. */
const opened = () =>
  page.evaluate(() => {
    const open = [...document.querySelectorAll(".bottom-sheet")].filter((el) => el.checkVisibility());
    return { open: open.map((el) => el.getAttribute("aria-label")), focusInIt: open.some((el) => el.contains(document.activeElement)) };
  });

/** Always as a phone: Chrome loads the page again when that changes. */
const turn = (width: number, height: number) => page.setViewport({ width, height, isMobile: true, hasTouch: true });

it("Print lyrics stays as it is when the phone is turned, and on a computer's width", async () => {
  await turn(390, 844);
  await open(gig);
  await fromMenu("Print lyrics");
  for (const [width, height] of [[844, 390], [1280, 800], [390, 844]]) {
    await turn(width, height);
    await settled(page);
    expect(await opened(), `${width} px`).toEqual({ open: ["Print lyrics"], focusInIt: true });
  }
  await press(button("Lyrics only"));
  await page.waitForSelector(".print-editor");
});

it("More stays open when the phone is turned, and gives the focus back once closed", async () => {
  await setScreen(page, 390, 844);
  await open(gig);
  await press(button("More actions"));
  await setScreen(page, 844, 390);
  await settled(page);
  expect(await opened()).toEqual({ open: ["More actions"], focusInIt: true });
  await page.keyboard.press("Escape");
  await expect.poll(() => hasFocus(button("More actions"))).toBe(true);
});

it("More is no menu any more once its actions stand beside the setlist: Tab goes on past them, and the focus stays there", async () => {
  await turn(700, 900);
  await open(gig);
  await press(button("More actions"));
  await (await page.$(".menu-cancel"))!.focus();
  await turn(1000, 700);
  await settled(page);
  expect(await opened()).toEqual({ open: [], focusInIt: false });
  const inActions = () => page.$eval(".gig-actions", (el) => el.contains(document.activeElement));
  expect(await inActions()).toBe(true);
  await (await page.$(button("Delete gig")))!.focus();
  await page.keyboard.press("Tab");
  expect(await inActions()).toBe(false);
  await turn(700, 900);
  await settled(page);
  expect(await opened()).toEqual({ open: [], focusInIt: false });
});

it("More has the focus again when a phone turned with it open is turned back", async () => {
  await turn(700, 900);
  await open(gig);
  await press(button("More actions"));
  await turn(1000, 700);
  await settled(page);
  await turn(700, 900);
  await settled(page);
  expect(await hasFocus(button("More actions"))).toBe(true);
});

/** Moves the page until this button is near its top: still in sight, but what it opens may not be. */
const nearTheTop = (name: string) => page.$eval(button(name), (pressed) => window.scrollBy(0, pressed.getBoundingClientRect().top - 100));

// More stands just above the details, so on a phone they are always in sight when they open. On a computer, where its
// actions stand beside the setlist, the page can be further down.
describe.each([
  { width: 390, height: 500 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
])("what More opens on the page, at $width x $height px", ({ width, height }) => {
  const NAME = ".gig-head h1";
  const PANEL = ".playlist-panel";
  const computer = width >= 900;

  beforeEach(async () => {
    await setScreen(page, width, height);
    await openLong(12);
  });

  async function choose(name: string) {
    await nearTheTop(computer ? name : "More actions");
    await (computer ? press(button(name)) : fromMenu(name));
  }

  /** Waits until this has the focus. All of `shows` is in sight then. */
  async function goesTo(part: string, shows = part) {
    await expect.poll(() => page.$(part).then((el) => !!el && hasFocus(part))).toBe(true);
    await settled(page);
    expect(await inSight(shows)).toEqual([true]);
  }

  it.each(["Cancel", "Save"])("Edit details gets the focus, and the gig's name after %s", async (done) => {
    await choose("Edit details");
    await goesTo(".gig-details h1");
    await page.locator(".gig-details input").fill("Another Made Up Gig");
    // On a phone this low the form's end is only in sight with its start out of sight.
    await page.$eval(".gig-details .gig-fields > .row", (end) => window.scrollBy(0, end.getBoundingClientRect().bottom - innerHeight + 80));
    expect(await inSight(".gig-details h1")).toEqual([computer]);
    await press(button(done));
    // Not a press by Puppeteer, so soon after the other: a double tap's second doesn't answer.
    if (done === "Cancel") await page.waitForSelector(button("Throw away")).then((yes) => yes!.evaluate((yes) => (yes as HTMLElement).click()));
    await goesTo(NAME);
  });

  it("Import Playlist gets the focus, and the setlist after Cancel", async () => {
    await choose("Import Playlist");
    await goesTo(PANEL, `${PANEL} [type="url"]`);
    await press(`${PANEL} ${button("Cancel")}`);
    await goesTo(".gig-setlist h2");
  });
});

it.each([
  { name: "Edit details", part: ".gig-details h1" },
  { name: "Import Playlist", part: '.playlist-panel [type="url"]' },
])("pressed in Safari beside the setlist, $name brings what it opens into sight", async ({ name, part }) => {
  await setScreen(page, 1280, 800);
  await openLong(12);
  await nearTheTop(name);
  await pressInSafari(button(name));
  await page.waitForSelector(part);
  await settled(page);
  // The focus isn't lost there, so nothing else moves the page.
  expect(await hasFocus("#gig-actions")).toBe(true);
  expect(await inSight(part)).toEqual([true]);
});

it.each([
  { width: 390, height: 500 },
  { width: 844, height: 390 },
])("an import that is done leaves the page and the focus where someone is typing, at $width x $height px", async ({ width, height }) => {
  const NAME = ".gig-details input";
  await setScreen(page, width, height);
  await answers(page, "/songs/batch", JSON.stringify([{ id: "new", title: "A Made Up Song", artist: "Nobody", content: "" }]));
  const come = await holdAddress(page, "/songs/batch");
  await openLong(12);
  await pasteSongs();
  await fromMenu("Edit details");
  await press(button("Add 1 song"));
  await page.locator(NAME).fill("Another Made Up Gig");
  await settled(page);
  expect((await inSight(NAME))[0]).toBe(true);
  const top = () => page.$eval(NAME, (name) => Math.round(name.getBoundingClientRect().top));
  const before = await top();
  await come();
  await gone(page, ".playlist-panel");
  await settled(page);
  expect(await top()).toBe(before);
  expect(await hasFocus(NAME)).toBe(true);
});

it.each([
  { where: "on the gig's page", path: gig },
  { where: "on Gigs", path: "/" },
])("the pin stands beside the first line of a place that takes more lines, $where", async ({ path }) => {
  await setScreen(page, 390, 844);
  const location = "The Hall Of A Made Up Village In The Hills, up the stairs behind the bakery and then left at the fountain";
  const moved = (one: Gig) => ({ ...one, location });
  await changed((path, json) => {
    if (path.endsWith("/gigs")) return JSON.stringify((JSON.parse(json) as Gig[]).map(moved));
    return path.endsWith(gig()) ? JSON.stringify(moved(JSON.parse(json) as Gig)) : json;
  });
  await open(path);
  await page.waitForSelector(".gig-facts");
  await settled(page);
  const places = await page.$$eval(".gig-facts > span:last-child", (places) =>
    places.map((place) => {
      const words = document.createRange();
      words.selectNodeContents(place.lastChild!);
      const lines = [...words.getClientRects()];
      const pin = place.querySelector("svg")!.getBoundingClientRect();
      return { lines: lines.length > 1, fromFirst: Math.abs((pin.top + pin.bottom - lines[0].top - lines[0].bottom) / 2) <= 1 };
    }),
  );
  expect(places.length).toBeGreaterThan(0);
  expect(places).toEqual(places.map(() => ({ lines: true, fromFirst: true })));
});

it("with More or Print lyrics open, only the setlist goes on paper with the browser's own Print", async () => {
  await setScreen(page, 390, 844);
  await open(gig);
  const onPaper = async () => {
    await page.emulateMediaType("print");
    const shown = await page.$$eval("main.gig-page > *, .bottom-sheet, .sheet-backdrop, .topbar", (parts) => parts.filter((el) => el.checkVisibility() && el.getBoundingClientRect().height > 0).map((el) => el.className));
    await page.emulateMediaType("screen");
    return shown;
  };
  await press(button("More actions"));
  expect(await onPaper()).toEqual(["print-setlist"]);
  await press(button("Print lyrics"));
  await page.waitForSelector(".print-lyrics-sheet");
  expect(await onPaper()).toEqual(["print-setlist"]);
});

describe.each([
  { width: 390, height: 844 },
  { width: 1280, height: 720 },
])("a save that fails while the setlist and the details are both edited, at $width x $height px", ({ width, height }) => {
  const NAME = ".gig-details input";
  /** Not a press by Puppeteer, which may scroll first. */
  const click = (selector: string) => page.$eval(selector, (el) => (el as HTMLElement).click());

  beforeEach(async () => {
    await setScreen(page, width, height);
    await noSignalFor("PUT", /\/gigs\//);
    await openLong(40);
    await press(button("Edit setlist"));
    await fromMenu("Edit details");
    await page.waitForSelector(NAME);
  });

  it("is said in the details' form when it was the details, in sight, also the second time", async () => {
    await page.locator(NAME).fill("Another Made Up Gig");
    await failsInSight({ within: ".gig-details" });
    expect(await page.$$(".gig-page [role='alert']")).toHaveLength(1);
  });

  it("leaves the songs where they are when it was the setlist, whose Save is always in sight", async () => {
    await click(".add-break");
    await page.evaluate(() => window.scrollTo(0, 1500));
    await settled(page);
    // Not how far it is scrolled: a message that pushes the songs down has Chrome scroll along.
    const lastSong = () => page.$$eval(".gig-setlist .setlist-line", (lines) => Math.round(lines.at(-1)!.getBoundingClientRect().top));
    const before = await lastSong();
    await click(button("Save setlist"));
    await page.waitForSelector('.save-bar [role="alert"]');
    await settled(page);
    expect(await lastSong()).toBe(before);
    expect(await inSight(".save-bar .note-text")).toEqual([true]);
  });
});

it.each([
  { choice: "Lyrics + chords", chords: ["G", "Am", "D7"] },
  { choice: "Lyrics only", chords: [] },
])("$choice puts only the gig's lyrics on paper, with chords or without as asked", async ({ choice, chords }) => {
  await setScreen(page, 390, 844);
  await open(gig);
  await fromMenu("Print lyrics");
  await press(button(choice));
  await page.waitForSelector(".print-editor");
  await page.emulateMediaType("print");
  const paper = await page.evaluate(() => {
    const written: Element[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) if (/\S/.test(text.textContent!) && text.parentElement!.checkVisibility()) written.push(text.parentElement!);
    const words = (part: string) => written.filter((el) => el.matches(`.pe-song ${part}`)).map((el) => el.textContent!.trim());
    return {
      titles: words(".print-song-title"),
      chords: [...new Set(words(".chord"))],
      // The end of each song's last line.
      lastLines: words("*").filter((words) => /(^| )24$/.test(words)).length,
      besides: written.filter((el) => !el.closest(".pe-song")).map((el) => el.textContent),
    };
  });
  await page.emulateMediaType("screen");
  expect(paper).toEqual({ titles: [1, 2, 3].map((n) => `Made Up Song With A Long Title ${n}`), chords, lastLines: 3, besides: [] });
});

it("the photo that stays in sight until the next one is there fills its place: the gig's, and its HQ's round one", async () => {
  await open(gig);
  await page.waitForSelector(".hq-photo.gig-cover");
  const drawn = await page.$$eval(".hq-photo.gig-cover, .topbar .hq-photo.round", (photos) =>
    photos.map((photo) => {
      const { backgroundSize, backgroundPosition } = getComputedStyle(photo);
      return `${backgroundSize} at ${backgroundPosition}`;
    }),
  );
  expect(drawn).toEqual(["cover at 50% 50%", "cover at 50% 50%"]);
});

it("a photo is said to be saving until it is in sight, not only until the gig is saved", async () => {
  await page.evaluateOnNewDocument(() => {
    const real = window.fetch;
    window.fetch = async (path, init) => {
      if (init?.method === "POST") return Response.json({ id: "square" });
      if (init?.method === "PUT") return Response.json({ ...(await (await real(path)).json()), ...JSON.parse(String(init.body)) });
      return real(path, init);
    };
  });
  let come = () => {};
  const photo = new Promise<void>((done) => (come = done));
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (request.url().endsWith("/covers/square")) await photo;
    await request.continue().catch(() => {});
  });
  await open(gig);
  await press(button("More actions"));
  await pickPhoto(page);
  await page.waitForSelector('.gig-head img[src$="/covers/square"]');
  const said = () => page.$$eval(".gig-notes .note-text", (notes) => notes.map((note) => note.textContent));
  expect(await said()).toEqual(["Saving the photo…"]);
  come();
  await expect.poll(said).toEqual([]);
});

describe.each([
  { width: 360, height: 640 },
  { width: 844, height: 390 },
  { width: 1280, height: 440 },
])("a photo chosen far down the page, at $width x $height px", ({ width, height }) => {
  const NOTES = ".gig-notes .note";
  const said = () => page.$$eval(NOTES, (notes) => notes.map((note) => note.querySelector(".note-text")!.textContent));

  async function choosePhoto() {
    await setScreen(page, width, height);
    await openLong(12);
    if (width < 900) {
      await nearTheTop("More actions");
      await press(button("More actions"));
    }
    const input = await page.waitForSelector(PHOTO_BUTTON);
    // On a computer it stands beside the setlist, which can be further down than what is said.
    await page.evaluate(() => window.scrollTo(0, 600));
    await (input as ElementHandle<HTMLInputElement>).uploadFile("public/logo-192.png");
  }

  it("says that it is being saved in sight", async () => {
    await neverSends(page);
    await choosePhoto();
    await page.waitForSelector(NOTES);
    await settled(page);
    expect(await said()).toEqual(["Saving the photo…"]);
    expect(await inSight(NOTES)).toEqual([true]);
  });

  it("says that it isn't saved in sight, also when Try again fails too", async () => {
    await noSignalFor("POST", /\/covers$/);
    await choosePhoto();
    for (const time of ["first", "second"]) {
      await expect.poll(() => said(), { message: `the ${time} time` }).toEqual(["Can't reach the server. Check your connection.", "Your new cover photo isn't saved."]);
      await settled(page);
      await expect.poll(() => inSight(NOTES), { message: `the ${time} time` }).toEqual([true, true]);
      expect(await sideways()).toBe(0);
      const again = await page.waitForSelector(`.gig-notes ${button("Try again")}`);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await again!.evaluate((again) => (again as HTMLElement).click());
    }
  });
});

// With made-up data, but with Chrome's own mouse, finger and keys: jsdom has no places to drag between.
describe.each([
  { by: "the mouse", width: 1280, height: 800 },
  { by: "a finger", width: 390, height: 844 },
  { by: "the keyboard", width: 1280, height: 800 },
])("a setlist row is dragged by $by", ({ by, width, height }) => {
  const GRIP = ".setlist-edit .drag-handle";
  const titles = () => page.$$eval(".setlist-edit .setlist-title", (all) => all.map((one) => one.textContent));
  /** Everything said so far: one message replaces the last at once, so reading what is there now would miss some. */
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  const hears = (words: RegExp) => expect.poll(said).toContainEqual(expect.stringMatching(words));
  const listen = () =>
    page.evaluate(() => {
      const said: string[] = [];
      Object.assign(window, { said });
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          const region = (target instanceof Element ? target : target.parentElement)?.closest('[id^="DndLiveRegion"]');
          if (region?.textContent) said.push(region.textContent);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

  it("to the next place, and says so", async () => {
    await setScreen(page, width, height);
    await open(gig);
    await press(button("Edit setlist"));
    await page.waitForSelector(GRIP);
    await settled(page);
    await listen();
    const [first, second] = await titles();

    if (by === "the keyboard") {
      await page.focus(GRIP);
      await page.keyboard.press("Space");
      await hears(/^Picked up .+, 1 of \d+\.$/);
      // That is said before the drag library listens for arrows, and an arrow sent sooner is lost. It starts listening in a
      // timer of no length, set during that Space. Timers go off in the order they are set, so this one goes off later.
      await page.evaluate(() => new Promise((next) => setTimeout(next)));
      await page.keyboard.press("ArrowDown");
      await hears(/, 2 of \d+\.$/);
      await page.keyboard.press("Space");
    } else {
      const rows = await page.$$eval(".setlist-edit > li", (all) => all.map((row) => row.getBoundingClientRect().height));
      const { x, y } = (await (await page.$(GRIP))!.boundingBox())!;
      const [from, to] = [{ x: x + 10, y: y + 20 }, { x: x + 10, y: y + 20 + rows[1] }];
      if (by === "the mouse") {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 10 });
        await hears(/, 2 of \d+\.$/);
        await page.mouse.up();
      } else {
        const finger = await page.touchscreen.touchStart(from.x, from.y);
        for (let step = 1; step <= 10; step++) await finger.move(from.x, from.y + ((to.y - from.y) * step) / 10);
        await hears(/, 2 of \d+\.$/);
        await finger.end();
      }
    }

    await hears(/^Dropped .+, 2 of \d+\.$/);
    expect((await titles()).slice(0, 2)).toEqual([second, first]);
  });
});

/** Edit setlist on a computer: `length` songs in the setlist of the hundred and more that are in Songs. */
async function editAmongMany(length: number, { playing = false, bandKey = "" } = {}) {
  const songs = Array.from({ length: length + 100 }, (_, i) => ({ id: `s${i}`, title: `Made Up Song ${i + 1}`, artist: "", originalKey: "F#m", bandKey, hasChords: true }));
  // Before any answer is rewritten: that would read the recording as text.
  if (playing) await playRecording();
  await changed((path, json) => {
    if (path.endsWith("/songs")) return JSON.stringify(songs);
    if (!path.endsWith(gig())) return json;
    return JSON.stringify({ ...(JSON.parse(json) as Gig), setlist: songs.slice(0, length).map(({ id }) => ({ type: "song", songId: id })) } satisfies Gig);
  });
  await (playing ? goTo(gig()) : open(gig));
  await editSetlist();
  await page.waitForSelector(".add-side .tick-row");
  await settled(page);
}

// As in the prototype, where all of a short set and what goes under it are in one screen.
it("has Add set break in sight under seven songs and a break, on a computer", async () => {
  await setScreen(page, 1280, 800);
  await editAmongMany(7);
  await press(".add-break");
  await page.evaluate(() => scrollTo(0, 0));
  expect(await page.evaluate(() => document.querySelector(".add-break")!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(800);
});

// On a screen where the card goes by with the page: where it stays in sight, what it clips of itself hides the fault.
it("the songs that can be added scroll in their list, and make the page no longer", async () => {
  await setScreen(page, 1280, 600);
  await editAmongMany(7);
  const past = await page.evaluate(() => document.documentElement.scrollHeight - Math.max(innerHeight, document.querySelector("main")!.getBoundingClientRect().bottom + scrollY));
  expect(past).toBeLessThanOrEqual(1);
});

/** Takes a song out and saves, which meets no signal or a bandmate's change, so that the save's message is there. */
async function saveFails(met: "no signal" | "a conflict") {
  await page.evaluate((conflict) => {
    window.fetch = () =>
      conflict
        ? Promise.resolve(new Response(JSON.stringify({ message: "Someone else changed this gig.", current: { id: "x" } }), { status: 409, headers: { "content-type": "application/json" } }))
        : Promise.reject(new TypeError("no signal"));
  }, met === "a conflict");
  await press(".setlist-edit .remove-btn");
  await press(button("Save setlist"));
  await page.waitForSelector(".save-head [role=alert]");
  await settled(page);
}

// 440: the card goes by with the page. 641 and 781: the lowest on which it stays in sight, without and with a recording.
describe.each(["nothing", "no signal", "a conflict"] as const)("Add songs beside the list, when Save met %s", (met) => {
  describe.each([false, true])("with a recording playing: %s", (playing) => {
    it.each([440, 641, 690, 781])("shows a song and holds its button, which can be reached, on a screen %d px high", async (height) => {
      await setScreen(page, 1280, height);
      await editAmongMany(12, { playing });
      if (met !== "nothing") await saveFails(met);
      // At the top of the page, half way down and at its end.
      for (const part of [0, 0.5, 1]) {
        const wrong = await page.evaluate((part) => {
          scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * part);
          const card = document.querySelector(".add-side")!;
          const add = card.querySelector<HTMLElement>(".add-songs-foot > .btn")!;
          const hit = (el: Element) => {
            const { left, right, top, bottom } = el.getBoundingClientRect();
            return [top + 2, bottom - 2].every((y) => el.contains(document.elementFromPoint((left + right) / 2, y)));
          };
          const out: string[] = [];
          if (card.scrollHeight > card.clientHeight + 1 && getComputedStyle(card).overflowY === "visible") out.push(`sticks out by ${card.scrollHeight - card.clientHeight}`);
          // The page may be scrolled to the songs, never the card: what it scrolls doesn't look as if it did.
          card.querySelector(".add-songs-list")!.scrollIntoView({ block: "nearest" });
          if (![...card.querySelectorAll(".tick-row")].some(hit)) out.push("no whole song can be seen");
          add.scrollIntoView({ block: "nearest" });
          if (card.scrollTop) out.push("the card had to be scrolled");
          if (!hit(add)) out.push("the button is covered or off the screen");
          return out;
        }, part);
        expect(wrong, `${part} of the way down`).toEqual([]);
      }
    });
  });
});

/** Tabs from the search box through `count` songs and back, and says which of the tick boxes were out of sight. */
async function tabThroughSongs(count: number) {
  await page.focus(".add-side input[type=search]");
  const hidden: string[] = [];
  for (const back of [false, true]) {
    if (back) await page.keyboard.down("Shift");
    for (let i = back ? 1 : 0; i < count; i++) {
      await page.keyboard.press("Tab");
      const wrong = await page.evaluate(() => {
        const box = document.activeElement!;
        const { left, right, top, bottom } = box.getBoundingClientRect();
        const seen = [top + 1, bottom - 1].every((y) => document.elementFromPoint((left + right) / 2, y) === box);
        return box.matches(".tick-row input") && seen ? "" : box.closest("label, button")?.textContent;
      });
      if (wrong) hidden.push(`${back ? "back" : "on"} ${i + 1}: ${wrong}`);
    }
    if (back) await page.keyboard.up("Shift");
  }
  return hidden;
}

describe.each([641, 690, 781])("Tab through the songs to add, a recording playing, on a screen %d px high", (height) => {
  beforeEach(async () => {
    await setScreen(page, 1366, height);
    await editAmongMany(12, { playing: true });
  });

  it("keeps each box in sight", async () => {
    expect(await tabThroughSongs(10)).toEqual([]);
  });

  it("keeps each box in sight under a conflict's message", async () => {
    await saveFails("a conflict");
    expect(await tabThroughSongs(10)).toEqual([]);
  });
});

it("Tab keeps each box above Add songs where the card has so little room that it scrolls too", async () => {
  await setScreen(page, 1280, 800);
  await editAmongMany(12);
  await page.addStyleTag({ content: ".add-side { max-height: 200px }" });
  expect(await tabThroughSongs(10)).toEqual([]);
});

// The tint that fades out of a row just added is movement: on a phone set to less of it, the tint stays.
it("marks the songs and set breaks just added where less movement is asked for", async () => {
  await setScreen(page, 1280, 800);
  await setMotion(page, "reduce");
  // With a key the band plays in, whose chip is the colour of the tint.
  await editAmongMany(3, { bandKey: "F#m" });
  await press(".add-side .tick-row");
  await press(".add-side .add-songs-foot button");
  await page.waitForSelector(".setlist-edit .fresh");
  await settled(page);
  /** What each row is seen on: the first ground up from its title that isn't clear. */
  const grounds = await page.$$eval(".setlist-edit .setlist-title", (titles) =>
    titles.map((title) => {
      let at: Element = title;
      while (getComputedStyle(at).backgroundColor === "rgba(0, 0, 0, 0)") at = at.parentElement!;
      return getComputedStyle(at).backgroundColor;
    }));
  const chip = await page.$eval(".setlist-edit .fresh .key-chip", (el) => getComputedStyle(el).backgroundColor);
  await press(".add-break");
  await page.waitForSelector(".setlist-edit .setlist-break.fresh");
  await settled(page);
  const addedBreak = await page.$eval(".setlist-edit .setlist-break.fresh", (el) => getComputedStyle(el).backgroundColor);
  await setMotion(page, "no-preference");
  expect(grounds).toHaveLength(4);
  expect(new Set(grounds.slice(0, 3)).size).toBe(1);
  expect(grounds[3]).not.toBe(grounds[0]);
  expect(chip, "the key's chip on the tinted row").not.toBe(grounds[3]);
  expect(addedBreak, "a set break just added").toBe(grounds[3]);
});
