import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeLocation } from "./fakeLocation";

const KEY = "stereo-set:hq";

/** The app as a tab has it that opens with `id` remembered on this phone. */
async function tabWith(id: string | null) {
  vi.resetModules();
  if (id === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, id);
  return import("../../src/app/hq");
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("the open HQ", () => {
  it("is part of every band data address", async () => {
    const { currentHqId, hqAddress } = await tabWith("h1");
    expect(currentHqId()).toBe("h1");
    expect(hqAddress("/songs")).toBe("/api/hq/h1/songs");
  });

  it("a tab keeps its HQ when another tab switches", async () => {
    const { hqAddress } = await tabWith("h1");
    localStorage.setItem("stereo-set:hq", "h2");
    expect(hqAddress("/songs")).toBe("/api/hq/h1/songs");
  });

  it("can't reach another address through an odd id", async () => {
    expect((await tabWith("../me?")).hqAddress("/songs")).toBe("/api/hq/..%2Fme%3F/songs");
  });

  it("there may be none, and then nothing has an address", async () => {
    const { currentHqId, hqAddress } = await tabWith(null);
    expect(currentHqId()).toBeNull();
    expect(() => hqAddress("/songs")).toThrow();
  });

  it("is none when this phone's storage is blocked", async () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new DOMException("blocked", "SecurityError"); }, removeItem: () => {} });
    expect((await tabWith(null)).currentHqId()).toBeNull();
  });

  it("with none open, api calls fail as a rejected promise, not on the spot", async () => {
    await tabWith(null);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { api } = await import("../../src/app/api");
    await expect(api.listSongs()).rejects.toThrow();
    await expect(api.deleteSong("s1")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("openFirstHq", () => {
  it("opens an HQ where none was, without a page load, and remembers it", async () => {
    const { openFirstHq, currentHqId, hqAddress } = await tabWith(null);
    openFirstHq("h1");
    expect(currentHqId()).toBe("h1");
    expect(hqAddress("/songs")).toBe("/api/hq/h1/songs");
    expect(localStorage.getItem(KEY)).toBe("h1");
  });

  it("never changes the HQ that is open, nor what another tab remembered", async () => {
    const { openFirstHq, currentHqId } = await tabWith("h1");
    localStorage.setItem(KEY, "h3");
    openFirstHq("h2");
    expect(currentHqId()).toBe("h1");
    expect(localStorage.getItem(KEY)).toBe("h3");
  });

  it("opens it for this page when storage is blocked", async () => {
    const refuse = () => { throw new DOMException("blocked", "SecurityError"); };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: () => {} });
    const { openFirstHq, currentHqId } = await tabWith(null);
    openFirstHq("h1");
    expect(currentHqId()).toBe("h1");
  });
});

describe("goToHq", () => {
  it("says true once the HQ is remembered, also when that one was already", async () => {
    const { goToHq } = await tabWith("h1");
    fakeLocation("/");
    expect(goToHq("h2")).toBe(true);
    expect(goToHq("h2")).toBe(true);
  });

  it.each([
    ["full", (real: Storage) => real.getItem(KEY)],
    ["blocked", () => { throw new DOMException("blocked", "SecurityError"); }],
  ])("says false and loads nothing when storage is %s", async (_what, getItem) => {
    const { goToHq } = await tabWith("h1");
    const { loads } = fakeLocation("/songs");
    const real = localStorage;
    vi.stubGlobal("localStorage", { getItem: () => getItem(real), setItem: () => { throw new DOMException("no", "QuotaExceededError"); } });
    expect(goToHq("h2")).toBe(false);
    expect(loads).toEqual([]);
  });

  it("remembers the HQ, then opens its home page or the page asked for", async () => {
    const { goToHq, currentHqId } = await tabWith("h1");
    const { loads } = fakeLocation("/songs", () => expect(localStorage.getItem(KEY)).toBe("h2"));
    goToHq("h2");
    goToHq("h2", "/gigs/g1");
    expect(loads).toEqual(["/", "/gigs/g1"]);
    // This page is still the old HQ's until the new one has loaded.
    expect(currentHqId()).toBe("h1");
  });

  it.each([
    ["the address that is open", "/songs/s1?gig=g1", "/songs/s1?gig=g1"],
    ["the address that is open, with its hash", "/songs/s1?gig=g1#chorus", "/songs/s1?gig=g1#chorus"],
    ["another hash", "/songs/s1#verse", "/songs/s1#chorus"],
    ["a hash where there was none", "/songs/s1", "/songs/s1#chorus"],
    ["an empty hash", "/songs/s1", "/songs/s1#"],
    ["no hash where there was one", "/songs/s1#verse", "/songs/s1"],
    ["the same page of another search", "/songs/s1?gig=g1#chorus", "/songs/s1?gig=g2#chorus"],
  ])("loads the page for %s", async (_what, from, to) => {
    const { goToHq } = await tabWith("h1");
    const { loads } = fakeLocation(from);
    goToHq("h2", to);
    expect(loads).toEqual([to]);
  });
});

describe("forgetHq", () => {
  it("removes the remembered HQ", async () => {
    (await tabWith("h1")).forgetHq();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("leaves a switch made in another tab", async () => {
    const { forgetHq } = await tabWith("h1");
    localStorage.setItem(KEY, "h2");
    forgetHq();
    expect(localStorage.getItem(KEY)).toBe("h2");
  });
});

it("cover photos and recordings are served from the open HQ, a band's photo from its own", async () => {
  await tabWith("h1");
  const { coverUrl, hqCoverUrl, invitePhotoUrl } = await import("../../src/app/cover");
  const { trackAudioUrl } = await import("../../src/app/upload");
  expect(coverUrl("c1")).toBe("/api/hq/h1/covers/c1");
  expect(trackAudioUrl("t1")).toBe("/api/hq/h1/tracks/t1/audio");
  expect(hqCoverUrl("h2", "c1")).toBe("/api/hq/h2/covers/c1");
  expect(invitePhotoUrl("K7QM-42XP")).toBe("/api/invites/K7QM-42XP/photo");
});

it("no file in src/ outside hq.ts builds a band data address itself", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && f !== join("app", "hq.ts"));
  expect(files).toContain(join("app", "api.ts"));
  const found = files.flatMap((file) =>
    readFileSync(join("src", file), "utf8")
      .split("\n")
      .flatMap((line, i) => (/\/api\/(songs|gigs|tracks|covers|events|categories)/.test(line) ? [`${file}:${i + 1} ${line.trim()}`] : [])),
  );
  expect(found).toEqual([]);
});
