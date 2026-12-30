import { describe, expect, it } from "vitest";
import { answers, button, loseSignal, setScreen, settled } from "./chrome";
import { answerSong, app, barStays, editSetlist, open, page, playRecording, goTo, press, sideways, usePhone } from "./coveredPhone";
import { PERSON } from "./server";

// How the song form is laid out: what stays in sight, what is beside what, and how much room the chords have.

usePhone();

const edit = (n = 0) => `/songs/${app.songIds[n]}/edit`;
const boxOf = (selector: string) => page.$eval(selector, (el) => el.getBoundingClientRect().toJSON() as DOMRect);
const CHORDS = "textarea.sheet-input";
const IMPORT = ".import-row .btn";

async function openAt(width: number, height: number, path = edit(), ready = CHORDS) {
  await setScreen(page, width, height);
  await open(path);
  await page.waitForSelector(ready);
  await settled(page);
}

describe("the song form on a phone", () => {
  it.each([
    { where: "upright", width: 375, height: 667 },
    { where: "held sideways, where the top bar scrolls away", width: 667, height: 375 },
    { where: "upright, access lost", width: 375, height: 667, lost: true },
    { where: "held sideways, access lost", width: 667, height: 375, lost: true },
  ])("keeps its tabs in sight, right under what else stays there ($where)", async ({ width, height, lost }) => {
    if (lost) app.answerMe({ ...PERSON, hqs: [] });
    await openAt(width, height, lost ? "/songs/new" : edit(), lost ? ".access-bar" : ".form-tabs");
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    const tabs = await boxOf(".form-tabs");
    expect(await page.evaluate(() => scrollY), "scrolled").toBeGreaterThan(60);
    expect(Math.abs(tabs.top - (lost ? (await boxOf(".access-bar")).bottom : await barStays()))).toBeLessThanOrEqual(1);
    expect([tabs.left, tabs.right]).toEqual([0, width]);
  });

  it("shows no more of the chords box than there is room for between the bars, held sideways", async () => {
    await openAt(667, 375, edit(), ".form-tabs");
    await press(button("Chords", "tab"));
    await page.$eval(CHORDS, (box) => box.scrollIntoView({ block: "start", behavior: "instant" }));
    const chords = await boxOf(CHORDS);
    expect(chords.top).toBeGreaterThanOrEqual((await boxOf(".form-tabs")).bottom);
    expect(chords.bottom).toBeLessThanOrEqual((await boxOf(".save-bar")).top);
  });

  it.each([
    { view: "Write", stops: ["Chords", "Link", "Import"] },
    { view: "Preview", stops: ["Preview", "Link", "Import"] },
  ])("has the keyboard go down the page as it is seen, in $view", async ({ view, stops }) => {
    await openAt(390, 844, edit(), ".form-tabs");
    await press(button("Chords", "tab"));
    await press(button(view));
    // Import is off without a link.
    await page.locator('#song-panel-chords [type="url"]').fill("https://tabs.ultimate-guitar.com/tab/made-up");
    await page.focus(button("Bigger editor text"));
    const at: { name: string; top: number }[] = [];
    for (const _ of stops) {
      await page.keyboard.press("Tab");
      at.push(await page.evaluate(() => {
        const el = document.activeElement as HTMLInputElement;
        return { name: el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? el.textContent!, top: el.getBoundingClientRect().bottom + scrollY };
      }));
    }
    expect(at.map(({ name }) => name)).toEqual(stops);
    expect(at.map(({ top }) => top)).toEqual(at.map(({ top }) => top).sort((a, b) => a - b));
  });
});

/** Whether the whole of it can be read: in the window, and under nothing. */
const inSight = (selector: string) =>
  page.waitForSelector(selector).then(() =>
    page.$eval(selector, (el) => {
      const { left, top, bottom } = el.getBoundingClientRect();
      return [top + 2, bottom - 2].every((y) => el.contains(document.elementFromPoint(left + 20, y)));
    }),
  );
const FAILED = ".note.bad";
const VIDEO = '.reference-videos-editor [type="url"]';
/** Types in a box with the keyboard: it stands at the end of what is in sight then. */
async function typeIn(box: string, words: string) {
  await page.$eval(box, (el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
  await page.focus(box);
  await page.keyboard.type(words);
}

describe.each([
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 667, height: 375 },
  { width: 1000, height: 800 },
  { width: 1280, height: 440 },
])("what went wrong on the song form is said in sight ($width x $height)", ({ width, height }) => {
  const openTab = async (name: string) => void (width < 900 && (await press(button(name, "tab"))));

  it("a failed Import, again when it fails once more", async () => {
    await answers(page, "/import");
    await openAt(width, height, edit(), ".form-tabs");
    await openTab("Chords");
    await page.locator('#song-panel-chords [type="url"]').fill("https://tabs.ultimate-guitar.com/tab/made-up");
    for (const time of ["first", "second"]) {
      await page.$eval(IMPORT, (el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
      await press(button("Import"));
      expect(await inSight(FAILED), `the ${time} time`).toBe(true);
    }
  });

  it("a failed Import of a new song", async () => {
    await answers(page, "/import");
    await openAt(width, height, "/songs/new", ".form-tabs");
    await openTab("Chords");
    await page.locator('#song-panel-chords [type="url"]').fill("https://tabs.ultimate-guitar.com/tab/made-up");
    await press(button("Import"));
    expect(await inSight(FAILED)).toBe(true);
  });

  it("a Delete song that failed", async () => {
    await openAt(width, height, edit(), ".form-tabs");
    await press(button("Delete song"));
    await loseSignal(page);
    // With the key: a press this soon is taken for the second tap of a double tap.
    await page.focus(".question-sheet .danger");
    await page.keyboard.press("Enter");
    expect(await inSight(FAILED)).toBe(true);
  });

  it("a video link that isn't one", async () => {
    await openAt(width, height, "/songs/new", ".form-tabs");
    await openTab("Links");
    await typeIn(VIDEO, "from Mia");
    expect(await inSight("#song-video-error")).toBe(true);
  });
});

const LONG_LINE = "[ch]G[/ch] ".repeat(60).trim();
it.each([360, 899, 900, 1280])("a chord line longer than its box scrolls inside it, never the form (%d px)", async (width) => {
  await answerSong({ content: `[Verse]\n${LONG_LINE}\n${"madeupwords".repeat(20)}` });
  await openAt(width, 800, "/songs/s1/edit", ".save-bar");
  if (width < 900) await press(button("Chords", "tab"));
  for (const [view, box] of [["Write", CHORDS], ["Preview", ".chords-scroll"]]) {
    if (width < 900) await press(button(view));
    const [inside, its, ends] = await page.$eval(box, (el) => [el.scrollWidth, el.clientWidth, [el, el.closest(".form-panel")!].map((part) => part.getBoundingClientRect().right)] as const);
    expect(inside, view).toBeGreaterThan(its);
    expect(Math.max(...ends), view).toBeLessThanOrEqual(width - 16);
  }
  expect(await sideways()).toBe(0);
});

describe("the song form on a computer", () => {
  it.each([
    { width: 900, beside: false },
    { width: 1199, beside: false },
    { width: 1200, beside: true },
    { width: 1280, beside: true },
  ])("has the boxes on the left, and the preview beside the chords from 1200 px ($width px)", async ({ width, beside }) => {
    await openAt(width, 800);
    const [left, chords, preview] = await Promise.all([".song-left", ".chords-work", ".chords-preview"].map(boxOf));
    expect(left.right).toBeLessThan(chords.left);
    expect(beside ? preview.left > chords.right && preview.top === chords.top : preview.top > chords.bottom && preview.left === chords.left).toBe(true);
  });

  it.each([
    { width: 1280, height: 800 },
    { width: 1280, height: 1100 },
    { width: 1280, height: 440 },
    { width: 1280, height: 800, plays: true },
    { width: 1280, height: 440, plays: true },
  ])("has the chords as high as the window leaves room for, with Import in reach ($width x $height, playing: $plays)", async ({ width, height, plays }) => {
    await setScreen(page, width, height);
    if (plays) await playRecording();
    await (plays ? goTo(edit()) : open(edit()));
    await page.waitForSelector(CHORDS);
    const lowest = plays ? (await boxOf(".now-playing")).top : height;
    /** Where the writing starts and Import ends, with the page scrolled this far. */
    const scrolledTo = async (top: number) => {
      await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), top);
      return { heading: (await boxOf(".save-head")).bottom, starts: (await boxOf(CHORDS)).top, chords: await boxOf(".panel-chords"), ends: (await boxOf(IMPORT)).bottom, scrolled: await page.evaluate(() => scrollY) };
    };
    const first = await scrolledTo(0);
    expect(first.starts).toBeGreaterThan(first.heading);
    expect(lowest - first.starts, "of the writing in sight").toBeGreaterThan(60);
    // Import comes in sight as soon as the page has moved by what was cut off, not only at the page's end.
    const cutOff = Math.max(0, first.ends + 20 - lowest);
    const next = await scrolledTo(cutOff);
    expect([next.scrolled, next.ends < lowest]).toEqual([Math.round(cutOff), true]);
    const last = await scrolledTo(100_000);
    expect(last.ends).toBeLessThan(lowest);
    expect(last.chords.bottom).toBeLessThanOrEqual(lowest);
    // Room for all of it: then it is as high as that room, and stays put.
    if (last.chords.height > 500) {
      expect(last.chords.top).toBeGreaterThanOrEqual(last.heading - 1);
      expect(lowest - last.chords.bottom).toBeLessThan(40);
      expect(last.chords.top - last.heading).toBeLessThan(40);
    } else expect(lowest - last.heading).toBeLessThan(500 + 40);
  });
});

it.each([
  { what: "the song form", path: edit, shows: ".form-tabs", inner: ".form-panel.active" },
  { what: "the event form", path: () => "/calendar/new", shows: ".event-card", inner: ".event-main" },
  { what: "Edit setlist", path: () => `/gigs/${app.gigId}`, shows: ".save-bar", inner: ".add-songs", opens: editSetlist },
])("$what is as wide as its Save bar on a phone held sideways", async ({ path, shows, inner, opens }) => {
  await setScreen(page, 844, 390);
  await open(path());
  await opens?.();
  await page.waitForSelector(shows);
  const { left, right } = await boxOf(inner);
  expect([left, right]).toEqual([16, 844 - 16]);
});

it("Reference videos stands apart from the label under it when there are none yet", async () => {
  await openAt(1280, 800, "/songs/new", ".reference-videos-editor");
  const heading = await boxOf(".reference-videos-editor legend");
  expect((await boxOf(".reference-videos-editor label")).top - heading.bottom).toBeGreaterThanOrEqual(16);
});

it("a video being moved is on raised ground, not see-through", async () => {
  await openAt(390, 844, edit(1), ".form-tabs");
  await press(button("Links", "tab"));
  await page.focus(".video-row .drag-handle");
  await page.keyboard.press("Space");
  await page.waitForSelector(".list > .dragging");
  const looks = await page.$eval(".list > .dragging", (row) => {
    const raised = document.createElement("i");
    raised.style.color = "var(--raised)";
    row.append(raised);
    return { opacity: getComputedStyle(row).opacity, raised: getComputedStyle(row).backgroundColor === getComputedStyle(raised).color };
  });
  expect(looks).toEqual({ opacity: "1", raised: true });
});
