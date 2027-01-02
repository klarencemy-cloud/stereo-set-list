import { beforeEach, describe, expect, it } from "vitest";
import type { CalendarEvent } from "../../src/shared/calendar";
import type { HqDetails, Role } from "../../src/shared/hq";
import type { Gig, Song, SongSummary, Track } from "../../src/shared/types";
import { gone, holdAnswers, logIn, openRehearsal, setMotion, setScreen, settled } from "./chrome";
import { app, open, page, type Path, press, usePhone } from "./coveredPhone";
import { withOffline } from "./focusPages";
import { pagesLeftOut } from "./pagesWith";
import { INVITE_CODE, INVITED_HQ, UNBROKEN_NAME, personWithHq } from "./server";

// While a page loads it shows its own shapes: these checks hold back what the server says, and then let it come.
usePhone();

const SHAPES = '[data-testid="skeleton"]';

type Screen = "a phone" | "a computer";
interface Place { left: number; top: number; width: number; height: number }
/** The parts of a page to compare, in the page's own selectors. Each has to be there: one that finds nothing is a mistake. */
type Parts = Record<string, Place[]>;
/** A jump that is known to happen, and why it can't be helped. `on`: on that screen only. */
interface Known { jump: RegExp; why: string; on?: Screen }

/** What moves, changes size, goes away or comes without a shape when the page takes the place of its shapes. */
function jumpsBetween(shapes: Parts, arrived: Parts): string[] {
  return Object.entries(shapes).flatMap(([part, before]) => {
    const after = arrived[part];
    if (before.length === 0 && after.length === 0) return [`${part}: nothing found`];
    const count = before.length === after.length ? [] : [`${part}: ${before.length} shapes, then ${after.length}`];
    return count.concat(
      before.slice(0, after.length).flatMap((from, n) =>
        (["left", "top", "width", "height"] as const)
          .filter((side) => Math.abs(from[side] - after[n][side]) > 1)
          .map((side) => `${part} ${n + 1}: ${side} ${from[side]} -> ${after[n][side]}`),
      ),
    );
  });
}

/** Leaves out the known jumps, and adds the ones that don't happen (any more). */
function unexpected(jumps: string[], known: Known[]): string[] {
  const isKnown = (line: string) => known.some(({ jump }) => jump.test(line));
  return [
    ...jumps.filter((line) => !isKnown(line)),
    ...known.filter(({ jump }) => !jumps.some((line) => jump.test(line))).map(({ jump }) => `known, but doesn't happen: ${jump}`),
  ];
}

const placesOf = (parts: string[]): Promise<Parts> =>
  page.evaluate(
    (parts) =>
      Object.fromEntries(
        parts.map((part) => [
          part,
          [...document.querySelectorAll(`main ${part}`)]
            .filter((el) => el.checkVisibility())
            .map((el) => {
              const { left, top, width, height } = el.getBoundingClientRect();
              return { left, top, width, height };
            }),
        ]),
      ),
    parts,
  );

/** The made-up names as long as most are: a longer one takes one more line, which no shape can know beforehand. */
const usualNames = (json: string) =>
  json.replaceAll(/ With A (Very )?Long Title/g, "").replaceAll(INVITED_HQ.name, "Other Band").replaceAll(UNBROKEN_NAME.slice(0, 40), "Max");

/** What the server answers instead, by what is asked for. */
interface Answers {
  gigs?: (stored: Gig[]) => Gig[];
  gig?: (stored: Gig) => Gig;
  songs?: (stored: SongSummary[]) => SongSummary[];
  song?: (stored: Song) => Song;
  events?: (stored: CalendarEvent[]) => CalendarEvent[];
  tracks?: (stored: Track[]) => Track[];
}
const ASKED: Record<keyof Answers, RegExp> = { gigs: /\/gigs$/, gig: /\/gigs\/\w+/, songs: /\/songs$/, song: /\/songs\/\w+/, events: /\/events$/, tracks: /\/tracks$/ };

interface Case {
  what: string;
  path: Path;
  /** Opened from another page, which has all it needs, by a link there. Only the answer it then waits for is held back. */
  from?: {
    path: Path;
    link: string;
    waitsFor: keyof Answers;
    /** Brings the link into sight. That page needs the same answer itself, so it is held back only after this. */
    first?: () => Promise<void>;
  };
  /** What this phone is set to, by the name it is kept under. */
  settings?: () => Record<string, string>;
  role?: Role;
  hq?: Partial<HqDetails>;
  answers?: Answers;
  parts: string[];
  /** Parts that only one of the two screens shows. */
  only?: Partial<Record<Screen, string[]>>;
  known?: Known[];
}

const aGig = () => `/gigs/${app.gigId}`;
const aSong = () => `/songs/${app.songIds[0]}`;
/** The song in the middle of that gig, with something in its Listen sheet. */
const inTheGig = () => `/songs/${app.songIds[1]}?gig=${app.gigId}`;

const FROM_GIGS = { path: "/", link: ".next-gig-actions a", waitsFor: "songs" } as const;
const FROM_GIG = { path: aGig, link: ".setlist-row", waitsFor: "song" } as const;
const FROM_SONGS = { path: "/songs", link: ".song-row", waitsFor: "song" } as const;
const FROM_CALENDAR = { path: "/calendar", link: ".cal-buttons a", waitsFor: "events", first: () => openRehearsal(page) } as const;

const GIGS_PARTS = ["h1", "h2", ".next-gig", ".next-gig .gig-cover", ".next-gig .ring", ".next-gig-text", ".next-gig-actions", ".list-row"];
const GIG_PARTS = [".back-link", ".gig-head", "h1", ".gig-cover", ".gig-primary", ".gig-primary > *", ".gig-setlist", ".setlist-head", ".setlist-head > *"];
const ACTIONS = { "a computer": [".gig-head > .ring", ".action-group", ".action-group > h2"] };
const SONG_PARTS = [".back-link", ".song-head", "h1", ".key-chip", ".song-tools", ".song-tools-bar", ".song-tools-bar > *"];
const PANEL = { "a computer": [".song-pads", ".song-pads .pad", ".transpose-note"] };
const PANEL_IN_A_GIG = { "a computer": [...PANEL["a computer"], ".song-turn", ".song-turn > *"] };
const WORDS = ".sheet-line:nth-child(-n + 7)";
const CALENDAR_PARTS = ["h1", ".cal-switch", ".cal-nav", ".cal-weeks", ".cal-day", ".cal-legend"];
const HQ_PARTS = ["h1", ".hq-banner", ".hq-head", "h2", ".invite", ".hq-columns .list", ".member", "section:last-child .choice"];
const INVITE_PARTS = [".invite-copy > *", ".invite-other"];
const PHOTO_PARTS = [".hq-photo-buttons", ".hq-photo-buttons .btn", ".hq-photo-buttons small", ".member .btn"];

const LEGEND: Known = { jump: /^\.cal-legend 1: height/, why: "how many categories there are isn't known", on: "a phone" };
const KEY: Known = { jump: /^(\.key-chip 1: (left|width)|(h1|\.song-by) 1: width)/, why: "its key, which the title is beside, isn't known" };
const NO_X: Known = { jump: /^h1 1: left 60 -> 16$/, why: "the X before it goes once the form is there, which has Cancel at the bottom", on: "a phone" };
const howMany = (part: string, what: string): Known => ({ jump: new RegExp(`^${part.replaceAll(".", "\\.")}: \\d+ shapes, then`), why: `how many ${what} there are isn't known` });

const NO_LISTEN: Known = { jump: /^\.song-pads \.pad: 8 shapes, then 7/, why: "whether it has anything to listen to isn't known", on: "a computer" };

/** As many to come as there are shapes for. */
const fourToCome = (gigs: Gig[]) => {
  const next = gigs.find(({ date }) => date === "2099-01-01")!;
  return [next, ...["later1", "later2", "later3"].map((id) => ({ ...next, id, date: "2099-02-02" }))];
};
const onlyPast = (gigs: Gig[]) => gigs.filter(({ date }) => date !== "2099-01-01");
/** Everything a gig can have that takes room. */
const full = (gig: Gig): Gig => ({
  ...gig,
  cover: "square",
  start: "20:00",
  location: "A Made Up Hall",
  setlist: [...gig.setlist!.map((item) => ({ ...item, note: "Made up note" })), { type: "break", id: "b1", label: "Made up break" }],
});
const LONG_WORDS = "Made up words that take more than one line on a phone and in the big letters of a computer";
const empty = (gig: Gig): Gig => ({ ...gig, setlist: [] });
const ofTheGig = (change: (gig: Gig) => Gig): Answers => ({ gig: change, gigs: (all) => all.map((gig) => (gig.id === app.gigId ? change(gig) : gig)) });
const ofTheSong = (change: Partial<SongSummary>): Answers => ({ song: (song) => ({ ...song, ...change }), songs: (all) => all.map((song) => ({ ...song, ...change })) });
const WITH_A_SOURCE = { sourceUrl: "example.com/made-up" };
const WITHOUT_A_KEY = { originalKey: "", bandKey: "" };
const allDay = (events: CalendarEvent[]) => events.map((event) => ({ ...event, start: "", end: "" }));
const onlyRehearsals = (events: CalendarEvent[]) => events.filter(({ title }) => /Rehearsal/.test(title));

const PAGES: Case[] = [
  { what: "Gigs", path: "/", answers: { gigs: fourToCome }, parts: GIGS_PARTS },
  {
    what: "Gigs, with one to come and one that was,",
    path: "/",
    parts: [...GIGS_PARTS, ".show-past"],
    known: [howMany("h2", "sections"), howMany(".list-row", "gigs"), howMany(".show-past", "past gigs")],
  },
  {
    what: "Gigs, with only one that was,",
    path: "/",
    answers: { gigs: onlyPast },
    parts: [...GIGS_PARTS, ".show-past"],
    known: [{ jump: /: \d+ shapes, then \d+$|^h2 1: /, why: "whether a gig is to come isn't known, and the first heading is Next up only then" }],
  },
  {
    what: "a gig",
    path: aGig,
    parts: [...GIG_PARTS, ".setlist-row"],
    only: ACTIONS,
    known: [howMany(".setlist-row", "songs"), { jump: /^\.gig-setlist 1: height/, why: "how many songs there are isn't known" }],
  },
  {
    what: "a gig with a long name, place and note, opened from Gigs,",
    path: aGig,
    from: FROM_GIGS,
    answers: ofTheGig((gig) => ({ ...full(gig), name: LONG_WORDS, location: LONG_WORDS, setlist: gig.setlist!.map((item) => ({ ...item, note: LONG_WORDS })) })),
    parts: [...GIG_PARTS, ".gig-facts", ".setlist-row"],
    only: ACTIONS,
  },
  { what: "a gig opened from Gigs", path: aGig, from: FROM_GIGS, parts: [...GIG_PARTS, ".setlist-row"], only: ACTIONS },
  {
    what: "a gig with everything, opened from Gigs,",
    path: aGig,
    from: FROM_GIGS,
    answers: ofTheGig(full),
    parts: [...GIG_PARTS, ".gig-facts", ".setlist-row", ".setlist-break"],
    only: ACTIONS,
  },
  { what: "a gig without songs, opened from Gigs,", path: aGig, from: FROM_GIGS, answers: ofTheGig(empty), parts: GIG_PARTS.filter((part) => !part.startsWith(".gig-primary")), only: ACTIONS },
  { what: "Songs", path: "/songs", answers: { songs: (all) => all.filter(({ trackId }) => !trackId) }, parts: ["h1", ".search-box", ".chip-row", ".song-row"], known: [howMany(".song-row", "songs")] },
  { what: "Songs, with none yet,", path: "/songs", answers: { songs: () => [] }, parts: ["h1", ".page-head", ".search-box", ".chip-row"] },
  {
    what: "Songs, with originals,",
    path: "/songs",
    parts: ["h1", ".search-box", ".chip-row", ".song-row"],
    known: [howMany(".song-row", "songs"), { jump: /^\.song-row \d+: (top|height)/, why: "which songs are originals, with a badge under the title, isn't known", on: "a phone" }],
  },
  {
    what: "Gigs, with a next one without songs,",
    path: "/",
    answers: { gigs: (all) => fourToCome(all).map((gig) => ({ ...gig, setlist: [], songIds: [] })) },
    parts: [...GIGS_PARTS, ".next-gig-actions > *"],
    known: [{ jump: /^\.(next-gig-actions > \*|list-row)/, why: "whether a gig has songs isn't known" }],
  },
  { what: "a song", path: aSong, parts: [...SONG_PARTS, ".song-by", WORDS], only: PANEL, known: [KEY, NO_LISTEN] },
  { what: "a song from a gig", path: inTheGig, parts: [...SONG_PARTS, ".song-by", WORDS], only: PANEL_IN_A_GIG, known: [KEY] },
  { what: "a song opened from Songs", path: aSong, from: FROM_SONGS, parts: [...SONG_PARTS, ".song-by", WORDS], only: PANEL, known: [NO_LISTEN] },
  { what: "a song opened from its gig", path: inTheGig, from: FROM_GIG, parts: [...SONG_PARTS, ".song-by", WORDS], only: PANEL_IN_A_GIG },
  {
    what: "a song with a note, opened from its gig,",
    path: inTheGig,
    from: FROM_GIG,
    answers: ofTheGig(full),
    parts: [...SONG_PARTS, ".song-by", ".setlist-note", WORDS],
    only: PANEL_IN_A_GIG,
  },
  {
    what: "a gig's only song, opened from it,",
    path: inTheGig,
    from: FROM_GIG,
    answers: ofTheGig((gig) => ({ ...gig, setlist: gig.setlist!.slice(1, 2) })),
    parts: [...SONG_PARTS, ".song-by", WORDS],
    only: PANEL,
  },
  {
    what: "an original without an artist, opened from Songs,",
    path: aSong,
    from: FROM_SONGS,
    answers: ofTheSong({ artist: "", trackId: "t1" }),
    parts: [...SONG_PARTS, ".track-player", ".track-player .btn", WORDS],
    only: PANEL,
    known: [NO_LISTEN],
  },
  { what: "a song with a source, opened from Songs,", path: aSong, from: FROM_SONGS, answers: ofTheSong(WITH_A_SOURCE), parts: [...SONG_PARTS, WORDS], only: PANEL, known: [NO_LISTEN] },
  { what: "a song without a key, opened from Songs,", path: aSong, from: FROM_SONGS, answers: ofTheSong(WITHOUT_A_KEY), parts: [...SONG_PARTS, ".song-messages .note", WORDS], only: PANEL, known: [NO_LISTEN] },
  {
    what: "a song with a source and no key",
    path: aSong,
    answers: ofTheSong({ ...WITH_A_SOURCE, ...WITHOUT_A_KEY }),
    parts: [...SONG_PARTS, ".song-messages .note", WORDS],
    only: PANEL,
    known: [
      NO_LISTEN,
      { jump: /^(\.key-chip 1: |h1 1: width)/, why: "its key, which the title is beside, isn't known" },
      { jump: /^\.song-messages \.note: 0 shapes, then 1/, why: "whether it has a key isn't known" },
      { jump: /^\.sheet-line.* \d: top/, why: "the same, for what is under it" },
    ],
  },
  {
    what: "a song with this phone's own speed, spelling and chords, opened from Songs,",
    path: aSong,
    from: FROM_SONGS,
    settings: () => ({ "stereo-set:show-chords": "off", "stereo-set:spelling": JSON.stringify({ [app.songIds[0]]: "flats" }), [`stereo-set:scroll-speed:${app.songIds[0]}`]: "1.5" }),
    parts: SONG_PARTS,
    only: PANEL,
    known: [NO_LISTEN],
  },
  {
    what: "a song with this phone's own speed, opened from its gig,",
    path: inTheGig,
    from: FROM_GIG,
    settings: () => ({ [`stereo-set:scroll-speed:${app.songIds[1]}`]: "1.5" }),
    parts: SONG_PARTS,
    only: PANEL_IN_A_GIG,
  },
  { what: "Edit song", path: () => `${aSong()}/edit`, parts: ["h1", ".form-panel", ".field", ".danger-zone"], only: { "a phone": [".form-tabs"], "a computer": [".chords-switch", ".sheet-input", ".chords-hint", ".import-row", ".chords-preview"] } },
  {
    what: "Import Playlist",
    path: () => `${aGig()}/import`,
    parts: [".back-link", "h1", ".gig-cover", ".playlist-import", ".playlist-import > .btn", ".import-row > *", ".playlist-found"],
    known: [{ jump: /^h1 1: width/, why: "it is as wide as the line under it, and how long the gig's name is isn't known", on: "a computer" }],
  },
  {
    what: "Original Songs",
    path: "/tracks",
    parts: ["h1", ".page-head", ".track-card", ".track-play", ".track-title", ".track-card > .icon-btn"],
    only: { "a phone": [".page-head .btn"], "a computer": [".track-changes", ".track-changes > .text-button", ".upload-form"] },
    known: [howMany(".track-card", "recordings"), howMany(".track-play", "recordings"), howMany(".track-title", "recordings"), howMany(".track-card > .icon-btn", "recordings"), ...[".track-changes", ".track-changes > .text-button"].map((part) => ({ ...howMany(part, "recordings"), on: "a computer" as const }))],
  },
  { what: "Original Songs, with none yet,", path: "/tracks", answers: { tracks: () => [] }, parts: ["h1", ".page-head"], only: { "a phone": [".page-head .btn"], "a computer": [".upload-form"] } },
  { what: "the calendar", path: "/calendar", answers: { events: onlyRehearsals }, parts: CALENDAR_PARTS, known: [LEGEND, { jump: /^\.cal-((weeks|day) \d+: (top|height)|legend \d+: top)/, why: "how many lines a title takes, which makes its week higher, isn't known", on: "a phone" }] },
  {
    what: "the calendar, with a full day,",
    path: "/calendar",
    parts: CALENDAR_PARTS,
    known: [{ jump: /^\.cal-(weeks|day|legend) \d+: (top|height)/, why: "whether a day has more than fits, which makes its week higher, isn't known" }],
  },
  {
    what: "the calendar, with nothing planned,",
    path: "/calendar",
    answers: { events: () => [], gigs: () => [] },
    parts: CALENDAR_PARTS,
    known: [LEGEND, { jump: /^\.cal-(weeks|day|legend) \d+: top/, why: "whether anything is planned isn't known, and a note says so when nothing is" }],
  },
  { what: "Edit event", path: () => `/calendar/events/${app.eventId}`, parts: ["h1", ".event-card", ".event-row", ".event-card .field"], known: [NO_X] },
  { what: "Edit event, for one that lasts all day, opened from the calendar,", path: () => `/calendar/events/${app.eventId}`, from: FROM_CALENDAR, answers: { events: allDay }, parts: ["h1", ".event-card", ".event-row", ".event-card .field"], known: [NO_X] },
  {
    what: "Edit event, for one that lasts all day,",
    path: () => `/calendar/events/${app.eventId}`,
    answers: { events: allDay },
    parts: ["h1", ".event-card", ".event-row", ".event-card .field"],
    known: [NO_X, howMany(".event-row", "times"), { jump: /^\.(event-card|event-card .field) \d: (top|height)/, why: "whether it lasts all day isn't known" }],
  },
  { what: "Categories", path: "/calendar/categories", parts: ["h1", ".category-row", ".category-name"], known: [howMany(".category-row", "categories"), howMany(".category-name", "categories")] },
  { what: "the HQ, as a member", path: "/hq", parts: [...HQ_PARTS, ...INVITE_PARTS] },
  { what: "the HQ, as an admin", path: "/hq", role: "admin", parts: [...HQ_PARTS, ...INVITE_PARTS, ...PHOTO_PARTS], known: [{ jump: /^\.member \.btn/, why: "who else is an admin, and can't be managed by one, isn't known" }] },
  {
    what: "the HQ with a photo, as an owner with three others,",
    path: "/hq",
    role: "owner",
    hq: { cover: "wide" },
    parts: [...HQ_PARTS, ...INVITE_PARTS, ...PHOTO_PARTS],
    known: [howMany(".member", "members"), howMany(".member .btn", "members"), { jump: /^(h2 3|\.hq-columns \.list 2|section:last-child \.choice \d): top|^\.hq-columns \.list 1: height/, why: "how many members there are isn't known" }],
  },
  {
    what: "an HQ without an invite",
    path: "/hq",
    hq: { invite: null },
    parts: HQ_PARTS,
    known: [
      { jump: /^\.invite 1: height/, why: "whether an invite still works isn't known" },
      { jump: /^(h2 [23]|\.hq-columns \.list [12]|\.member \d|section:last-child \.choice \d): top/, why: "the same, for what is under it", on: "a phone" },
    ],
  },
  { what: "an invite", path: `/join/${INVITE_CODE}`, parts: [".scene", "h1", ".invited-by", ".actions"] },
];

/** Opens the page of a case while it still loads, lets the answers come, and sees that nothing jumps. */
async function nothingJumps(screen: Screen, { path, from, settings = () => ({}), role = "member", hq = {}, answers = {}, parts: all, only = {}, known = [] }: Case) {
  const me = personWithHq({ role, cover: hq.cover ?? "" });
  app.answerMe(me);
  app.answerHq(hq);
  await logIn(page, me);
  await page.evaluateOnNewDocument((kept) => Object.assign(localStorage, kept), settings());
  let there = !from?.first;
  const come = await holdAnswers(page, {
    from: () => there,
    only: from && ASKED[from.waitsFor],
    rewrite(address, json) {
      const change = Object.entries(answers).find(([what]) => ASKED[what as keyof Answers].test(address))?.[1] as ((stored: unknown) => unknown) | undefined;
      return usualNames(change ? JSON.stringify(change(JSON.parse(json))) : json);
    },
  });
  const address = typeof path === "string" ? path : path();
  await open(from?.path ?? address);
  await from?.first?.();
  there = true;
  if (from) await press(`${from.link}[href="${address}"]`);
  await page.waitForSelector(SHAPES);
  await settled(page);
  const parts = [...all, ...(only[screen] ?? [])];
  const shapes = await placesOf(parts);
  expect(await page.evaluate((shapes) => [...document.querySelectorAll(`${shapes} .bone`)].filter((el) => el.checkVisibility() && el.getBoundingClientRect().width < 4).length, SHAPES), "shapes too narrow to see").toBe(0);
  expect(
    await page.evaluate((shapes) => {
      const colour = (el: Element | null): string => (el ? getComputedStyle(el).backgroundColor : "");
      /** What is drawn under it: the nearest one around it with a colour of its own. */
      const under = (el: Element): string => (/, 0\)$|^$/.test(colour(el.parentElement)) && el.parentElement ? under(el.parentElement) : colour(el.parentElement));
      return [...document.querySelectorAll(`${shapes} .bone`)].filter((el) => el.checkVisibility() && colour(el) === under(el)).map((el) => el.parentElement!.className);
    }, SHAPES),
    "shapes in the colour of what they lie on",
  ).toEqual([]);
  come();
  await gone(page, SHAPES);
  await settled(page);
  const jumps = jumpsBetween(shapes, await placesOf(parts));
  expect(unexpected(jumps, known.filter(({ on = screen }) => on === screen)).join("\n")).toBe("");
}

describe.each([
  { screen: "a phone", width: 390, height: 844 },
  { screen: "a computer", width: 1280, height: 800 },
] as const)("on $screen", ({ screen, width, height }) => {
  beforeEach(() => setScreen(page, width, height));

  it.each(PAGES)("nothing jumps when $what arrives", (which) => nothingJumps(screen, which));
});

// Its buttons fill the row on a phone, under each other on the narrowest, and are as wide as their words on a computer.
describe.each([
  { width: 353, height: 800 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 700, height: 900 },
  { width: 844, height: 390 },
  { width: 1280, height: 800 },
])("at $width x $height px", ({ width, height }) => {
  beforeEach(() => setScreen(page, width, height));

  it("the buttons of a gig opened from Gigs don't jump, with Save for offline among them", async () => {
    await withOffline();
    await nothingJumps(width < 900 ? "a phone" : "a computer", { what: "a gig", path: aGig, from: FROM_GIGS, parts: [".gig-head", ".gig-primary", ".gig-primary > *"] });
    expect(await page.$$(".gig-primary > .btn")).toHaveLength(2);
  });
});

it("every page with shapes is among these", () => {
  expect(pagesLeftOut(/<\w+Skeleton\b/, PAGES)).toEqual([]);
});

// So the checks above can't pass just because something isn't noticed.
describe("the comparison notices", () => {
  const place = { left: 0, top: 0, width: 100, height: 50 };
  it.each([
    { what: "a part that is nowhere", before: [], after: [], line: ".row: nothing found" },
    { what: "a part without a shape", before: [place], after: [place, place], line: ".row: 1 shapes, then 2" },
    { what: "a shape of nothing", before: [place, place], after: [place], line: ".row: 2 shapes, then 1" },
    { what: "another width", before: [place], after: [{ ...place, width: 130 }], line: ".row 1: width 100 -> 130" },
  ])("$what", ({ before, after, line }) => {
    expect(jumpsBetween({ ".row": before }, { ".row": after })).toEqual([line]);
  });

  it("a known jump that is gone", () => {
    expect(unexpected([], [{ jump: /^\.row: 2/, why: "" }])).toEqual(["known, but doesn't happen: /^\\.row: 2/"]);
  });
});

it.each([
  { motion: "reduce", moves: false },
  { motion: "no-preference", moves: true },
] as const)("the shapes of a loading page move: $moves, on a phone set to $motion", async ({ motion, moves }) => {
  await setMotion(page, motion);
  await holdAnswers(page);
  await open("/songs");
  await page.waitForSelector(SHAPES);
  expect(await page.evaluate((shapes) => document.querySelector(shapes)!.getAnimations({ subtree: true }).length > 0, SHAPES)).toBe(moves);
});
