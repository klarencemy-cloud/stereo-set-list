import { describe, it, expect, vi, afterEach } from "vitest";
import { CHUNK_SIZE } from "../../src/shared/types";
import {
  API_CACHE,
  AUDIO_CACHE,
  AUDIO_PART_SIZE,
  MAX_SAVED_TRACKS,
  savedAudioToDrop,
  serveTrackAudio,
  type AudioCacheLike,
  NETWORK_TIMEOUT_MS,
  SHELL_CACHE,
  SHELL_KEY,
  FRESH_HEADER,
  OUTDATED_HEADER,
  afterChange,
  assetUrlsFromHtml,
  cacheFirst,
  dropOldestTrack,
  saveShell,
  networkFirst,
  readApi,
  updateShell,
  routeFor,
  type CacheLike,
} from "../../src/sw/strategy";
import { mapCache } from "./mapCache";

const ORIGIN = "https://stereo-set.netlify.app";
const u = (path: string) => new URL(path, ORIGIN);

function fakeCache(initial: Record<string, string> = {}) {
  const store = new Map<string, Response>(Object.entries(initial).map(([k, v]) => [k, new Response(v)]));
  return { cache: mapCache(store), store };
}

afterEach(() => vi.useRealTimers());

describe("constants", () => {
  it("names the caches and the timeout", () => {
    expect(SHELL_CACHE).toBe("stereo-set-shell-v1");
    expect(API_CACHE).toBe("stereo-set-api-v2");
    expect(NETWORK_TIMEOUT_MS).toBe(4000);
    expect(SHELL_KEY).toBe("/index.html");
    expect(AUDIO_CACHE).toBe("stereo-set-audio-v2");
  });

  it("splits audio exactly as the server stores it (the worker can't import the shared constant)", () => {
    expect(AUDIO_PART_SIZE).toBe(CHUNK_SIZE);
  });
});

describe("routeFor", () => {
  it.each([
    ["GET", "/api/hq/h1/songs", false, "api"],
    ["GET", "/api/hq/h1/songs/s1", false, "api"],
    ["GET", "/api/hq/h1/gigs", false, "api"],
    ["GET", "/api/hq/h1/gigs/g1", false, "api"],
    ["PUT", "/api/hq/h1/songs/s1", false, "mutate"],
    ["POST", "/api/hq/h1/gigs", false, "mutate"],
    ["DELETE", "/api/hq/h1/gigs/g1", false, "mutate"],
    ["POST", "/api/hq/h1/songs", false, "mutate"],
    ["PUT", "/api/hq/h1/tracks/t1", false, "mutate"],
    ["DELETE", "/api/hq/h1/tracks/t1", false, "mutate"],
    ["POST", "/api/hq/h1/tracks/t1/song", false, "mutate"],
    ["PUT", "/api/hq/h1/tracks/t1/parts/2", false, "mutate"],
    ["POST", "/api/hq/h1/tracks", false, "watch"],
    ["POST", "/api/import", false, "watch"],
    ["GET", "/api/hq/h1/tracks/t1/parts/0", true, "pass"],
    ["GET", "/api/hq/h1/songs", true, "api"],
    ["GET", "/api/hq/h1/tracks", false, "watch"],
    ["GET", "/api/hq/h1/tracks/t1/parts/0", false, "watch"],
    // The streamed mp3: answered from the saved pieces when it can be, so a replay stays on the phone.
    ["GET", "/api/hq/h1/tracks/t1/audio", false, "audio"],
    ["GET", "/api/import", false, "watch"],
    ["GET", "/api/hq/h1/songs/s1/extra", false, "watch"],
    // Gig cover photos never change under their id: kept once loaded, so a gig saved for offline keeps its cover.
    ["GET", "/api/hq/h1/covers/c1", false, "cover"],
    ["GET", "/api/hq/h1/covers/c1", true, "cover"],
    ["POST", "/api/hq/h1/covers", false, "watch"],
    ["GET", "/api/hq/h1/covers/c1/extra", false, "watch"],
    // Never kept, but their answers can say that kept copies must go.
    ["GET", "/api/me", false, "watch"],
    ["GET", "/api/hq/h1", false, "watch"],
    ["PUT", "/api/hq/h1/members/p1", false, "watch"],
    ["POST", "/api/auth/logout", false, "watch"],
    ["GET", "/api/invites/K7QM-42XP/photo", false, "watch"],
    // The addresses from before there were HQs.
    ["GET", "/api/songs", false, "watch"],
    ["GET", "/api/covers/c1", false, "watch"],
    // Google's round trip is a page opening, which the worker leaves alone.
    ["GET", "/api/auth/google", true, "pass"],
    ["GET", "/api/auth/callback", true, "pass"],
    ["GET", "/assets/index-abc.js", false, "asset"],
    ["GET", "/songs/s1", true, "navigate"],
    ["GET", "/", true, "navigate"],
    ["GET", "/manifest.webmanifest", false, "pass"],
    ["GET", "/logo-192.png", false, "logo"],
    ["GET", "/logo-64.png", false, "logo"],
  ] as const)("%s %s (navigation: %s) → %s", (method, path, nav, expected) => {
    expect(routeFor(method, u(path), nav, ORIGIN)).toBe(expected);
  });

  it("passes other origins through", () => {
    expect(routeFor("GET", new URL("https://other.example/api/hq/h1/songs"), false, ORIGIN)).toBe("pass");
    expect(routeFor("GET", new URL("https://other.example/x"), true, ORIGIN)).toBe("pass");
  });
});

describe("cacheFirst", () => {
  it("returns a cached copy without loading", async () => {
    const { cache } = fakeCache({ "/assets/a.js": "cached" });
    const load = vi.fn(async () => new Response("net"));
    expect(await (await cacheFirst("/assets/a.js", cache, load)).text()).toBe("cached");
    expect(load).not.toHaveBeenCalled();
  });

  it("loads, stores and returns on a miss", async () => {
    const { cache, store } = fakeCache();
    const res = await cacheFirst("/assets/a.js", cache, async () => new Response("net"));
    expect(await res.text()).toBe("net");
    expect(await store.get("/assets/a.js")!.text()).toBe("net");
  });

  it("does not store an error response", async () => {
    const { cache, store } = fakeCache();
    const res = await cacheFirst("/assets/a.js", cache, async () => new Response("no", { status: 500 }));
    expect(res.status).toBe(500);
    expect(store.has("/assets/a.js")).toBe(false);
  });
});

describe("networkFirst", () => {
  it("returns and stores a fresh response", async () => {
    const { cache, store } = fakeCache({ "/api/hq/h1/songs": "old" });
    const res = await networkFirst("/api/hq/h1/songs", cache, async () => new Response("new"));
    expect(await res.text()).toBe("new");
    await Promise.resolve();
    expect(await store.get("/api/hq/h1/songs")!.clone().text()).toBe("new");
  });

  it("returns a server error without replacing the saved copy", async () => {
    const { cache, store } = fakeCache({ "/api/hq/h1/songs": "old" });
    const res = await networkFirst("/api/hq/h1/songs", cache, async () => new Response("boom", { status: 500 }));
    expect(res.status).toBe(500);
    expect(await store.get("/api/hq/h1/songs")!.clone().text()).toBe("old");
  });

  it("falls back to the saved copy when the network fails", async () => {
    const { cache } = fakeCache({ "/api/hq/h1/songs": "old" });
    const res = await networkFirst("/api/hq/h1/songs", cache, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await res.text()).toBe("old");
  });

  it("rejects when the network fails and nothing is saved", async () => {
    const { cache } = fakeCache();
    await expect(
      networkFirst("/api/hq/h1/songs", cache, async () => {
        throw new TypeError("Failed to fetch");
      }),
    ).rejects.toThrow("Failed to fetch");
  });

  it("uses the saved copy after 4 seconds of no answer", async () => {
    vi.useFakeTimers();
    const { cache } = fakeCache({ "/api/hq/h1/songs": "old" });
    const pending = networkFirst("/api/hq/h1/songs", cache, () => new Promise<Response>(() => {}));
    await vi.advanceTimersByTimeAsync(4000);
    expect(await (await pending).text()).toBe("old");
  });

  it("keeps waiting for a slow network when nothing is saved", async () => {
    vi.useFakeTimers();
    const { cache } = fakeCache();
    const pending = networkFirst(
      "/api/hq/h1/songs",
      cache,
      () => new Promise<Response>((r) => setTimeout(() => r(new Response("slow")), 10_000)),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await (await pending).text()).toBe("slow");
  });
});

describe("assetUrlsFromHtml", () => {
  it("finds the built script and stylesheet", () => {
    const html =
      '<script type="module" crossorigin src="/assets/index-a1.js"></script>' +
      '<link rel="stylesheet" crossorigin href="/assets/index-b2.css">' +
      '<link rel="manifest" href="/manifest.webmanifest">' +
      '<link rel="modulepreload" href="/assets/index-a1.js">';
    expect(assetUrlsFromHtml(html)).toEqual(["/assets/index-a1.js", "/assets/index-b2.css"]);
  });
});

describe("networkFirst options", () => {
  it("with no timeout, waits for a slow network even when a copy is saved", async () => {
    vi.useFakeTimers();
    const { cache } = fakeCache({ "/api/hq/h1/songs/s1": "old" });
    const pending = networkFirst(
      "/api/hq/h1/songs/s1",
      cache,
      () => new Promise<Response>((r) => setTimeout(() => r(new Response("fresh")), 10_000)),
      Infinity,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await (await pending).text()).toBe("fresh");
  });

  it("with no timeout, still falls back when the network fails", async () => {
    const { cache } = fakeCache({ "/api/hq/h1/songs/s1": "old" });
    const res = await networkFirst(
      "/api/hq/h1/songs/s1",
      cache,
      async () => {
        throw new TypeError("Failed to fetch");
      },
      Infinity,
    );
    expect(await res.text()).toBe("old");
  });

  it("hands a good response to a custom save instead of storing it", async () => {
    const { cache, store } = fakeCache();
    const save = vi.fn(async () => {});
    const res = await networkFirst("/index.html", cache, async () => new Response("page"), 4000, save);
    expect(await res.text()).toBe("page");
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.has("/index.html")).toBe(false);
  });

  it("names the header that asks for a fresh copy", () => {
    expect(FRESH_HEADER).toBe("X-Fresh");
  });
});

describe("saveShell", () => {
  const html = (js: string) =>
    new Response(`<script type="module" src="/assets/${js}"></script>`, {
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });

  it("stores a new page only once its scripts are saved", async () => {
    const { cache, store } = fakeCache({ "/index.html": "old page" });
    const loadAsset = vi.fn(async () => {
      expect(await store.get("/index.html")!.clone().text()).toBe("old page");
      return new Response("js");
    });
    await saveShell(html("main-new.js"), cache, loadAsset);
    expect(loadAsset).toHaveBeenCalledWith("/assets/main-new.js");
    expect(await store.get("/assets/main-new.js")!.text()).toBe("js");
    expect(await store.get("/index.html")!.text()).toContain("main-new.js");
  });

  it("does not download scripts it already has", async () => {
    const { cache } = fakeCache({ "/assets/main-a.js": "js" });
    const loadAsset = vi.fn(async () => new Response("js"));
    await saveShell(html("main-a.js"), cache, loadAsset);
    expect(loadAsset).not.toHaveBeenCalled();
  });

  it("keeps the old page when a script can't be saved", async () => {
    const { cache, store } = fakeCache({ "/index.html": "old page" });
    await expect(
      saveShell(html("main-new.js"), cache, async () => new Response("", { status: 404 })),
    ).rejects.toThrow();
    expect(await store.get("/index.html")!.text()).toBe("old page");
  });

  it("ignores a response that is not a web page", async () => {
    const { cache, store } = fakeCache({ "/index.html": "old page" });
    await saveShell(new Response("png", { headers: { "Content-Type": "image/png" } }), cache, vi.fn());
    expect(await store.get("/index.html")!.text()).toBe("old page");
  });
});

describe("serveTrackAudio", () => {
  const P = AUDIO_PART_SIZE;
  const SIZE = 2 * P + 10; // two whole pieces and a 10-byte last one
  const path = (id = "t1") => `/api/hq/h1/tracks/${id}/audio`;

  /** The test file's bytes: byte i is i % 251, so any slice can be checked. */
  const fileBytes = (start: number, end: number) => Uint8Array.from({ length: end - start + 1 }, (_, i) => (start + i) % 251);

  /** What the server sends for a range: at most to the end of the piece it starts in. */
  function serverAnswer(range: string) {
    const m = range.match(/bytes=(\d+)-(\d*)/)!;
    const start = Number(m[1]);
    const end = Math.min(m[2] === "" ? SIZE - 1 : Number(m[2]), (Math.floor(start / P) + 1) * P - 1, SIZE - 1);
    return new Response(fileBytes(start, end), {
      status: 206,
      headers: { "Content-Type": "audio/mpeg", ETag: '"t1"', "Content-Range": `bytes ${start}-${end}/${SIZE}` },
    });
  }

  function setup() {
    const store = new Map<string, Response>();
    const cache: AudioCacheLike = {
      ...mapCache(store),
      put: async (key, res) => {
        // As browsers do: the Cache API refuses partial answers.
        if (res.status === 206) throw new TypeError("Partial response (status code 206) is unsupported");
        store.set(key, new Response(await res.arrayBuffer(), res));
      },
    };
    const pending: Promise<unknown>[] = [];
    const load = vi.fn(async (range: string | null) => (range && /^bytes=\d/.test(range) ? serverAnswer(range) : new Response("whole")));
    const serve = async (range: string | null, id = "t1") => {
      const res = await serveTrackAudio(path(id), range, cache, () => load(range), (p) => pending.push(p));
      await Promise.all(pending);
      return res;
    };
    return { store, load, serve };
  }

  const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());
  /** toEqual goes through millions of bytes one by one, which took 16 seconds. */
  const sameBytes = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

  it("first play: asks the network for exactly what the player asked, and saves each whole piece", async () => {
    const { store, load, serve } = setup();
    const first = await serve("bytes=0-");
    expect(load).toHaveBeenCalledTimes(1);
    expect(first.headers.get("Content-Range")).toBe(`bytes 0-${P - 1}/${SIZE}`);
    await serve(`bytes=${P}-`);
    await serve(`bytes=${2 * P}-`); // the short last piece counts as whole
    expect([...store.keys()]).toEqual([`${path()}?part=0`, `${path()}?part=1`, `${path()}?part=2`]);
  });

  it("doesn't save part of a piece (Safari's 2-byte probe, a seek into the middle)", async () => {
    const { store, serve } = setup();
    await serve("bytes=0-1");
    await serve(`bytes=${P + 5}-`);
    expect(store.size).toBe(0);
  });

  it("replay: answers from the saved piece without the network, with the bytes and range asked for", async () => {
    const { load, serve } = setup();
    await serve("bytes=0-");
    load.mockClear();
    const res = await serve("bytes=100-");
    expect(load).not.toHaveBeenCalled();
    expect(res.status).toBe(206);
    expect(res.headers.get("Content-Range")).toBe(`bytes 100-${P - 1}/${SIZE}`);
    expect(res.headers.get("Content-Length")).toBe(String(P - 100));
    expect(res.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(res.headers.get("ETag")).toBe('"t1"');
    expect(sameBytes(await bytesOf(res), fileBytes(100, P - 1))).toBe(true);

    const probe = await serve("bytes=0-1");
    expect(probe.headers.get("Content-Range")).toBe(`bytes 0-1/${SIZE}`);
    expect(sameBytes(await bytesOf(probe), fileBytes(0, 1))).toBe(true);
    expect(load).not.toHaveBeenCalled();
  });

  it("goes to the network for a piece it hasn't saved", async () => {
    const { load, serve } = setup();
    await serve("bytes=0-");
    load.mockClear();
    await serve(`bytes=${P}-`);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("leaves requests with no range, or a range from the end, to the network", async () => {
    const { load, store, serve } = setup();
    expect(await (await serve(null)).text()).toBe("whole");
    await serve("bytes=-10");
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(0);
  });

  it(`keeps the ${MAX_SAVED_TRACKS} songs saved most recently, dropping the oldest whole`, async () => {
    const { store, serve } = setup();
    // Each song saves its short last piece (quick to build); the oldest saves two, to check both go.
    for (let i = 0; i <= MAX_SAVED_TRACKS; i++) {
      await serve(`bytes=${2 * P}-`, `t${i}`);
      if (i === 0) await serve("bytes=0-", "t0");
    }
    const ids = new Set([...store.keys()].map((k) => k.split("/")[5]));
    expect(ids.size).toBe(MAX_SAVED_TRACKS);
    expect(ids.has("t0")).toBe(false);
    expect(ids.has(`t${MAX_SAVED_TRACKS}`)).toBe(true);
  });
});

describe("savedAudioToDrop", () => {
  const saved = ["/api/hq/h1/tracks/t1/audio?part=0", "/api/hq/h1/tracks/t1/audio?part=1", "/api/hq/h1/tracks/t2/audio?part=0"];

  it("drops a deleted track's saved pieces", () => {
    expect(savedAudioToDrop("DELETE", u("/api/hq/h1/tracks/t1"), saved)).toEqual(saved.slice(0, 2));
  });

  it("keeps them for any other change (a rename doesn't change the sound)", () => {
    expect(savedAudioToDrop("PUT", u("/api/hq/h1/tracks/t1"), saved)).toEqual([]);
    expect(savedAudioToDrop("DELETE", u("/api/hq/h1/songs/t1"), saved)).toEqual([]);
  });
});

describe("afterChange: what a save does to the copies kept for offline", () => {
  const offline = async (): Promise<Response> => {
    throw new TypeError("Failed to fetch");
  };

  function setup(saved: Record<string, string>) {
    const { cache, store } = fakeCache(saved);
    const change = (method: string, path: string, answer = "{}") => afterChange(method, u(path), new Response(answer), cache);
    return { cache, store, change };
  }

  const GIG = { "/api/hq/h1/songs": "list", "/api/hq/h1/songs/s1": "one", "/api/hq/h1/songs/s2": "two", "/api/hq/h1/gigs": "gigs", "/api/hq/h1/gigs/g1": "gig" };

  it("a changed song still opens offline, as it was saved", async () => {
    const { cache, change } = setup(GIG);
    await change("PUT", "/api/hq/h1/songs/s1", "one, in the new key");
    expect(await (await networkFirst("/api/hq/h1/songs/s1", cache, offline)).text()).toBe("one, in the new key");
  });

  it("a gig saved for offline still opens whole after a song, the setlist or a recording changes", async () => {
    const { cache, change } = setup(GIG);
    await change("PUT", "/api/hq/h1/songs/s1");
    await change("PUT", "/api/hq/h1/gigs/g1");
    await change("PUT", "/api/hq/h1/tracks/t1/parts/0");
    await change("PUT", "/api/hq/h1/tracks/t1");
    await change("POST", "/api/hq/h1/songs");
    for (const path of Object.keys(GIG)) expect((await networkFirst(path, cache, offline)).ok).toBe(true);
  });

  it("never stores a list of imported songs as if it were one song", async () => {
    const { store, change } = setup(GIG);
    await change("POST", "/api/hq/h1/songs/batch", "[]");
    expect(store.has("/api/hq/h1/songs/batch")).toBe(false);
  });

  it("drops a deleted song or gig", async () => {
    const { store, change } = setup(GIG);
    await change("DELETE", "/api/hq/h1/songs/s1");
    await change("DELETE", "/api/hq/h1/gigs/g1");
    expect([...store.keys()]).toEqual(["/api/hq/h1/songs", "/api/hq/h1/songs/s2", "/api/hq/h1/gigs"]);
  });

  it("a list from before the change waits for a slow server instead of showing after 4 seconds", async () => {
    vi.useFakeTimers();
    const { cache, store, change } = setup(GIG);
    await change("PUT", "/api/hq/h1/songs/s1");
    const slow = () => new Promise<Response>((r) => setTimeout(() => r(new Response("new list")), 9_000));
    const pending = networkFirst("/api/hq/h1/songs", cache, slow);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(await (await pending).text()).toBe("new list");
    // The new answer is an ordinary copy again.
    expect(store.get("/api/hq/h1/songs")!.headers.has(OUTDATED_HEADER)).toBe(false);
  });

  it("uses that list after all when the slow connection fails", async () => {
    vi.useFakeTimers();
    const { cache, change } = setup(GIG);
    await change("PUT", "/api/hq/h1/songs/s1");
    const drops = () => new Promise<Response>((_, reject) => setTimeout(() => reject(new TypeError("Failed to fetch")), 9_000));
    const pending = networkFirst("/api/hq/h1/songs", cache, drops);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(await (await pending).text()).toBe("list");
  });

  it("a gig waits for a slow server after one of the songs is deleted, and still opens with no signal", async () => {
    vi.useFakeTimers();
    const { cache, change } = setup(GIG);
    await change("DELETE", "/api/hq/h1/songs/s1");
    expect(await (await networkFirst("/api/hq/h1/gigs/g1", cache, offline)).text()).toBe("gig");
    const slow = () => new Promise<Response>((r) => setTimeout(() => r(new Response("gig without the song")), 9_000));
    const pending = networkFirst("/api/hq/h1/gigs/g1", cache, slow);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(await (await pending).text()).toBe("gig without the song");
  });

  describe("when a bandmate saved first (409)", () => {
    const refused = (body: unknown) => new Response(JSON.stringify(body), { status: 409 });

    it("the bandmate's version opens offline, and the list counts as outdated", async () => {
      const { cache, store } = setup(GIG);
      const theirs = { id: "s1", title: "Their title" };
      await afterChange("PUT", u("/api/hq/h1/songs/s1"), refused({ message: "Someone else changed this song.", current: theirs }), cache);
      const opened = await networkFirst("/api/hq/h1/songs/s1", cache, offline);
      expect(await opened.json()).toEqual(theirs);
      expect(opened.headers.get("Content-Type")).toBe("application/json");
      expect(opened.headers.has(OUTDATED_HEADER)).toBe(false);
      expect(store.get("/api/hq/h1/songs")!.headers.has(OUTDATED_HEADER)).toBe(true);
    });

    it.each([
      ["none", refused({ message: "Someone else changed this gig." })],
      ["an answer that can't be read", new Response("<html>", { status: 409 })],
    ])("with %s in place of their version, the old copy counts as outdated but is kept", async (_what, answer) => {
      const { cache, store } = setup(GIG);
      await afterChange("PUT", u("/api/hq/h1/gigs/g1"), answer, cache);
      expect(await (await networkFirst("/api/hq/h1/gigs/g1", cache, offline)).text()).toBe("gig");
      expect(store.get("/api/hq/h1/gigs/g1")!.headers.has(OUTDATED_HEADER)).toBe(true);
      expect(store.get("/api/hq/h1/gigs")!.headers.has(OUTDATED_HEADER)).toBe(true);
    });
  });

  it("when the song is gone (404), its old copy counts as outdated but is kept, not replaced by the refusal", async () => {
    const { cache, store } = setup(GIG);
    await afterChange("PUT", u("/api/hq/h1/songs/s1"), new Response('{"message":"song not found"}', { status: 404 }), cache);
    expect(await (await networkFirst("/api/hq/h1/songs/s1", cache, offline)).text()).toBe("one");
    for (const path of ["songs/s1", "songs", "gigs", "gigs/g1"]) {
      expect(store.get(`/api/hq/h1/${path}`)!.headers.has(OUTDATED_HEADER), path).toBe(true);
    }
    expect(store.get("/api/hq/h1/songs/s2")!.headers.has(OUTDATED_HEADER)).toBe(false);
  });

  it("keeps a saved copy's own headers when marking it", async () => {
    const { store, change } = setup({});
    store.set("/api/hq/h1/songs", new Response("[]", { headers: { "Content-Type": "application/json" } }));
    await change("POST", "/api/hq/h1/songs");
    expect(store.get("/api/hq/h1/songs")!.headers.get("Content-Type")).toBe("application/json");
    expect(store.get("/api/hq/h1/songs")!.headers.has(OUTDATED_HEADER)).toBe(true);
  });
});

describe("readApi: a song, gig or list for a page", () => {
  const broken = async () => new Response("Something went wrong", { status: 500 });
  const read = (cache: CacheLike, load: () => Promise<Response>, fresh = false) => readApi("/api/hq/h1/gigs/g1", cache, load, fresh);

  it("shows the saved copy when the server is failing, as it does with no signal", async () => {
    const { cache, store } = fakeCache({ "/api/hq/h1/gigs/g1": "saved gig" });
    expect(await (await read(cache, broken)).text()).toBe("saved gig");
    expect(await store.get("/api/hq/h1/gigs/g1")!.clone().text()).toBe("saved gig");
  });

  it("passes the error on when nothing is saved", async () => {
    expect((await read(fakeCache().cache, broken)).status).toBe(500);
  });

  it("passes on what the server says about the gig itself (deleted, say)", async () => {
    const { cache } = fakeCache({ "/api/hq/h1/gigs/g1": "saved gig" });
    expect((await read(cache, async () => new Response("{}", { status: 404 }))).status).toBe(404);
  });

  it("never answers a request for a fresh copy (Edit song) with a saved one because of a server error", async () => {
    const { cache } = fakeCache({ "/api/hq/h1/gigs/g1": "saved gig" });
    expect((await read(cache, broken, true)).status).toBe(500);
  });
});

describe("a script that is gone after a deploy (the site answers with its web page instead)", () => {
  const page = () => new Response("<!doctype html>", { status: 200, headers: { "Content-Type": "text/html; charset=UTF-8" } });

  it("isn't saved under the script's name", async () => {
    const { cache, store } = fakeCache();
    await cacheFirst("/assets/jspdf-old.js", cache, async () => page());
    expect(store.size).toBe(0);
  });

  it("is asked for again when a phone already saved the page as the script", async () => {
    const { cache, store } = fakeCache();
    store.set("/assets/jspdf.js", page());
    const res = await cacheFirst("/assets/jspdf.js", cache, async () => new Response("script"));
    expect(await res.text()).toBe("script");
    expect(await store.get("/assets/jspdf.js")!.clone().text()).toBe("script");
  });

  it("never becomes part of the offline app: the page before it stays", async () => {
    const { cache, store } = fakeCache({ "/index.html": "old page" });
    const res = new Response('<script type="module" src="/assets/main-new.js"></script>', { headers: { "Content-Type": "text/html" } });
    await expect(saveShell(res, cache, async () => page())).rejects.toThrow();
    expect(await store.get("/index.html")!.text()).toBe("old page");
    expect(store.has("/assets/main-new.js")).toBe(false);
  });
});

describe("when the phone's storage is full", () => {
  const full = () => Object.assign(new Error("full"), { name: "QuotaExceededError" });

  /** A cache of audio pieces, and a room that holds `limit` things counting them. */
  function setup(limit: number, tracks: string[]) {
    const audio = new Map(tracks.map((t) => [`/api/hq/h1/tracks/${t}/audio?part=0`, new Response("mp3")]));
    const api = new Map<string, Response>();
    const cacheOf = (store: Map<string, Response>): AudioCacheLike => ({
      ...mapCache(store),
      put: async (key, res) => {
        if (!store.has(key) && audio.size + api.size >= limit) throw full();
        store.set(key, res);
      },
    });
    return { audio, api, audioCache: cacheOf(audio), apiCache: cacheOf(api) };
  }

  it("saving a gig's song drops the recording saved longest ago to make room", async () => {
    const { audio, api, audioCache, apiCache } = setup(2, ["t1", "t2"]);
    const res = await readApi("/api/hq/h1/songs/s1", apiCache, async () => new Response("song"), false, () => dropOldestTrack(audioCache));
    expect(await res.text()).toBe("song");
    expect(await api.get("/api/hq/h1/songs/s1")!.clone().text()).toBe("song");
    expect([...audio.keys()]).toEqual(["/api/hq/h1/tracks/t2/audio?part=0"]);
  });

  it("still shows the song when there is nothing left to drop", async () => {
    const { api, audioCache, apiCache } = setup(0, []);
    const res = await readApi("/api/hq/h1/songs/s1", apiCache, async () => new Response("song"), false, () => dropOldestTrack(audioCache));
    expect(await res.text()).toBe("song");
    expect(api.size).toBe(0);
  });

  it("saving a recording drops an older one, never a piece of the same one", async () => {
    const { audio, audioCache } = setup(2, ["t1", "t2"]);
    const pending: Promise<unknown>[] = [];
    const piece = () =>
      new Response(new Uint8Array(10), { status: 206, headers: { "Content-Range": `bytes ${AUDIO_PART_SIZE}-${AUDIO_PART_SIZE + 9}/${AUDIO_PART_SIZE + 10}` } });
    await serveTrackAudio("/api/hq/h1/tracks/t1/audio", `bytes=${AUDIO_PART_SIZE}-`, audioCache, async () => piece(), (p) => pending.push(p));
    await Promise.all(pending);
    expect([...audio.keys()]).toEqual(["/api/hq/h1/tracks/t1/audio?part=0", "/api/hq/h1/tracks/t1/audio?part=1"]);
  });

  it("drops nothing for any other failure", async () => {
    const { audio, audioCache, apiCache } = setup(9, ["t1"]);
    const broken: CacheLike = { ...apiCache, put: async () => Promise.reject(new TypeError("no")) };
    await readApi("/api/hq/h1/songs/s1", broken, async () => new Response("song"), false, () => dropOldestTrack(audioCache));
    expect(audio.size).toBe(1);
  });
});

describe("updateShell: a new version of the app after a deploy", () => {
  const page = (...assets: string[]) =>
    new Response(assets.map((a) => `<script src="/assets/${a}"></script>`).join(""), { headers: { "Content-Type": "text/html" } });

  function setup() {
    const { cache, store } = fakeCache();
    const load = vi.fn(async (url: string) => new Response(`file ${url}`));
    const assets = () => [...store.keys()].filter((k) => k.startsWith("/assets/")).sort();
    return { store, load, assets, deploy: (...files: string[]) => updateShell(page(...files), cache, load) };
  }

  it("drops the scripts of versions before the last, so they don't pile up", async () => {
    const { assets, deploy } = setup();
    await deploy("main-AAAAAAA1.js", "main-AAAAAAA1.css", "helpers-HHHHHHH1.js");
    await deploy("main-BBBBBBB2.js", "main-AAAAAAA1.css", "helpers-HHHHHHH1.js");
    // The version before stays for now: a tab may still be showing it.
    expect(assets()).toContain("/assets/main-AAAAAAA1.js");
    await deploy("main-CCCCCC-3.js", "main-DDDDDDD4.css", "helpers-HHHHHHH1.js");
    expect(assets()).toEqual([
      "/assets/helpers-HHHHHHH1.js",
      "/assets/main-AAAAAAA1.css",
      "/assets/main-BBBBBBB2.js",
      "/assets/main-CCCCCC-3.js",
      "/assets/main-DDDDDDD4.css",
    ]);
  });

  it("keeps files the page doesn't name, such as the stage PDF's libraries", async () => {
    const { store, assets, deploy } = setup();
    store.set("/assets/jspdf.es.min-PPPPPPP1.js", new Response("pdf"));
    for (const v of ["AAAAAAA1", "BBBBBBB2", "CCCCCCC3"]) await deploy(`main-${v}.js`);
    expect(assets()).toContain("/assets/jspdf.es.min-PPPPPPP1.js");
  });

  it("the same version again changes nothing", async () => {
    const { assets, deploy } = setup();
    await deploy("main-AAAAAAA1.js");
    await deploy("main-BBBBBBB2.js");
    await deploy("main-BBBBBBB2.js");
    expect(assets()).toEqual(["/assets/main-AAAAAAA1.js", "/assets/main-BBBBBBB2.js"]);
  });

  it("drops nothing when the new version couldn't be saved whole", async () => {
    const { load, store, assets, deploy } = setup();
    await deploy("main-AAAAAAA1.js");
    load.mockResolvedValue(new Response("", { status: 404 }));
    await expect(deploy("main-BBBBBBB2.js")).rejects.toThrow();
    expect(assets()).toEqual(["/assets/main-AAAAAAA1.js"]);
    expect(await store.get("/index.html")!.clone().text()).toContain("AAAAAAA1");
  });

  it("saves the site's logos too, so they show offline", async () => {
    const { store, load, deploy } = setup();
    await deploy("main-AAAAAAA1.js");
    expect(await store.get("/logo-192.png")!.clone().text()).toBe("file /logo-192.png");
    expect(store.has("/logo-64.png")).toBe(true);
    load.mockClear();
    await deploy("main-AAAAAAA1.js");
    expect(load).not.toHaveBeenCalled();
  });

  it("still saves the app when a logo can't load", async () => {
    const { store, load, deploy } = setup();
    load.mockImplementation(async (url: string) => (url.includes("logo") ? Promise.reject(new TypeError("no")) : new Response("js")));
    await deploy("main-AAAAAAA1.js");
    expect(store.has("/index.html")).toBe(true);
  });
});

describe("a change saved while the phone's storage is full", () => {
  /** Room for `limit` saved answers; `recordings` can be dropped, each making room for one more. */
  function setup(limit: number, recordings: number) {
    const { cache, store } = fakeCache({ "/api/hq/h1/songs": "list", "/api/hq/h1/songs/s1": "old key" });
    // As a full phone does it: replacing a copy needs room for the new one beside the old.
    const full: AudioCacheLike = {
      ...cache,
      put: async (key, res) => {
        if (store.size >= limit) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
        store.set(key, res);
      },
    };
    const makeRoom = async () => {
      if (recordings === 0) return false;
      recordings--;
      limit++;
      return true;
    };
    return { store, save: () => afterChange("PUT", u("/api/hq/h1/songs/s1"), new Response("new key"), full, makeRoom) };
  }

  it("drops a recording to keep the song as it was saved, and to mark the list outdated", async () => {
    const { store, save } = setup(2, 1);
    await save();
    expect(await store.get("/api/hq/h1/songs/s1")!.clone().text()).toBe("new key");
    expect(store.get("/api/hq/h1/songs")!.headers.has(OUTDATED_HEADER)).toBe(true);
  });

  it("with nothing to drop, never leaves the old song passing for the new one", async () => {
    const { store, save } = setup(2, 0);
    await save();
    expect(await store.get("/api/hq/h1/songs/s1")!.clone().text()).toBe("new key");
  });

  it("keeps the old song, marked outdated, when the new one doesn't fit even in its place", async () => {
    const { cache, store } = fakeCache({ "/api/hq/h1/songs/s1": "old key" });
    const put: CacheLike["put"] = async (key, res) => {
      if ((await res.clone().text()) === "new key") throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
      store.set(key, res);
    };
    await afterChange("PUT", u("/api/hq/h1/songs/s1"), new Response("new key"), { ...cache, put });
    expect(await store.get("/api/hq/h1/songs/s1")!.clone().text()).toBe("old key");
    expect(store.get("/api/hq/h1/songs/s1")!.headers.has(OUTDATED_HEADER)).toBe(true);
  });
});
