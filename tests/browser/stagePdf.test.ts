import { expect, inject, it } from "vitest";
import type { Gig } from "../../src/shared/types";
import { answers, button, setScreen, settled } from "./chrome";
import { badButtons, hasFocus, look, open, page, press, usePhone } from "./coveredPhone";
import { changed, fromMenu, gig, withOffline } from "./focusPages";
import { UNBROKEN_NAME } from "./server";

usePhone();

const SHEET = ".stage-pdf-sheet";
const SCREENS = [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 899, height: 800 }, { width: 900, height: 800 }, { width: 1280, height: 440 }];

/**
 * Opens the sheet of a gig with `length` songs with long names. Each is `sung`: without lyrics or chords, out of reach, or
 * never there, except the first one of those.
 */
async function openSheet(length: number, sung: "empty" | "no signal" | "waiting") {
  const songs = Array.from({ length }, (_, i) => ({ id: `n${i}`, title: i % 2 ? UNBROKEN_NAME : `Made Up Song With A Long Title ${i}`, artist: "", originalKey: "", bandKey: "", hasChords: false }));
  await answers(page, "/songs", JSON.stringify(songs));
  await page.evaluateOnNewDocument((sung) => {
    const real = window.fetch;
    window.fetch = (path, init) => {
      const id = /\/songs\/(n\d+)$/.exec(String(path))?.[1];
      if (!id) return real(path, init);
      if (sung === "no signal") return Promise.reject(new TypeError("Failed to fetch"));
      if (sung === "waiting" && id !== "n0") return new Promise(() => {});
      return Promise.resolve(Response.json({ id, title: id, artist: "", sourceUrl: null, originalKey: "", bandKey: "", capo: 0, content: "", updatedAt: "x" }));
    };
  }, sung);
  await changed((path, json) => (path.endsWith(gig()) ? JSON.stringify({ ...(JSON.parse(json) as Gig), setlist: songs.map(({ id }) => ({ type: "song", songId: id })) } satisfies Gig) : json));
  await withOffline();
  await open(gig);
  await page.waitForSelector(".setlist-row");
  await (page.viewport()!.width < 900 ? fromMenu("Save stage PDF") : press(button("Save stage PDF")));
  await page.waitForSelector(SHEET);
}

const makePdf = () => press(`${SHEET} ${button("Save stage PDF")}`);

/** Whether each of `parts` is all in sight in the sheet, which has nothing past its sides. */
async function inSheet(...parts: string[]) {
  await settled(page);
  expect((await look(SHEET)).problems).toEqual([]);
  expect(await badButtons(SHEET)).toEqual([]);
  return page.$eval(
    SHEET,
    (sheet, parts) => {
      const its = sheet.getBoundingClientRect();
      const seen = parts.map((part) => {
        const { top, bottom, height } = sheet.querySelector(part)!.getBoundingClientRect();
        return height > 0 && top >= Math.max(0, its.top) && bottom <= Math.min(innerHeight, its.bottom);
      });
      return { seen, sideways: sheet.scrollWidth - sheet.clientWidth };
    },
    parts,
  );
}

it.each(SCREENS)("at $width x $height, how far the PDF is stands beside its ring, with Cancel under it", async ({ width, height }) => {
  await setScreen(page, width, height);
  await openSheet(100, "waiting");
  await makePdf();
  await page.waitForFunction((sheet) => document.querySelector(`${sheet} [role="progressbar"]`)?.getAttribute("aria-valuenow") === "1", {}, SHEET);
  expect(await inSheet(".ring", ".ring + [role=status] p", ".btn")).toEqual({ seen: [true, true, true], sideways: 0 });
  const [ring, words, cancel] = await page.$$eval(`${SHEET} :is(.ring, .ring + [role=status] p, .stage-save .btn)`, (parts) => parts.map((part) => part.getBoundingClientRect().toJSON() as DOMRect));
  expect(words.left).toBeGreaterThanOrEqual(ring.right + 12);
  expect(Math.abs((words.top + words.bottom) / 2 - (ring.top + ring.bottom) / 2)).toBeLessThanOrEqual(1);
  expect(cancel.top).toBeGreaterThanOrEqual(ring.bottom + 8);
  expect(cancel.width).toBeGreaterThanOrEqual(words.right - ring.left);
  expect(await hasFocus(`${SHEET} .stage-save .btn`)).toBe(true);
});

it("the ring and its bolt are blue in light and yellow in dark, with no yellow button beside them", async () => {
  await openSheet(3, "waiting");
  await makePdf();
  await page.waitForSelector(`${SHEET} .ring-fill`);
  const drawn = await page.$eval(SHEET, (sheet) => ({
    ring: getComputedStyle(sheet.querySelector(".ring-fill")!).stroke,
    bolt: getComputedStyle(sheet.querySelector(".ring .bolt")!).color,
    yellowButtons: sheet.querySelectorAll(".btn.primary").length,
  }));
  const colour = { light: "rgb(15, 106, 130)", dark: "rgb(255, 242, 0)" }[inject("look")];
  expect(drawn).toEqual({ ring: colour, bolt: colour, yellowButtons: 0 });
});

it.each(SCREENS)("at $width x $height, the question names every song without lyrics or chords, with its answers beside each other", async ({ width, height }) => {
  await setScreen(page, width, height);
  await openSheet(4, "empty");
  await makePdf();
  await page.waitForSelector(`${SHEET} ${button("Make PDF")}`);
  expect((await inSheet()).sideways).toBe(0);
  expect(await page.$eval(`${SHEET} .stage-save > p`, (question) => question.textContent)).toBe(
    `Made Up Song With A Long Title 0, ${UNBROKEN_NAME}, Made Up Song With A Long Title 2 and ${UNBROKEN_NAME} have no lyrics or chords yet. Make the PDF anyway?`,
  );
  const [cancel, make] = await page.$$eval(`${SHEET} .stage-save .btn`, (parts) => parts.map((part) => part.getBoundingClientRect().toJSON() as DOMRect));
  expect(make.top).toBe(cancel.top);
  expect(make.width).toBeCloseTo(cancel.width, 0);
  expect(await inSheet(".stage-save .btn", ".stage-save .btn + .btn")).toEqual({ seen: [true, true], sideways: 0 });
  expect(await hasFocus(`${SHEET} .stage-save .btn`)).toBe(true);
});

it.each(SCREENS)("at $width x $height, a PDF that failed says so in sight with Try again", async ({ width, height }) => {
  await setScreen(page, width, height);
  await openSheet(1, "no signal");
  await makePdf();
  await page.waitForSelector(`${SHEET} [role="alert"]`);
  expect(await inSheet("[role=alert]", ".btn.primary")).toEqual({ seen: [true, true], sideways: 0 });
  expect(await hasFocus(`${SHEET} .btn.primary`)).toBe(true);
});

it.each([
  ...SCREENS.map((screen) => ({ ...screen, what: "that none of a hundred songs could load", sung: "no signal" as const, words: '[role="alert"]' })),
  { width: 360, height: 640, what: "a question about a hundred songs", sung: "empty" as const, words: ".stage-save > p" },
])("at $width x $height, $what is read from its start", async ({ width, height, sung, words }) => {
  await setScreen(page, width, height);
  await openSheet(100, sung);
  await makePdf();
  await page.waitForSelector(`${SHEET} ${words}`);
  await settled(page);
  const [sheet, top] = await page.$$eval(`${SHEET}, ${SHEET} ${words}`, (parts) => parts.map((part) => part.getBoundingClientRect().top));
  expect(top).toBeGreaterThanOrEqual(sheet);
  expect(top).toBeLessThan(height - 60);
  expect((await inSheet()).sideways).toBe(0);
});
