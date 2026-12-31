import {
  inHq,
  loggedIn,
  LOGIN_COOKIE,
  loginCookie,
  requireLogin,
  siteOver,
  type Handler,
  type Site,
} from "../../netlify/functions/lib/access.js";
import calendar, { config as calendarConfig } from "../../netlify/functions/calendar.js";
import covers, { config as coversConfig } from "../../netlify/functions/covers.js";
import gigs, { config as gigsConfig, makeGigsHandler } from "../../netlify/functions/gigs.js";
import importLink from "../../netlify/functions/import.js";
import playlist from "../../netlify/functions/playlist.js";
import songs, { config as songsConfig, makeSongsHandler } from "../../netlify/functions/songs.js";
import tracks, { config as tracksConfig } from "../../netlify/functions/tracks.js";
import video from "../../netlify/functions/video.js";
import { routeParts } from "../../netlify/functions/lib/http.js";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv.js";
import { SESSION_MS } from "../../netlify/functions/lib/people.js";
import { makeRepo, type Repo } from "../../netlify/functions/lib/repo.js";
import { hqDataPrefix, scopedKV } from "../../netlify/functions/lib/scopedKV.js";
import { storeKV } from "../../netlify/functions/lib/store.js";
import { fakeLogins, nobodyIsGone } from "./fakeLogins.js";

// The functions as the hosts run them, over one store in memory: only where the live site opens its storage is replaced.
vi.mock("../../netlify/functions/lib/store.js", async () => {
  const { memoryKV } = await import("../../netlify/functions/lib/kv.js");
  const kv = memoryKV();
  return { storeKV: vi.fn(() => kv) };
});

const HOST = "https://band.test";
const NO_SUCH_HQ = "99999999-9999-4999-8999-999999999999";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer;
const SONG = { title: "Made Up Song", artist: "Nobody", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0, content: "" };

const { logins } = fakeLogins();
const live = siteOver(storeKV(), logins);
const HANDLERS: Record<string, Handler> = { songs, gigs, tracks, covers, events: calendar, categories: calendar };

// The live site won't start without a login service. Nothing here calls it.
beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://made-up.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "made-up");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

interface Asking {
  cookie?: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}
function ask(path: string, { cookie, method = "GET", body, headers = {} }: Asking = {}) {
  return new Request(HOST + path, {
    method,
    headers: { ...(cookie && { Cookie: `${LOGIN_COOKIE}=${cookie}` }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function someone(site: Site = live) {
  const id = crypto.randomUUID();
  await site.people.ensure({ id, email: `${id}@example.com`, displayName: "Sam" }, nobodyIsGone);
  return { id, cookie: await site.people.startSession(id) };
}

/** A new HQ with its owner logged in, and one of everything in it. */
async function band(site: Site = live) {
  const owner = await someone(site);
  const { id } = await site.hqs.create(owner.id, "Made Up HQ");
  const repo = makeRepo(scopedKV(site.kv, hqDataPrefix(id)));
  const song = await repo.createSong(SONG as never);
  const gig = await repo.createGig({ name: "Made Up Gig", date: "2099-01-01", setlist: [] });
  const track = await repo.createTrack({ title: "Made Up Recording", size: 4 });
  await repo.putTrackPart(track.id, 0, new Uint8Array([1, 2, 3, 4]).buffer);
  const cover = await repo.saveCover(JPEG);
  const category = await repo.createCategory({ name: "Made Up Category", colour: (await repo.listCategories())[0].colour });
  const [event] = await repo.createEvents({ title: "Made Up Event", categoryId: category.id, date: "2099-01-01" } as never);
  const ids: Record<string, string> = {
    songs: song.id, gigs: gig.id, tracks: track.id, covers: cover, events: event.id, categories: category.id,
  };
  return { id, owner, repo, ids };
}

it("one function answers for events and for categories, each at its own address", async () => {
  const { id, owner, ids } = await band();
  const read = async (what: string) => (await calendar(ask(`/api/hq/${id}/${what}`, owner))).json();
  const idsOf = async (what: string) => (await read(what)).map((x: { id: string }) => x.id);
  expect(await idsOf("events")).toEqual([ids.events]);
  expect(await idsOf("categories")).toContain(ids.categories);
  for (const kind of ["events", "categories"]) {
    const res = await calendar(ask(`/api/hq/${id}/${kind}/${ids[kind]}`, { ...owner, method: "DELETE" }));
    expect([kind, res.status]).toEqual([kind, 204]);
    expect(await idsOf(kind)).not.toContain(ids[kind]);
  }
});

const codeOf = async (res: Response) => [res.status, ((await res.json()) as { code?: string }).code];

describe("a band's songs, gigs, recordings and photos", () => {
  const PATHS = ["songs", "songs/x", "gigs", "gigs/x", "tracks", "tracks/x/audio", "covers/x", "events", "categories"];

  it.each(PATHS)("%s: 401 logged out, 403 for a stranger, 410 when deleted", async (path) => {
    const { id, owner, ids } = await band();
    const stranger = await someone();
    const kind = path.split("/")[0];
    const address = `/api/hq/${id}/${path.replace("/x", `/${ids[kind]}`)}`;
    const handler = HANDLERS[kind];

    const opened = await handler(ask(address, owner));
    expect(opened.status).toBe(path.endsWith("/audio") ? 206 : 200);
    expect(opened.headers.get("X-Robots-Tag")).toBe("noindex");

    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      expect(await codeOf(await handler(ask(address, { method })))).toEqual([401, "login"]);
      expect(await codeOf(await handler(ask(address, { method, cookie: stranger.cookie })))).toEqual([403, "not-member"]);
    }
    const loggedOut = await handler(ask(address));
    expect(await loggedOut.json()).toEqual({ message: "Log in to see this.", code: "login" });

    await live.hqs.remove(id, owner.id, "Made Up HQ");
    expect(await codeOf(await handler(ask(address, owner)))).toEqual([410, "deleted"]);
    // Whether the HQ is there, or deleted, is for its members only.
    expect(await codeOf(await handler(ask(address)))).toEqual([401, "login"]);
    expect(await codeOf(await handler(ask(address, stranger)))).toEqual([403, "not-member"]);
  });

  it("can't be reached by id through another HQ", async () => {
    const mine = await band();
    const theirs = await band();
    for (const [kind, handler] of Object.entries(HANDLERS)) {
      const address = `/api/hq/${mine.id}/${kind}/${theirs.ids[kind]}`;
      // An event or a category has nothing to read at its own address, only to change.
      const method = handler === calendar ? "DELETE" : "GET";
      expect([kind, (await handler(ask(address, { ...mine.owner, method }))).status]).toEqual([kind, 404]);
    }
    const address = `/api/hq/${mine.id}/songs/${theirs.ids.songs}`;
    expect((await songs(ask(address, { ...mine.owner, method: "PUT", body: { capo: 3 } }))).status).toBe(404);
    expect((await songs(ask(address, { ...mine.owner, method: "DELETE" }))).status).toBe(404);
    expect((await theirs.repo.getSong(theirs.ids.songs))?.capo).toBe(0);
    const listed = await (await songs(ask(`/api/hq/${mine.id}/songs`, mine.owner))).json();
    const shown = listed.map((s: { id: string }) => s.id);
    // The finished recording is a song too, under the recording's own id.
    expect(shown.sort()).toEqual([mine.ids.songs, mine.ids.tracks].sort());
  });

  it("an id that climbs out of the HQ never reaches storage", async () => {
    // Netlify Blobs puts the key in a web address, where "../" would lead into another HQ.
    const { id, owner, ids } = await band();
    const make = vi.fn(makeSongsHandler);
    const handler = inHq(make, () => live);
    for (const climb of [`..%2F..%2F${id}%2Fsongs%2F${ids.songs}`, `..%5C..%5C${id}%5Csongs%5C${ids.songs}`, "%2E%2E%2Fx", "a%00", "%zz"]) {
      const res = await handler(ask(`/api/hq/${id}/songs/${climb}`, owner));
      expect([climb, res.status]).toEqual([climb, 404]);
    }
    expect(make).not.toHaveBeenCalled();
  });

  it.each(["x", "..%2Fhqs", "%zz", "%2E%2E", NO_SUCH_HQ, `${NO_SUCH_HQ}%2F`, `${NO_SUCH_HQ}x`])("the HQ id %s is refused like any other HQ's", async (hqId) => {
    const { cookie } = await someone();
    const make = vi.fn(makeSongsHandler);
    const handler = inHq(make, () => live);
    const address = `/api/hq/${hqId}/songs`;
    expect(await codeOf(await handler(ask(address)))).toEqual([401, "login"]);
    // "%2E%2E" is a step up in any address, so that one asks for /api/songs.
    expect((await handler(ask(address, { cookie }))).status).toBe(hqId === "%2E%2E" ? 404 : 403);
    expect(make).not.toHaveBeenCalled();
  });

  it("an HQ's id in capitals isn't another way in", async () => {
    const { id, owner } = await band();
    const res = await songs(ask(`/api/hq/${id.toUpperCase()}/songs`, owner));
    expect(res.status).toBe(id === id.toUpperCase() ? 200 : 403);
  });

  it("someone who left is refused at once", async () => {
    const { id, owner } = await band();
    const member = await someone();
    await live.hqs.join((await live.hqs.newInvite(id, owner.id)).invite!.code, member.id);
    expect((await songs(ask(`/api/hq/${id}/songs`, member))).status).toBe(200);
    await live.hqs.leave(id, member.id);
    expect(await codeOf(await songs(ask(`/api/hq/${id}/songs`, member)))).toEqual([403, "not-member"]);
  });

  it("are kept under their HQ", async () => {
    const { id, owner } = await band();
    const res = await songs(ask(`/api/hq/${id}/songs`, { ...owner, method: "POST", body: SONG }));
    expect(res.status).toBe(201);
    const { id: songId } = await res.json();
    expect(await live.kv.getText(`hq-data/${id}/songs/${songId}`)).not.toBeNull();
    expect(await live.kv.getText(`songs/${songId}`)).toBeNull();
  });

  it("the old addresses no longer answer", async () => {
    const paths = [songsConfig, gigsConfig, tracksConfig, coversConfig, calendarConfig].flatMap((config) => [config.path].flat() as string[]);
    expect(paths.length).toBeGreaterThan(4);
    const answers = (address: string) => paths.some((path) => new RegExp(`^${path.replace(/:\w+/g, "[^/]+")}$`).test(address));
    expect(answers("/api/hq/x/tracks/x/audio")).toBe(true); // the check really reads the paths
    // Vercel also serves each file at /api/<name>, whatever config.path says: the function itself refuses there.
    const { owner, ids } = await band();
    for (const [kind, handler] of Object.entries(HANDLERS)) {
      for (const address of [`/api/${kind}`, `/api/${kind}/${ids[kind]}`, `/api/tracks/${ids.tracks}/audio`]) {
        expect([address, answers(address)]).toEqual([address, false]);
        expect([address, (await handler(ask(address, owner))).status]).toEqual([address, 404]);
        expect([address, (await handler(ask(address))).status]).toEqual([address, 401]);
      }
    }
  });

  it("no gig change deletes the band cover photo, even one chosen after the request began", async () => {
    const site = siteOver(memoryKV(), logins);
    const { id, owner, repo, ids } = await band(site);
    const gig = await repo.createGig({ name: "With a photo", date: "2099-01-01", setlist: [], cover: ids.covers });
    const during = (then: () => Promise<unknown>) =>
      inHq((inner: Repo) => async (req) => {
        await then();
        return makeGigsHandler(inner)(req);
      }, () => site);
    const chosen = during(() => site.hqs.setCover(id, owner.id, ids.covers));
    expect((await chosen(ask(`/api/hq/${id}/gigs/${gig.id}`, { ...owner, method: "DELETE" }))).status).toBe(204);
    expect(await repo.getCover(ids.covers)).not.toBeNull();

    // With no band cover photo, a gig's photo goes with it.
    const second = await repo.createGig({ name: "With a photo", date: "2099-01-01", setlist: [], cover: ids.covers });
    const cleared = during(() => site.hqs.setCover(id, owner.id, ""));
    expect((await cleared(ask(`/api/hq/${id}/gigs/${second.id}`, { ...owner, method: "DELETE" }))).status).toBe(204);
    expect(await repo.getCover(ids.covers)).toBeNull();
  });

  it("photos and recordings stay on a phone for a day, and nothing else is stored on the way", async () => {
    const { id, owner, ids } = await band();
    const cacheOf = async (path: string, asking: Asking = owner) =>
      (await HANDLERS[path.split("/")[0]](ask(`/api/hq/${id}/${path}`, asking))).headers.get("Cache-Control");
    for (const path of [`covers/${ids.covers}`, `tracks/${ids.tracks}/audio`, `tracks/${ids.tracks}/parts/0`]) {
      expect([path, await cacheOf(path)]).toEqual([path, "private, max-age=86400"]);
      expect([path, await cacheOf(path, {})]).toEqual([path, "private, no-store"]);
    }
    expect(await cacheOf("songs")).toBe("private, no-store");
  });
});

describe("the login check", () => {
  /** A site of its own, with one HQ, and a handler that says it was reached. */
  async function setup(kv: KV = memoryKV(), now?: () => number) {
    const site = siteOver(kv, logins, now);
    const { id, owner } = await band(site);
    const make = vi.fn(() => async () => new Response("in"));
    return { site, id, owner, make, address: `/api/hq/${id}/songs`, handler: inHq(make, () => site) };
  }

  it("import, playlist and video need a login", async () => {
    const { cookie } = await someone();
    const body = { url: "https://example.com" };
    for (const [name, handler] of Object.entries({ import: importLink, playlist })) {
      expect(await codeOf(await handler(ask(`/api/${name}`, { method: "POST", body })))).toEqual([401, "login"]);
      expect((await handler(ask(`/api/${name}`, { method: "POST", body, cookie }))).status).toBe(422);
    }
    expect(await codeOf(await video(ask("/api/video/x")))).toEqual([401, "login"]);
    expect((await video(ask("/api/video/x", { cookie }))).status).toBe(400);
  });

  it("a change sent from another site is refused, a same-site one isn't", async () => {
    const { owner, address, handler } = await setup();
    const send = (method: string, headers: Record<string, string>, cookie: string | undefined = owner.cookie) =>
      handler(ask(address, { method, headers, cookie }));
    const elsewhere = ["https://evil.test", "https://band.test.evil.test", "https://band.test:8443", "null", "not an address", "band.test", "file:///x"];
    for (const Origin of elsewhere) {
      for (const method of ["POST", "PUT", "DELETE"]) expect([Origin, ...(await codeOf(await send(method, { Origin })))]).toEqual([Origin, 403, "origin"]);
      // Before anything about the login is said.
      expect(await codeOf(await handler(ask(address, { method: "POST", headers: { Origin } })))).toEqual([403, "origin"]);
      expect((await send("GET", { Origin })).status).toBe(200);
      expect((await send("HEAD", { Origin })).status).toBe(200);
    }
    expect((await send("POST", { Origin: HOST })).status).toBe(200);
    expect((await send("POST", {})).status).toBe(200); // not a browser
    // Behind a proxy, the address people see is in X-Forwarded-Host; the first when there are several.
    const Origin = "https://site.test";
    expect((await send("POST", { Origin, "X-Forwarded-Host": "site.test" })).status).toBe(200);
    expect((await send("POST", { Origin, "X-Forwarded-Host": "Site.test, inner.test" })).status).toBe(200);
    expect((await send("POST", { Origin, "X-Forwarded-Host": "inner.test, site.test" })).status).toBe(403);
    expect((await send("POST", { Origin: "file:///x", "X-Forwarded-Host": "" })).status).toBe(403);
  });

  it("a change from another site is refused for import too", async () => {
    const { cookie } = await someone();
    const res = await importLink(ask("/api/import", { method: "POST", cookie, body: {}, headers: { Origin: "https://evil.test" } }));
    expect(await codeOf(res)).toEqual([403, "origin"]);
  });

  it("a storage failure while checking the login is a 500, never a 401", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const broken of ["sessions/", "people/", "hqs/"]) {
      const kv = memoryKV();
      const { owner, address, handler, make } = await setup(kv);
      const getText = kv.getText;
      kv.getText = async (k) => (k.startsWith(broken) ? Promise.reject(new Error("storage is down")) : getText(k));
      expect([broken, (await handler(ask(address, owner))).status]).toEqual([broken, 500]);
      expect(make).not.toHaveBeenCalled();
    }
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it("answers for the login first, whatever the HQ says, and leaves no failure unhandled", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const kv = memoryKV();
      const { address, handler, make } = await setup(kv);
      expect(await codeOf(await handler(ask(`/api/hq/${NO_SUCH_HQ}/songs`)))).toEqual([401, "login"]);
      const getText = kv.getText;
      kv.getText = async (k) => (k.startsWith("hqs/") ? Promise.reject(new Error("storage is down")) : getText(k));
      expect(await codeOf(await handler(ask(address)))).toEqual([401, "login"]);
      expect(make).not.toHaveBeenCalled();
      await new Promise((done) => setTimeout(done, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("reads the login and the HQ at the same time", async () => {
    const kv = memoryKV();
    const { owner, address, handler } = await setup(kv);
    const getText = kv.getText;
    let hqAsked = () => {};
    const asked = new Promise<void>((done) => (hqAsked = done));
    kv.getText = async (k) => {
      if (k.startsWith("hqs/")) hqAsked();
      // Never answers unless the HQ is asked for meanwhile.
      if (k.startsWith("sessions/")) await asked;
      return getText(k);
    };
    expect((await handler(ask(address, owner))).status).toBe(200);
  });

  it("someone else's id with a token of your own opens nothing", async () => {
    const { site, owner, address, handler } = await setup();
    const stranger = await someone(site);
    const forged = `${owner.id}.${stranger.cookie.split(".")[1]}`;
    expect(await codeOf(await handler(ask(address, { cookie: forged })))).toEqual([401, "login"]);
  });

  it("a login that ended, ran out or lost its person counts as logged out", async () => {
    let time = Date.UTC(2026, 0, 1);
    const { site, owner, address, handler } = await setup(memoryKV(), () => time);
    const again = await site.people.startSession(owner.id);
    await site.people.endSession((await site.people.findSession(again))!);
    expect((await handler(ask(address, { cookie: again }))).status).toBe(401);
    expect((await handler(ask(address, owner))).status).toBe(200);
    time += SESSION_MS + 1;
    expect((await handler(ask(address, owner))).status).toBe(401);
    time -= SESSION_MS + 1;
    await site.kv.delete(`people/${owner.id}`);
    expect(await codeOf(await handler(ask(address, owner)))).toEqual([401, "login"]);
  });

  it("finds its cookie among others by its exact name", async () => {
    const { owner, address, handler } = await setup();
    const status = async (Cookie: string) => (await handler(ask(address, { headers: { Cookie } }))).status;
    expect(await status(`a=1; ${LOGIN_COOKIE}=${owner.cookie}; b=2`)).toBe(200);
    for (const name of [`x${LOGIN_COOKIE}`, `x-${LOGIN_COOKIE}`, `${LOGIN_COOKIE}2`, LOGIN_COOKIE.toUpperCase()]) {
      expect([name, await status(`${name}=${owner.cookie}`)]).toEqual([name, 401]);
    }
    expect(await status(`a=${LOGIN_COOKIE}=${owner.cookie}`)).toBe(401);
    expect(await status(LOGIN_COOKIE)).toBe(401);
  });

  it("hands over the person and their login", async () => {
    const { site, owner } = await setup();
    const { person, session } = await requireLogin(site, ask("/api/me", owner));
    expect([person.id, session.personId]).toEqual([owner.id, owner.id]);
  });

  it("lets a logged-in person through to the handler", async () => {
    const { site, owner } = await setup();
    const handler = vi.fn(async () => new Response("in"));
    expect((await loggedIn(handler, () => site)(ask("/api/x"))).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
    expect(await (await loggedIn(handler, () => site)(ask("/api/x", owner))).text()).toBe("in");
  });
});

describe("the login cookie", () => {
  it("can't be read by a page, and is only sent over https", () => {
    expect(loginCookie("abc", new Request("https://band.test/api/auth/login"))).toBe(
      "stereo-set-login=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000; Secure",
    );
    expect(loginCookie("abc", new Request("https://localhost.evil.test/"))).toMatch(/; Secure$/);
  });

  it("works without https on this computer", () => {
    expect(loginCookie("abc", new Request("http://localhost:8888/api/auth/login"))).toBe(
      "stereo-set-login=abc; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000",
    );
  });

  it("is cleared by an empty value", () => {
    expect(loginCookie("", new Request("https://band.test/"))).toBe("stereo-set-login=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure");
  });
});

describe("the live site", () => {
  it("is built for each request, so a missing setting is an error for that request and not a crash on load", async () => {
    vi.resetModules();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { storeKV: open } = await import("../../netlify/functions/lib/store.js");
    const { default: fresh } = await import("../../netlify/functions/songs.js");
    expect(open).not.toHaveBeenCalled();
    vi.mocked(open).mockImplementationOnce(() => {
      throw new Error("SUPABASE_URL is not set");
    });
    expect((await fresh(ask(`/api/hq/${NO_SUCH_HQ}/songs`))).status).toBe(500);
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ message: "SUPABASE_URL is not set" }));
    for (let i = 0; i < 3; i++) expect((await fresh(ask(`/api/hq/${NO_SUCH_HQ}/songs`))).status).toBe(401);
    expect(open).toHaveBeenCalledTimes(4);
  });

  it("needs the login service, even with the storage in Blobs", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("STORAGE_BACKEND", "blobs");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect((await songs(ask(`/api/hq/${NO_SUCH_HQ}/songs`))).status).toBe(500);
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ message: "SUPABASE_SECRET_KEY is not set" }));
  });
});

describe("routeParts", () => {
  it.each([
    ["/api/hq/H/songs", []],
    ["/api/hq/H/songs/batch", ["batch"]],
    ["/api/hq/H/tracks/T/parts/2", ["T", "parts", "2"]],
    ["/api/hq/H/covers/C/", ["C"]],
    ["/api/hq/H", ["H"]],
    ["/api/hq/H/members/P", ["H", "members", "P"]],
    ["/api/hq/H/songsheet", ["H", "songsheet"]],
    ["/api/songs/x", ["x"]],
    ["/api/tracks/hq/songs", ["hq", "songs"]],
  ])("%s", (path, parts) => {
    expect(routeParts(ask(path))).toEqual(parts);
  });

  it.each(["/api/video/%zz", "/api/hq/%E0%A4%A", "/api/x/a/%"])("%s is an address nothing has: a 404, not a failure", async (path) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { cookie } = await someone();
    const handler = loggedIn(async (req) => Response.json(routeParts(req)), () => live);
    const res = await handler(ask(path, { cookie }));
    expect([res.status, await res.json()]).toEqual([404, { message: "Not found" }]);
    expect(logged).not.toHaveBeenCalled();
  });
});
