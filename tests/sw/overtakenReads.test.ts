import { afterEach, describe, expect, it, vi } from "vitest";
import { API_CACHE, OUTDATED_HEADER, afterChange, readApi, type AudioCacheLike } from "../../src/sw/strategy";
import { mapCache } from "./mapCache";

/**
 * A read the server answered before a change, but that reaches the phone after it: its older answer must not end up
 * passing for the current copy. The app's own caches have the same rule (createStore in src/app/cache.ts).
 */

const ORIGIN = "https://band.test";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A phone with these copies saved. As in the browser, a copy is only saved once all of it has arrived. */
function phone(copies: Record<string, string> = {}) {
  const store = new Map(Object.entries(copies).map(([path, text]) => [path, new Response(text)]));
  const cache: AudioCacheLike = {
    ...mapCache(store),
    put: async (path, res) => void store.set(path, new Response(await res.arrayBuffer(), res)),
  };
  /** What is kept for a path: its text, and whether it is marked outdated. */
  const kept = async (path: string) => {
    const copy = store.get(path);
    return copy && { text: await copy.clone().text(), outdated: copy.headers.has(OUTDATED_HEADER) };
  };
  const change = (method: string, path: string, answer = "{}", status = 200) =>
    afterChange(method, new URL(path, ORIGIN), new Response(answer, { status }), cache);
  return { cache, store, kept, change };
}

/** A page opening `path` on a slow signal; `land` lets the server's answer through and gives what the page got. */
function slowRead(cache: AudioCacheLike, path: string, answer: Response | string = "before the change") {
  let arrive!: (res: Response) => void;
  const page = readApi(path, cache, () => new Promise<Response>((r) => (arrive = r)), false);
  return {
    land: async () => {
      arrive(typeof answer === "string" ? new Response(answer) : answer);
      return (await page).text();
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a read overtaken by a change", () => {
  it.each([
    ["songs list", "/api/hq/h1/songs", "PUT", "/api/hq/h1/songs/s1"],
    ["songs list", "/api/hq/h1/songs", "POST", "/api/hq/h1/songs"],
    ["songs list", "/api/hq/h1/songs", "PUT", "/api/hq/h1/tracks/t1"],
    ["gigs list", "/api/hq/h1/gigs", "PUT", "/api/hq/h1/gigs/g1"],
    ["gig", "/api/hq/h1/gigs/g1", "DELETE", "/api/hq/h1/songs/s1"],
  ])("leaves the saved %s (%s) marked outdated after %s %s", async (_what, path, method, changed) => {
    const { cache, kept, change } = phone({ [path]: "saved" });
    const read = slowRead(cache, path);
    await change(method, changed);
    expect(await read.land()).toBe("before the change");
    expect(await kept(path)).toEqual({ text: "saved", outdated: true });
  });

  it.each(["/api/hq/h1/songs/s1", "/api/hq/h1/gigs/g1"])("doesn't replace the new version a save of %s stored", async (path) => {
    const { cache, kept, change } = phone({ [path]: "saved" });
    const read = slowRead(cache, path);
    await change("PUT", path, "after the change");
    expect(await read.land()).toBe("before the change");
    expect(await kept(path)).toEqual({ text: "after the change", outdated: false });
  });

  it("doesn't replace the bandmate's version a refused save (409) brought", async () => {
    const { cache, kept, change } = phone();
    const read = slowRead(cache, "/api/hq/h1/songs/s1");
    await change("PUT", "/api/hq/h1/songs/s1", JSON.stringify({ current: { title: "Theirs" } }), 409);
    await read.land();
    expect(await kept("/api/hq/h1/songs/s1")).toEqual({ text: '{"title":"Theirs"}', outdated: false });
  });

  it.each([
    ["songs list", "/api/hq/h1/songs", "PUT", "/api/hq/h1/songs/s1"],
    ["gigs list", "/api/hq/h1/gigs", "PUT", "/api/hq/h1/gigs/g1"],
    ["gig", "/api/hq/h1/gigs/g1", "DELETE", "/api/hq/h1/songs/s1"],
    ["song", "/api/hq/h1/songs/s1", "DELETE", "/api/hq/h1/tracks/t1"],
  ])("is kept, marked outdated, when no other %s is saved (%s, %s %s)", async (_what, path, method, changed) => {
    const { cache, kept, change } = phone();
    const read = slowRead(cache, path);
    await change(method, changed);
    expect(await read.land()).toBe("before the change");
    expect(await kept(path)).toEqual({ text: "before the change", outdated: true });
  });

  it.each(["/api/hq/h1/songs/s1", "/api/hq/h1/gigs/g1"])("doesn't bring back %s when the change deleted it", async (path) => {
    const { cache, store, change } = phone({ [path]: "saved" });
    const read = slowRead(cache, path);
    await change("DELETE", path);
    await read.land();
    expect(store.has(path)).toBe(false);
  });

  it("counts as overtaken when the change comes while the answer is still arriving", async () => {
    const { cache, kept, change } = phone({ "/api/hq/h1/songs/s1": "saved" });
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const read = slowRead(cache, "/api/hq/h1/songs/s1", new Response(new ReadableStream({ start: (c) => void (body = c) })));
    const landed = read.land();
    await pause(0); // the headers are here, the words aren't
    await change("PUT", "/api/hq/h1/songs/s1", "after the change");
    body.enqueue(new TextEncoder().encode("before the change"));
    body.close();
    expect(await landed).toBe("before the change");
    expect(await kept("/api/hq/h1/songs/s1")).toEqual({ text: "after the change", outdated: false });
  });

  it("doesn't win when it is being saved at the very moment of the change", async () => {
    const { cache, kept, change } = phone({ "/api/hq/h1/songs/s1": "saved" });
    const put = cache.put;
    cache.put = async (path, res) => {
      if ((await res.clone().text()) === "before the change") await pause(20);
      await put(path, res);
    };
    const landed = slowRead(cache, "/api/hq/h1/songs/s1").land();
    await pause(5);
    await change("PUT", "/api/hq/h1/songs/s1", "after the change");
    await landed;
    expect(await kept("/api/hq/h1/songs/s1")).toEqual({ text: "after the change", outdated: false });
  });

  it("doesn't replace what a read started after the change saved", async () => {
    const { cache, kept, change } = phone({ "/api/hq/h1/songs": "saved" });
    const early = slowRead(cache, "/api/hq/h1/songs");
    await change("PUT", "/api/hq/h1/songs/s1");
    await slowRead(cache, "/api/hq/h1/songs", "after the change").land();
    await early.land();
    expect(await kept("/api/hq/h1/songs")).toEqual({ text: "after the change", outdated: false });
  });
});

it("a read that a change has nothing to do with is saved as usual", async () => {
  const { cache, kept, change } = phone({ "/api/hq/h1/songs/s2": "saved" });
  const song = slowRead(cache, "/api/hq/h1/songs/s2", "the server's");
  const gig = slowRead(cache, "/api/hq/h1/gigs/g1", "the server's");
  await change("PUT", "/api/hq/h1/songs/s1");
  await Promise.all([song.land(), gig.land()]);
  expect(await kept("/api/hq/h1/songs/s2")).toEqual({ text: "the server's", outdated: false });
  expect(await kept("/api/hq/h1/gigs/g1")).toEqual({ text: "the server's", outdated: false });
});

it("the worker stays on until a slow read is saved, so no new version of it takes over that doesn't know of the read", async () => {
  vi.useFakeTimers();
  let onFetch!: (event: unknown) => void;
  const { cache, kept } = phone({ "/api/hq/h1/songs": "saved" });
  vi.stubGlobal("self", {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: typeof onFetch) => void (type === "fetch" && (onFetch = listener)),
  });
  vi.stubGlobal("caches", { open: async (name: string) => (name === API_CACHE ? cache : mapCache(new Map())) });
  vi.stubGlobal("fetch", () => new Promise((r) => setTimeout(() => r(new Response("the server's")), 9_000)));
  await import("../../src/sw/sw");

  let page!: Promise<Response>;
  const work: Promise<unknown>[] = [];
  const request = new Request(`${ORIGIN}/api/hq/h1/songs`);
  onFetch({ request, respondWith: (answer: Promise<Response>) => (page = answer), waitUntil: (p: Promise<unknown>) => work.push(p) });
  await vi.advanceTimersByTimeAsync(4_000);
  expect(await (await page).text()).toBe("saved");

  let done = false;
  void Promise.all(work).then(() => (done = true));
  await vi.advanceTimersByTimeAsync(4_000);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(done).toBe(true);
  expect(await kept("/api/hq/h1/songs")).toEqual({ text: "the server's", outdated: false });
});
