import { beforeEach, describe, expect, it } from "vitest";
import type { Gig, SongSummary } from "../../src/shared/types";
import { answers, button, setScreen, settled, wordLines } from "./chrome";
import { hasFocus, open, page, press, sideways, usePhone } from "./coveredPhone";
import { changed, fromMenu, gig } from "./focusPages";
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
const brokenWords = () =>
  page.$$eval(".gig-page .setlist-row, .gig-head", (parts) =>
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
