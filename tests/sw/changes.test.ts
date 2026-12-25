import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeCategoriesHandler, makeEventsHandler } from "../../netlify/functions/calendar";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import { memoryKV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { makeSongsHandler } from "../../netlify/functions/songs";
import { makeTracksHandler } from "../../netlify/functions/tracks";
import { api, onAccessLost, type AccessLost } from "../../src/app/api";
import { clearLists, loadList } from "../../src/app/listCache";
import { clearSongCache, loadGig, loadSong } from "../../src/app/songCache";
import type { SongInput } from "../../src/shared/types";
import { API_CACHE, OUTDATED_HEADER, copiesToForget } from "../../src/sw/strategy";
import { mapCache } from "./mapCache";

/**
 * What a change makes out of date is stated twice: src/app/api.ts tells the app's caches, src/sw/strategy.ts marks the
 * copies kept for offline (sw.js must stay one file, so they can't share a module). Here every change goes from api.ts
 * through the real service worker to the real server, and both sides must treat the same copies as out of date.
 */

const ORIGIN = "https://band.test";

// The app reads which HQ is open as it loads, so it has to be there before the imports above run.
vi.hoisted(() => vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "stereo-set:hq" ? "h1" : null) }));

interface FetchEvent {
  request: Request;
  respondWith(answer: Promise<Response>): void;
  waitUntil(): void;
}
let onFetch: (event: FetchEvent) => void;

/** The phone's Cache storage: what is saved, by cache name and then by path. */
const phone = new Map<string, Map<string, Response>>();

function openCache(name: string) {
  const saved = phone.get(name) ?? new Map<string, Response>();
  phone.set(name, saved);
  return mapCache(saved);
}

beforeAll(async () => {
  vi.stubGlobal("self", {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: typeof onFetch) => {
      if (type === "fetch") onFetch = listener;
    },
  });
  await import("../../src/sw/sw");
});
afterAll(() => vi.unstubAllGlobals());

const songInput = (title: string): SongInput => ({
  title, artist: "Band", sourceUrl: null, originalKey: "A", bandKey: "A", capo: 0, content: "", bpm: null, beatsPerBar: null,
});
const bytes = () => new ArrayBuffer(3);

/** A band with two songs, a recording and its song, an upload not yet finished, and two gigs: all of it open and saved on this phone. */
async function setup() {
  phone.clear();
  vi.stubGlobal("caches", { open: async (name: string) => openCache(name) });
  clearSongCache();
  clearLists();
  const repo = makeRepo(memoryKV());
  const handlers: Record<string, (req: Request) => Promise<Response>> = {
    songs: makeSongsHandler(repo),
    gigs: makeGigsHandler(repo),
    tracks: makeTracksHandler(repo),
    events: makeEventsHandler(repo),
    categories: makeCategoriesHandler(repo),
  };
  const server = (req: Request) => handlers[new URL(req.url).pathname.split("/")[4]](req);

  const song = await repo.createSong(songInput("Song"));
  const otherSong = await repo.createSong(songInput("Other song"));
  const recording = await repo.createTrack({ title: "Recording", size: 3 });
  await repo.putTrackPart(recording.id, 0, bytes());
  const recordingSong = await repo.linkTrackSong(recording.id);
  const unfinished = await repo.createTrack({ title: "Unfinished", size: 3 });
  const setlist = [song.id, recordingSong.id].map((songId) => ({ type: "song" as const, songId, note: "" }));
  const gig = await repo.createGig({ name: "Gig", date: "2026-12-31", setlist });
  const otherGig = await repo.createGig({ name: "Other gig", date: "2027-01-01", setlist: [] });

  const [category, otherCategory] = await repo.listCategories();
  const eventInput = { title: "Event", categoryId: category.id, date: "2026-12-31", start: "", end: "", location: "", notes: "" };
  const [event] = await repo.createEvents(eventInput);

  /** Paths the app asked for since this was last emptied. */
  const asked: string[] = [];
  vi.stubGlobal("fetch", (to: string | Request, init?: RequestInit) => {
    // The worker passes on the page's own request; the page gives a path.
    if (typeof to !== "string") return server(to);
    asked.push(to);
    const request = new Request(ORIGIN + to, init);
    let answer: Promise<Response> | undefined;
    onFetch({ request, respondWith: (a) => (answer = a), waitUntil: () => {} });
    return answer ?? server(request);
  });

  const nameOf: Record<string, string> = {
    "/api/hq/h1/songs": "songs list",
    "/api/hq/h1/gigs": "gigs list",
    "/api/hq/h1/events": "events list",
    "/api/hq/h1/categories": "categories list",
    [`/api/hq/h1/songs/${song.id}`]: "song",
    [`/api/hq/h1/songs/${otherSong.id}`]: "other song",
    [`/api/hq/h1/songs/${recordingSong.id}`]: "recording's song",
    [`/api/hq/h1/gigs/${gig.id}`]: "gig",
    [`/api/hq/h1/gigs/${otherGig.id}`]: "other gig",
  };
  const paths = Object.keys(nameOf);
  /** Opens every song, gig and list. The app only asks for the ones it has no up-to-date copy of. */
  const openAll = () =>
    Promise.all([
      loadList("songs"),
      loadList("gigs"),
      loadList("events"),
      loadList("categories"),
      ...[song, otherSong, recordingSong].map((s) => loadSong(s.id).catch(() => {})),
      ...[gig, otherGig].map((g) => loadGig(g.id).catch(() => {})),
    ]);
  await openAll();

  const saved = phone.get(API_CACHE)!;
  const textOf = (path: string) => saved.get(path)?.clone().text();
  const isMarked = (path: string) => saved.get(path)?.headers.has(OUTDATED_HEADER) ?? false;
  const before = new Map(await Promise.all(paths.map(async (p) => [p, await textOf(p)] as const)));
  const namesOf = (some: string[]) => some.map((p) => nameOf[p]).sort();
  const which = async (test: (path: string) => Promise<boolean>) => {
    const hits = await Promise.all(paths.map(test));
    return namesOf(paths.filter((_, i) => hits[i]));
  };

  return {
    repo, song, recording, unfinished, gig, event, eventInput, category, otherCategory,
    /** Copies the worker no longer hands out as they were: marked, gone, or replaced by the server's answer. */
    workerOutdated: () => which(async (p) => isMarked(p) || (await textOf(p)) !== before.get(p)),
    /** Copies that differ from what the server says now, with nothing to show for it. */
    wronglyCurrent: () =>
      which(async (p) => saved.has(p) && !isMarked(p) && (await textOf(p)) !== (await (await server(new Request(ORIGIN + p))).text())),
    /** Copies the app asks for again when they are next opened. */
    appOutdated: async () => {
      asked.length = 0;
      await openAll();
      return namesOf(asked.filter((p) => p in nameOf));
    },
  };
}
type Band = Awaited<ReturnType<typeof setup>>;

interface Row {
  change: keyof typeof api;
  when?: string;
  run: (band: Band) => Promise<unknown>;
  outdated: string[];
  /** Only where the two sides differ on purpose, with the reason. */
  worker?: { outdated: string[]; because: string };
}

const EVERY_GIG = ["gig", "other gig", "gigs list"];

const CHANGES: Row[] = [
  { change: "createSong", run: () => api.createSong(songInput("New")), outdated: ["songs list"] },
  {
    change: "importSongs",
    run: () => api.importSongs([{ title: "Song", artist: "Band", spotifyTrackId: "1234567890123456789012" }, { title: "New", artist: "" }]),
    outdated: ["song", "songs list"],
  },
  { change: "updateSong", run: ({ song }) => api.updateSong(song.id, { capo: 2 }, song.updatedAt), outdated: ["song", "songs list"] },
  {
    change: "updateSong",
    when: " when a bandmate saved first (409)",
    run: async ({ repo, song }) => {
      await repo.updateSong(song.id, { capo: 3 });
      await expect(api.updateSong(song.id, { capo: 2 }, song.updatedAt)).rejects.toMatchObject({ status: 409 });
    },
    outdated: ["song", "songs list"],
  },
  {
    change: "updateSong",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, song }) => {
      await repo.deleteSong(song.id);
      await expect(api.updateSong(song.id, { capo: 2 }, song.updatedAt)).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["song", "songs list", ...EVERY_GIG],
  },
  { change: "deleteSong", run: ({ song }) => api.deleteSong(song.id), outdated: ["song", "songs list", ...EVERY_GIG] },
  { change: "createGig", run: () => api.createGig({ name: "New", date: "2027-02-01", setlist: [] }), outdated: ["gigs list"] },
  { change: "updateGig", run: ({ gig }) => api.updateGig(gig.id, { name: "Renamed" }, gig.updatedAt), outdated: ["gig", "gigs list"] },
  {
    change: "updateGig",
    when: " when a bandmate saved first (409)",
    run: async ({ repo, gig }) => {
      await repo.updateGig(gig.id, { name: "Their name" });
      await expect(api.updateGig(gig.id, { name: "Renamed" }, gig.updatedAt)).rejects.toMatchObject({ status: 409 });
    },
    outdated: ["gig", "gigs list"],
  },
  {
    change: "updateGig",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, gig }) => {
      await repo.deleteGig(gig.id);
      await expect(api.updateGig(gig.id, { name: "Renamed" }, gig.updatedAt)).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["gig", "gigs list"],
  },
  { change: "deleteGig", run: ({ gig }) => api.deleteGig(gig.id), outdated: ["gig", "gigs list"] },
  { change: "createEvents", run: ({ eventInput }) => api.createEvents({ ...eventInput, weeks: 1 }), outdated: ["events list"] },
  { change: "updateEvent", run: ({ event }) => api.updateEvent(event.id, { title: "Renamed" }, event.updatedAt), outdated: ["events list"] },
  {
    change: "updateEvent",
    when: " when a bandmate saved first (409)",
    run: async ({ repo, event }) => {
      await repo.updateEvent(event.id, { title: "Their title" });
      await expect(api.updateEvent(event.id, { title: "Renamed" }, event.updatedAt)).rejects.toMatchObject({ status: 409 });
    },
    outdated: ["events list"],
  },
  {
    change: "updateEvent",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, event }) => {
      await repo.deleteEvent(event.id);
      await expect(api.updateEvent(event.id, { title: "Renamed" }, event.updatedAt)).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["events list"],
  },
  {
    change: "deleteEvent",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, event }) => {
      await repo.deleteEvent(event.id);
      await expect(api.deleteEvent(event.id)).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["events list"],
  },
  { change: "deleteEvent", run: ({ event }) => api.deleteEvent(event.id), outdated: ["events list"] },
  { change: "createCategory", run: () => api.createCategory({ name: "New", colour: "pink" }), outdated: ["categories list"] },
  { change: "updateCategory", run: ({ category }) => api.updateCategory(category.id, { name: "Renamed" }, category.updatedAt), outdated: ["categories list"] },
  {
    change: "updateCategory",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, category, otherCategory }) => {
      await repo.deleteCategory(category.id, otherCategory.id);
      await expect(api.updateCategory(category.id, { name: "Renamed" }, category.updatedAt)).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["categories list", "events list"],
  },
  {
    change: "deleteCategory",
    run: ({ category, otherCategory }) => api.deleteCategory(category.id, otherCategory.id),
    outdated: ["categories list", "events list"],
  },
  {
    change: "createTrack",
    run: () => api.createTrack("New", 3),
    outdated: ["songs list"],
    worker: { outdated: [], because: "nothing has changed until the upload is finished; the app asking once more is harmless" },
  },
  { change: "putTrackPart", run: ({ unfinished }) => api.putTrackPart(unfinished.id, 0, bytes()), outdated: ["songs list"] },
  { change: "linkTrackSong", run: ({ recording }) => api.linkTrackSong(recording.id), outdated: ["recording's song", "songs list"] },
  { change: "updateTrack", run: ({ recording }) => api.updateTrack(recording.id, "Renamed"), outdated: ["recording's song", "songs list"] },
  {
    change: "updateTrack",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, recording }) => {
      await repo.deleteTrack(recording.id);
      await expect(api.updateTrack(recording.id, "Renamed")).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["song", "other song", "recording's song", "songs list", ...EVERY_GIG],
  },
  {
    change: "linkTrackSong",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, recording }) => {
      await repo.deleteTrack(recording.id);
      await expect(api.linkTrackSong(recording.id)).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["song", "other song", "recording's song", "songs list", ...EVERY_GIG],
  },
  {
    change: "putTrackPart",
    when: " when it was deleted meanwhile (404)",
    run: async ({ repo, unfinished }) => {
      await repo.deleteTrack(unfinished.id);
      await expect(api.putTrackPart(unfinished.id, 0, bytes())).rejects.toMatchObject({ status: 404 });
    },
    outdated: ["song", "other song", "recording's song", "songs list", ...EVERY_GIG],
  },
  {
    change: "deleteTrack",
    run: ({ recording }) => api.deleteTrack(recording.id),
    outdated: ["song", "other song", "recording's song", "songs list", ...EVERY_GIG],
  },
];

/** The methods of api.ts that change nothing this phone keeps a copy of. */
const NOT_CHANGES: (keyof typeof api)[] = [
  "listSongs", "getSong", "lookupVideo", "listGigs", "getGig", "listEvents", "listCategories", "uploadCover", "getCover",
  "listTracks", "getTrack", "getTrackPart", "importSong", "readPlaylist",
  // People, logins, HQs and invites are never kept. What they make this phone forget: tests/sw/forget.test.ts.
  "me", "saveMe", "deleteMe", "auth", "hq", "invites",
];

describe("the app and the service worker treat the same copies as out of date after", () => {
  it.each(CHANGES.map((row) => [`${row.change}${row.when ?? ""}`, row] as const))("%s", async (_name, row) => {
    const band = await setup();
    await row.run(band);
    expect(await band.workerOutdated(), "worker").toEqual((row.worker?.outdated ?? row.outdated).slice().sort());
    expect(await band.wronglyCurrent(), "old copies that pass for current").toEqual([]);
    expect(await band.appOutdated(), "app").toEqual(row.outdated.slice().sort());
  });

  it("every method of api.ts: a new one is added to CHANGES or NOT_CHANGES above", () => {
    const listed = [...new Set(CHANGES.map((row) => row.change)), ...NOT_CHANGES];
    expect(listed.sort()).toEqual(Object.keys(api).sort());
  });
});

it("the page still gets the server's answer when this phone's saved copies can't be reached", async () => {
  const { repo, song } = await setup();
  vi.stubGlobal("caches", { open: async () => Promise.reject(new Error("storage is broken")) });
  await expect(api.updateSong(song.id, { capo: 2 }, song.updatedAt)).resolves.toMatchObject({ capo: 2 });
  await repo.updateSong(song.id, { capo: 3 });
  await expect(api.updateSong(song.id, { capo: 4 }, song.updatedAt)).rejects.toMatchObject({ status: 409, current: { capo: 3 } });
});

/** Which refusals mean access is lost is stated twice as well, for the same reason (accessLost and copiesToForget). */
describe("the app and the service worker agree on whether access is lost, for a", () => {
  const CODES = ["login", "not-member", "deleted", "role", "origin", "invite-ended"];
  const REFUSED = [400, 401, 403, 404, 409, 410, 500, 503].flatMap((status) => CODES.map((code) => [status, code] as const));

  it.each(REFUSED)("%s %s", async (status, code) => {
    vi.stubGlobal("fetch", async () => Response.json({ message: "No.", code }, { status }));
    const told: AccessLost[] = [];
    const stop = onAccessLost((lost) => told.push(lost));
    await api.hq.get("h2").catch(() => {});
    await api.invites.get("K7QM-42XP").catch(() => {});
    stop();
    const app = told.map((lost) => (lost.why === "login" ? "all" : `/api/hq/${lost.hqId}/`));
    const worker = ["/api/hq/h2", "/api/invites/K7QM-42XP"].map((path) => copiesToForget("GET", path, status, code));
    expect(app).toEqual(worker.filter((which) => which !== null));
  });
});
