import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_CACHE,
  AUDIO_CACHE,
  AUDIO_PART_SIZE,
  OUTDATED_HEADER,
  SHELL_CACHE,
  copiesToForget,
  forgetCopies,
  readApi,
  type AudioCacheLike,
} from "../../src/sw/strategy";
import { mapCache } from "./mapCache";

/** Which answers take saved copies off this phone, and that nothing on its way brings them back. */

const ORIGIN = "https://band.test";
const pause = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---- A phone with the real worker (src/sw/sw.ts) on it ----

interface WorkerEvent {
  request: unknown;
  respondWith(answer: Promise<Response>): void;
  waitUntil(work: Promise<unknown>): void;
}
let onFetch: (event: WorkerEvent) => void;

const phone = new Map<string, Map<string, Response>>();
const copiesIn = (name: string) => {
  if (!phone.has(name)) phone.set(name, new Map());
  return phone.get(name)!;
};
/** As in the browser, a copy is only saved once all of it has arrived. */
const openCache = (name: string): AudioCacheLike => ({
  ...mapCache(copiesIn(name)),
  put: async (key, res) => void copiesIn(name).set(key, new Response(await res.arrayBuffer(), res)),
});
const saved = () => [...copiesIn(API_CACHE).keys(), ...copiesIn(AUDIO_CACHE).keys()].sort();
const savedText = (path: string) => copiesIn(API_CACHE).get(path)?.clone().text();

const API_COPIES = ["songs", "songs/s1", "gigs", "gigs/g1", "covers/c1"];
const inHq = (hq: string) => [...API_COPIES.map((p) => `/api/hq/${hq}/${p}`), `/api/hq/${hq}/tracks/t1/audio?part=0`].sort();

/** Saves songs, gigs, a cover photo and a recording of these HQs on the phone. */
function keep(...hqs: string[]) {
  for (const hq of hqs) {
    for (const path of inHq(hq)) copiesIn(path.includes("/audio") ? AUDIO_CACHE : API_CACHE).set(path, new Response(`saved ${path}`));
  }
}

let work: Promise<unknown>[] = [];
/** The answer to each request. By request, as the worker looks at the saved copies first and asks a moment later. */
const answers = new Map<unknown, Response | Promise<Response>>();
/** What the worker asked the server for, as it gave it to `fetch`. */
let asked: [unknown, RequestInit | undefined][] = [];
/** The page asks for `path`, and the server gives `answer` (or nothing gets through). Undefined when the worker stays out of it. `own` gets what the worker still does after answering. */
function ask(method: string, path: string, answer: Response | Promise<Response>, more: { mode?: string; range?: string } = {}, own: Promise<unknown>[] = []) {
  const request = { method, url: ORIGIN + path, mode: more.mode ?? "cors", headers: new Headers(more.range ? { Range: more.range } : {}), signal: new AbortController().signal };
  // The worker passes on the page's request, or makes its own for the same address.
  answers.set(request, answer).set(request.url, answer);
  let page: Promise<Response> | undefined;
  onFetch({
    request,
    respondWith: (a) => (page = a),
    waitUntil: (w) => void (work.push(w), own.push(w)),
  });
  return page;
}
/** The same on a slow signal: `land` lets the answer through and waits until the worker is done with it. */
function slowly(method: string, path: string, more?: { range: string }) {
  let arrive!: (res: Response) => void;
  const own: Promise<unknown>[] = [];
  const page = ask(method, path, new Promise<Response>((r) => (arrive = r)), more, own)!;
  return {
    land: async (answer: Response) => {
      await pause();
      arrive(answer);
      const got = await page;
      await Promise.all(own);
      return got;
    },
  };
}
const refusal = (status: number, code: string, more = {}) => Response.json({ message: "No.", code, ...more }, { status });
const done = () => new Response(null, { status: 204 });
const removedFrom = (hq: string) => ask("GET", `/api/hq/${hq}/songs`, refusal(403, "not-member"));
const logOut = () => ask("POST", "/api/auth/logout", done());
const wholePiece = () =>
  new Response("mp3", { status: 206, headers: { "Content-Range": `bytes ${AUDIO_PART_SIZE}-${AUDIO_PART_SIZE + 2}/${AUDIO_PART_SIZE + 3}` } });

beforeAll(async () => {
  vi.stubGlobal("self", {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: typeof onFetch) => void (type === "fetch" && (onFetch = listener)),
  });
  await import("../../src/sw/sw");
});
beforeEach(() => {
  phone.clear();
  work = [];
  answers.clear();
  asked = [];
  vi.stubGlobal("fetch", async (request: unknown, init?: RequestInit) => (asked.push([request, init]), answers.get(request)));
  vi.stubGlobal("caches", { open: async (name: string) => openCache(name) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ---- Which answers ----

describe("copiesToForget", () => {
  it.each([
    ["POST", "/api/auth/logout", 204, undefined, "all"],
    ["DELETE", "/api/me", 204, undefined, "all"],
    ["GET", "/api/me", 401, "login", "all"],
    ["GET", "/api/hq/h1/songs", 401, "login", "all"],
    ["PUT", "/api/hq/h1/songs/s1", 403, "not-member", "/api/hq/h1/"],
    ["GET", "/api/hq/h1", 403, "not-member", "/api/hq/h1/"],
    ["GET", "/api/hq/h1/tracks/t1/audio", 410, "deleted", "/api/hq/h1/"],
    ["POST", "/api/hq/h1/leave", 204, undefined, "/api/hq/h1/"],
    ["DELETE", "/api/hq/h1", 204, undefined, "/api/hq/h1/"],
    // Nothing of these means the person lost anything.
    ["POST", "/api/auth/logout", 500, undefined, null],
    ["DELETE", "/api/me", 409, "owner", null],
    ["PUT", "/api/me", 200, undefined, null],
    ["POST", "/api/auth/login", 204, undefined, null],
    ["POST", "/api/auth/login", 400, "wrong", null],
    ["GET", "/api/hq/h1/songs", 401, undefined, null],
    ["POST", "/api/hq/h1/leave", 403, "role", null],
    ["DELETE", "/api/hq/h1", 403, "role", null],
    ["DELETE", "/api/hq/h1/songs/s1", 204, undefined, null],
    ["DELETE", "/api/hq/h1/members/p1", 200, undefined, null],
    ["DELETE", "/api/hq/h1/invite", 200, undefined, null],
    ["PUT", "/api/hq/h1", 403, "origin", null],
    ["GET", "/api/invites/K7QM-42XP", 410, "invite-ended", null],
    ["GET", "/api/hq/h1/songs", 403, "deleted", null],
    ["GET", "/api/hq/h1/songs", 410, "not-member", null],
    ["GET", "/api/hq/h1/songs", 200, undefined, null],
  ] as const)("%s %s answered %s %s → %s", (method, path, status, code, expected) => {
    expect(copiesToForget(method, path, status, code)).toBe(expected);
  });
});

describe("what goes", () => {
  it("being removed from h1 deletes h1's songs and recordings and keeps h2's", async () => {
    keep("h1", "h2", "h10");
    expect((await removedFrom("h1"))!.status).toBe(403);
    expect(saved()).toEqual([...inHq("h2"), ...inHq("h10")].sort());
  });

  it("logging out deletes every HQ's, and keeps the app's own files", async () => {
    keep("h1", "h2");
    copiesIn(SHELL_CACHE).set("/index.html", new Response("page"));
    expect((await logOut())!.status).toBe(204);
    expect(saved()).toEqual([]);
    expect([...copiesIn(SHELL_CACHE).keys()]).toEqual(["/index.html"]);
  });

  it.each([
    ["the tracks list, which is never kept", "GET", "/api/hq/h1/tracks"],
    ["a song", "GET", "/api/hq/h1/songs/s9"],
    ["a save", "PUT", "/api/hq/h1/songs/s1"],
    ["a cover photo", "GET", "/api/hq/h1/covers/c9"],
    ["a recording", "GET", "/api/hq/h1/tracks/t9/audio"],
    ["the HQ itself", "GET", "/api/hq/h1"],
  ])("a login that has ended is noticed on %s", async (_what, method, path) => {
    keep("h1", "h2");
    const page = await ask(method, path, refusal(401, "login"), { range: "bytes=0-" });
    expect(await page!.json()).toMatchObject({ code: "login" });
    expect(saved()).toEqual([]);
  });

  it.each([500, 502, 503])("a %s never forgets anything", async (status) => {
    keep("h1");
    for (const code of ["login", "not-member", "deleted"]) {
      await ask("GET", "/api/hq/h1/tracks", refusal(status, code));
      await ask("GET", "/api/me", refusal(status, code));
      await ask("POST", "/api/auth/logout", refusal(status, code));
    }
    expect(saved()).toEqual(inHq("h1"));
  });

  it("no signal never forgets anything", async () => {
    keep("h1");
    const noSignal = () => Promise.reject(new TypeError("Failed to fetch"));
    await expect(ask("GET", "/api/me", noSignal())).rejects.toThrow("Failed to fetch");
    await expect(ask("POST", "/api/auth/logout", noSignal())).rejects.toThrow("Failed to fetch");
    expect(await (await ask("GET", "/api/hq/h1/songs", noSignal()))!.text()).toBe("saved /api/hq/h1/songs");
    expect(saved()).toEqual(inHq("h1"));
  });

  it("a wrong password (400) forgets nothing", async () => {
    keep("h1");
    expect((await ask("POST", "/api/auth/login", refusal(400, "wrong")))!.status).toBe(400);
    expect(saved()).toEqual(inHq("h1"));
  });

  it("a song changed in h1 leaves h2's saved list alone", async () => {
    keep("h1", "h2");
    await ask("PUT", "/api/hq/h1/songs/s1", new Response("changed"));
    await ask("DELETE", "/api/hq/h1/tracks/t1", done());
    const marked = [...copiesIn(API_CACHE)].filter(([, copy]) => copy.headers.has(OUTDATED_HEADER)).map(([path]) => path);
    expect(marked).toContain("/api/hq/h1/songs");
    expect(marked.filter((path) => !path.startsWith("/api/hq/h1/"))).toEqual([]);
    expect(saved()).toEqual(expect.arrayContaining(inHq("h2")));
  });
});

const me = (...hqs: object[]) => Response.json({ id: "p1", hqs });

describe("the answer to GET /api/me names the HQs this person is in", () => {

  it("so the copies of any other, or of a deleted one, go", async () => {
    keep("h1", "h10", "h2", "h3");
    const page = await ask("GET", "/api/me", me({ id: "h10" }, { id: "h2" }, { id: "h3", deleted: { until: "2027-01-01", canRestore: true } }));
    expect(await page!.json()).toMatchObject({ id: "p1" });
    expect(saved()).toEqual([...inHq("h10"), ...inHq("h2")].sort());
  });

  it("and a read of one that is still on its way isn't saved", async () => {
    const [mine, other] = [slowly("GET", "/api/hq/h2/songs"), slowly("GET", "/api/hq/h1/songs")];
    await ask("GET", "/api/me", me({ id: "h2" }));
    await mine.land(new Response("mine"));
    await other.land(new Response("not mine"));
    expect(saved()).toEqual(["/api/hq/h2/songs"]);
  });

  it("nor is one that finishes while the saved copies are being listed", async () => {
    const other = slowly("GET", "/api/hq/h1/songs");
    await pause();
    vi.stubGlobal("caches", {
      open: async (name: string) => ({ ...openCache(name), keys: async () => { const keys = await openCache(name).keys(); await pause(20); return keys; } }),
    });
    const list = ask("GET", "/api/me", me({ id: "h2" }));
    await pause(5);
    await other.land(new Response("not mine"));
    await list;
    expect(saved()).toEqual([]);
  });

  const deleted = { id: "h1", deleted: { until: "2027-01-01", canRestore: true } };
  it.each([
    ["joining", "/api/invites/K7QM-42XP/join", me({ id: "h2" })],
    ["making", "/api/hq", me({ id: "h2" })],
    ["restoring", "/api/hq/h1/restore", me({ id: "h2" }, deleted)],
  ])("but one asked for before %s an HQ, and answered after, doesn't take that HQ's new copies", async (_what, path, old) => {
    const early = slowly("GET", "/api/me");
    await ask("POST", path, Response.json({ id: "h1" }));
    keep("h1");
    const read = slowly("GET", "/api/hq/h1/songs/s9");
    await early.land(old);
    await read.land(new Response("song"));
    expect(saved()).toEqual([...inHq("h1"), "/api/hq/h1/songs/s9"].sort());
    // The next one was asked for after it, and counts again.
    await ask("GET", "/api/me", me({ id: "h2" }));
    expect(saved()).toEqual([]);
  });

  it.each([
    ["a join that was refused", "/api/invites/K7QM-42XP/join", () => refusal(410, "invite-ended")],
    ["another change", "/api/hq/h2/invite", () => Response.json({})],
  ])("%s in between makes no difference to it", async (_what, path, answer) => {
    keep("h1");
    const early = slowly("GET", "/api/me");
    await ask("POST", path, answer());
    await early.land(me({ id: "h2" }));
    expect(saved()).toEqual([]);
  });

  it.each([
    ["no list", () => Response.json({})],
    ["null", () => Response.json(null)],
    ["a web page", () => new Response("<html>")],
  ])("but %s says nothing, and forgets nothing", async (_what, answer) => {
    keep("h1");
    expect((await ask("GET", "/api/me", answer()))!.ok).toBe(true);
    expect(saved()).toEqual(inHq("h1"));
  });
});

describe("nothing on its way brings a forgotten copy back", () => {
  const LOADS = [
    ["a song", "/api/hq/h1/songs/s1", () => new Response("song"), undefined],
    ["the songs list", "/api/hq/h1/songs", () => new Response("[]"), undefined],
    ["a gig", "/api/hq/h1/gigs/g1", () => new Response("gig"), undefined],
    ["a cover photo", "/api/hq/h1/covers/c1", () => new Response("photo"), undefined],
    ["a piece of a recording", "/api/hq/h1/tracks/t1/audio", wholePiece, { range: `bytes=${AUDIO_PART_SIZE}-` }],
  ] as const;

  it.each(LOADS)("a read that finishes after logging out isn't saved: %s", async (_what, path, answer, more) => {
    const read = slowly("GET", path, more);
    await pause();
    await logOut();
    expect((await read.land(answer())).ok).toBe(true);
    expect(saved()).toEqual([]);
  });

  it.each(LOADS)("without logging out it is: %s", async (_what, path, answer, more) => {
    await slowly("GET", path, more).land(answer());
    expect(saved()).toHaveLength(1);
  });

  it.each(LOADS)("nor when only the end of it comes after: %s", async (_what, path, answer, more) => {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const { status, headers } = answer();
    const page = ask("GET", path, new Response(new ReadableStream({ start: (c) => void (body = c) }), { status, headers }), more);
    await pause();
    await logOut();
    body.enqueue(new TextEncoder().encode("mp3"));
    body.close();
    await (await page!).arrayBuffer();
    await Promise.all(work);
    await pause();
    expect(saved()).toEqual([]);
  });

  it("a read of h1 that finishes after removal from h1 isn't saved, one of h2 is", async () => {
    const [h1, h2] = [slowly("GET", "/api/hq/h1/songs"), slowly("GET", "/api/hq/h2/songs")];
    await removedFrom("h1");
    await h1.land(new Response("h1's"));
    await h2.land(new Response("h2's"));
    expect(saved()).toEqual(["/api/hq/h2/songs"]);
  });

  it.each([
    ["before", ["change", "forget"]],
    ["after", ["forget", "change"]],
  ])("a change %s the forgetting makes no difference", async (_when, order) => {
    const reads = [slowly("GET", "/api/hq/h1/songs"), slowly("GET", "/api/hq/h1/gigs/g1")];
    for (const step of order) {
      if (step === "forget") await removedFrom("h1");
      else await ask("DELETE", "/api/hq/h1/songs/s1", done());
    }
    for (const read of reads) await read.land(new Response("old"));
    expect(saved()).toEqual([]);
  });

  it("a save the server answers after logging out isn't kept either", async () => {
    const save = slowly("PUT", "/api/hq/h1/songs/s1");
    await logOut();
    expect(await (await save.land(new Response("changed"))).text()).toBe("changed");
    expect(saved()).toEqual([]);
  });

  it("nor when the song is deleted in between", async () => {
    const save = slowly("PUT", "/api/hq/h1/songs/s1");
    await logOut();
    await ask("DELETE", "/api/hq/h1/songs/s1", done());
    await save.land(new Response("changed"));
    expect(saved()).toEqual([]);
  });

  it("reads after logging in again are saved as usual", async () => {
    await logOut();
    await ask("GET", "/api/hq/h1/songs", new Response("[]"));
    expect(saved()).toEqual(["/api/hq/h1/songs"]);
  });
});

describe("a request that was refused never gets a saved copy instead", () => {
  const PATH = "/api/hq/h1/songs";
  /** A read of the saved songs list whose saved copy takes 10 ms to look up, and is still there after the forgetting. */
  function setup(load: () => Promise<Response>) {
    keep("h1");
    const cache: AudioCacheLike = { ...openCache(API_CACHE), delete: () => Promise.reject(new Error("stuck")) };
    const match = cache.match;
    cache.match = async (key) => {
      await pause(10);
      return match(key);
    };
    return { page: readApi(PATH, cache, load, false), forget: () => forgetCopies("all", async (name) => (name === API_CACHE ? cache : openCache(name))) };
  }

  it("when the refusal comes just as the wait for a weak signal is over", async () => {
    vi.useFakeTimers();
    let arrive!: (res: Response) => void;
    const { page, forget } = setup(() => new Promise((r) => (arrive = r)));
    await vi.advanceTimersByTimeAsync(4_005); // the saved copy is being looked up
    void forget();
    arrive(refusal(401, "login"));
    await vi.advanceTimersByTimeAsync(50);
    expect((await page).status).toBe(401);
  });

  it("when the server fails or the signal drops after the copies were forgotten", async () => {
    const failing = setup(async () => (await pause(20), new Response("", { status: 500 })));
    await failing.forget();
    expect((await failing.page).status).toBe(500);
    const dropped = setup(async () => (await pause(20), Promise.reject(new TypeError("Failed to fetch"))));
    dropped.page.catch(() => {});
    await dropped.forget();
    await expect(dropped.page).rejects.toThrow("Failed to fetch");
  });
});

describe("the page and its answer", () => {
  it("waits until the copies are gone, so a reload right after finds none", async () => {
    keep("h1");
    vi.stubGlobal("caches", {
      open: async (name: string) => ({ ...openCache(name), delete: async (key: string) => (await pause(20), copiesIn(name).delete(key)) }),
    });
    await logOut();
    expect(saved()).toEqual([]);
  });

  const broken = () => Promise.reject(new Error("storage is broken"));
  it.each([
    ["opened", { open: broken }],
    ["listed", { open: async (name: string) => ({ ...openCache(name), keys: broken }) }],
    ["deleted", { open: async (name: string) => ({ ...openCache(name), delete: broken }) }],
  ])("still arrives when the saved copies can't be %s", async (_what, caches) => {
    keep("h1");
    vi.stubGlobal("caches", caches);
    expect((await logOut())!.status).toBe(204);
    expect(await (await ask("GET", "/api/me", Response.json({ hqs: [] })))!.json()).toEqual({ hqs: [] });
    expect(await (await ask("PUT", "/api/hq/h1/songs/s1", refusal(403, "not-member")))!.json()).toMatchObject({ code: "not-member" });
  });

  describe.each([
    ["opened", { open: broken }],
    ["listed", { open: async (name: string) => ({ ...openCache(name), keys: broken }) }],
  ])("and when they can't be %s", (_what, brokenCaches) => {
    it.each([
      ["logging out", () => logOut()],
      ["leaving", () => ask("POST", "/api/hq/h1/leave", done())],
      ["no longer being listed", () => ask("GET", "/api/me", me())],
    ])("a read on its way still isn't saved after %s", async (_how, lose) => {
      const read = slowly("GET", "/api/hq/h1/songs");
      await pause();
      const working = caches;
      vi.stubGlobal("caches", brokenCaches);
      await lose();
      vi.stubGlobal("caches", working);
      await read.land(new Response("[]"));
      expect(saved()).toEqual([]);
    });
  });

  it.each([[API_CACHE, AUDIO_CACHE], [AUDIO_CACHE, API_CACHE]])("%s that can't be opened doesn't keep %s", async (stuck, other) => {
    keep("h1");
    vi.stubGlobal("caches", { open: async (name: string) => (name === stuck ? broken() : openCache(name)) });
    await logOut();
    expect(copiesIn(stuck).size).toBeGreaterThan(0);
    expect(copiesIn(other).size).toBe(0);
  });

  it("one copy that can't be deleted doesn't keep the others", async () => {
    keep("h1");
    const stuck = "/api/hq/h1/songs";
    vi.stubGlobal("caches", {
      open: async (name: string) => ({ ...openCache(name), delete: async (key: string) => (key === stuck ? broken() : (await pause(name === API_CACHE ? 20 : 0), copiesIn(name).delete(key))) }),
    });
    await logOut();
    expect(saved()).toEqual([stuck]);
  });

  it.each([
    ["GET", "/api/me"],
    ["GET", "/api/hq/h1"],
    ["POST", "/api/auth/login"],
    ["GET", "/api/invites/K7QM-42XP"],
    ["GET", "/api/invites/K7QM-42XP/photo"],
    ["GET", "/api/hq/h1/tracks"],
  ])("%s %s is passed on as it is and never saved", async (method, path) => {
    const answer = new Response("the server's");
    const got = await ask(method, path, answer);
    expect(got).toBe(answer);
    expect(await got!.text()).toBe("the server's");
    expect([...phone.values()].flatMap((copies) => [...copies.keys()])).toEqual([]);
  });

  it.each(["/api/auth/google?join=K7QM-42XP", "/api/auth/callback?code=x"])("a page opening %s is left to the browser", (path) => {
    expect(ask("GET", path, done(), { mode: "navigate" })).toBeUndefined();
  });

  it("another site's /api/ is left to the browser", () => {
    let answered = false;
    onFetch({ request: { method: "GET", url: "https://other.example/api/me", mode: "cors", headers: new Headers() }, respondWith: () => (answered = true), waitUntil: () => {} });
    expect(answered).toBe(false);
  });
});

it("a kept song is the server's own answer", async () => {
  await ask("GET", "/api/hq/h1/songs/s1", new Response("song"));
  expect(await savedText("/api/hq/h1/songs/s1")).toBe("song");
});

describe("photos and recordings come from the server itself, not from what the browser kept of them for a day", () => {
  const PHOTO = "/api/hq/h1/covers/c1";
  const AUDIO = "/api/hq/h1/tracks/t1/audio";

  it.each([
    ["a photo", PHOTO, {}],
    ["a photo opened in a tab", PHOTO, { mode: "navigate" }],
    ["a recording", AUDIO, { mode: "no-cors" }],
    ["a piece of a recording", AUDIO, { mode: "no-cors", range: `bytes=${AUDIO_PART_SIZE}-` }],
  ])("%s", async (_what, path, more: { mode?: string; range?: string }) => {
    const got = await ask("GET", path, more.range ? wholePiece() : new Response("bytes"), more);
    expect(await got!.text()).toBe(more.range ? "mp3" : "bytes");
    await Promise.all(work);

    expect(asked).toHaveLength(1);
    const [address, init] = asked[0];
    expect(address).toBe(ORIGIN + path);
    expect(init).toMatchObject({ cache: "no-store", mode: "same-origin", signal: expect.any(AbortSignal) });
    expect([...new Headers(init!.headers)]).toEqual(more.range ? [["range", more.range]] : []);
    expect(saved()).toEqual(path === PHOTO ? [PHOTO] : more.range ? [`${AUDIO}?part=1`] : []);
  });
});
