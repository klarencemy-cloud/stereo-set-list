import { beforeEach, describe, expect, it } from "vitest";
import { setMotion, settled } from "./chrome";
import { app, open, page, type Path, usePhone } from "./coveredPhone";
import { INVITE_CODE, INVITED_HQ, UNBROKEN_NAME } from "./server";

// While a page loads it shows its own shapes: these checks hold back what the server says, and then let it come.
usePhone();

/** The made-up names as long as most are: a longer one takes one more line, which no shape can know beforehand. */
const usual = (json: string) =>
  json.replaceAll(/ With A (Very )?Long Title/g, "").replaceAll(INVITED_HQ.name, "Other Band").replaceAll(UNBROKEN_NAME.slice(0, 40), "Max");

/** Keeps back every answer about a band. What it returns lets them come, now and from then on. */
async function holdAnswers() {
  let release = () => {};
  const come = new Promise<void>((done) => (release = done));
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (!/\/api\/(hq|invites)\//.test(request.url()) || /covers|photo/.test(request.url())) return void request.continue();
    await come;
    const answer = await fetch(request.url());
    let body = usual(await answer.text());
    // More gigs to come, with a photo, and no more on one day than it has room for.
    const change = (rows: (all: { id: string; name: string; title: string; trackId?: string }[]) => object[]) => (body = JSON.stringify(rows(JSON.parse(body))));
    if (/\/gigs$/.test(request.url())) {
      change((gigs) => [...gigs, ...["later1", "later2"].map((id) => ({ ...gigs.find((gig) => gig.name === "Made Up Gig"), id }))].map((gig) => ({ ...gig, cover: "square" })));
    }
    if (/\/gigs\/\w/.test(request.url())) body = JSON.stringify({ ...JSON.parse(body), cover: "square" });
    // An original's row has one line more, for what it is.
    if (/\/songs$/.test(request.url())) change((songs) => songs.filter((song) => !song.trackId));
    if (/\/events$/.test(request.url())) change((events) => events.filter((event) => event.title === "Made Up Rehearsal"));
    await request.respond({ status: answer.status, contentType: "application/json", body }).catch(() => {});
  });
  return release;
}

const SHAPES = '[data-testid="skeleton"]';

/** Where each of these parts of the page is, as many as there are on it. */
const placesOf = (parts: string[]) =>
  page.evaluate(
    (parts) =>
      parts.map((part) =>
        [...document.querySelectorAll(`main ${part}`)]
          .filter((el) => el.checkVisibility())
          .map((el) => {
            const { left, top, height } = el.getBoundingClientRect();
            return { left, top, height };
          }),
      ),
    parts,
  );

const PAGES: { what: string; path: Path; parts: string[] }[] = [
  { what: "Gigs", path: "/", parts: ["h1", "h2", ".next-gig", ".gig-cover", ".next-gig h3", ".next-gig-actions", ".list-row"] },
  { what: "a gig", path: () => `/gigs/${app.gigId}`, parts: [".back-link", ".gig-head", "h1", ".gig-cover", ".gig-primary", ".setlist-head", ".setlist-row", ".action-group"] },
  { what: "Songs", path: "/songs", parts: ["h1", ".search-box", ".chip-row", ".song-row"] },
  { what: "a song", path: () => `/songs/${app.songIds[0]}`, parts: [".back-link", "h1", ".song-by", ".song-info", ".tool-row", ".transpose-note", ".sheet-line:nth-child(-n + 7)"] },
  { what: "Edit song", path: () => `/songs/${app.songIds[0]}/edit`, parts: ["h1", ".form-tabs", ".form-panel", ".field", ".danger-zone"] },
  { what: "Original Songs", path: "/tracks", parts: ["h1", ".track-card", ".track-play", ".track-title", ".track-menu"] },
  { what: "the calendar", path: "/calendar", parts: ["h1", ".cal-switch", ".cal-nav", ".cal-weeks", ".cal-day"] },
  { what: "Edit event", path: () => `/calendar/events/${app.eventId}`, parts: ["h1", ".event-card", ".event-row", ".section-label"] },
  { what: "Categories", path: "/calendar/categories", parts: ["h1", ".category-row", ".category-row b"] },
  { what: "the HQ", path: "/hq", parts: ["h1", ".hq-banner", "h2", ".hq-columns .card", ".invite-link", ".invite-code"] },
  { what: "an invite", path: `/join/${INVITE_CODE}`, parts: ["h1", ".hq-banner", ".invited-by", ".actions"] },
];

describe.each([
  { screen: "a phone", width: 390, height: 844 },
  { screen: "a computer", width: 1280, height: 800 },
])("on $screen", ({ width, height }) => {
  beforeEach(() => page.setViewport({ width, height, isMobile: width < 900, hasTouch: width < 900 }));

  it.each(PAGES)("nothing jumps when $what arrives", async ({ path, parts }) => {
    const come = await holdAnswers();
    await open(path);
    await page.waitForSelector(SHAPES);
    await settled(page);
    const before = await placesOf(parts);
    expect(await page.evaluate((shapes) => [...document.querySelectorAll(`${shapes} .bone`)].filter((el) => el.checkVisibility() && el.getBoundingClientRect().width < 4).length, SHAPES), "shapes too narrow to see").toBe(0);
    come();
    await page.waitForSelector(SHAPES, { hidden: true });
    await settled(page);
    const after = await placesOf(parts);
    const jumps = parts.flatMap((part, i) => {
      if (before[i].length === 0 && after[i].length > 0) return [`${part} has no shape`];
      return before[i].flatMap((from, n) => {
        const to = after[i][n];
        if (!to) return [];
        const moved = (["left", "top", "height"] as const).filter((side) => Math.abs(from[side] - to[side]) > 1);
        return moved.map((side) => `${part} ${n + 1}: ${side} ${from[side]} -> ${to[side]}`);
      });
    });
    expect(jumps.join("\n")).toBe("");
  });
});

it.each([
  { motion: "reduce", moves: false },
  { motion: "no-preference", moves: true },
] as const)("the shapes of a loading page move: $moves, on a phone set to $motion", async ({ motion, moves }) => {
  await setMotion(page, motion);
  await holdAnswers();
  await open("/songs");
  await page.waitForSelector(SHAPES);
  expect(await page.evaluate((shapes) => document.querySelector(shapes)!.getAnimations({ subtree: true }).length > 0, SHAPES)).toBe(moves);
});
