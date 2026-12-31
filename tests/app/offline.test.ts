import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { listGigs: vi.fn(), getGig: vi.fn(), listSongs: vi.fn(), getSong: vi.fn(), getCover: vi.fn() } };
});

import { api, ApiError } from "../../src/app/api";
import { NOT_READY, canSaveOffline, offlineSaveReport, registerServiceWorker, saveGigForOffline } from "../../src/app/offline";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

function mockServiceWorker(sw: object | undefined) {
  if (sw === undefined) delete (navigator as unknown as Record<string, unknown>).serviceWorker;
  else Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: sw });
}

afterEach(() => {
  mockServiceWorker(undefined);
  vi.unstubAllEnvs();
});

describe("registerServiceWorker", () => {
  it("registers /sw.js in a production build", () => {
    vi.stubEnv("PROD", true);
    const register = vi.fn(async () => ({}));
    mockServiceWorker({ register });
    registerServiceWorker();
    expect(register).toHaveBeenCalledWith("/sw.js");
  });

  it("does not register during development", () => {
    vi.stubEnv("PROD", false);
    const register = vi.fn(async () => ({}));
    mockServiceWorker({ register });
    registerServiceWorker();
    expect(register).not.toHaveBeenCalled();
  });

  it("removes a leftover worker during development, then reloads", async () => {
    vi.stubEnv("PROD", false);
    const unregister = vi.fn(async () => true);
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    vi.stubGlobal("caches", { keys: async () => ["stereo-set-api-v1", "other"], delete: vi.fn(async () => true) });
    mockServiceWorker({ register: vi.fn(), getRegistrations: async () => [{ unregister }] });
    registerServiceWorker();
    await new Promise((r) => setTimeout(r, 0));
    expect(unregister).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does nothing when the browser has no service workers", () => {
    vi.stubEnv("PROD", true);
    expect(() => registerServiceWorker()).not.toThrow();
  });

  it("ignores a failed registration", async () => {
    vi.stubEnv("PROD", true);
    mockServiceWorker({ register: vi.fn(async () => Promise.reject(new Error("blocked"))) });
    registerServiceWorker();
    await new Promise((r) => setTimeout(r, 0));
  });
});

describe("saveGigForOffline", () => {
  const summary = (id: string) => ({ id, title: id });
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listGigs.mockResolvedValue([]);
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a", "gone", "b", "c"] });
    mocked.listSongs.mockResolvedValue([summary("a"), summary("b"), summary("c")]);
    mocked.getSong.mockImplementation(async (id: string) => ({ id }));
    mocked.getCover.mockResolvedValue(undefined);
    mockServiceWorker({ register: vi.fn(), controller: {} });
  });

  it("says offline saving is possible only with service workers", () => {
    expect(canSaveOffline()).toBe(true);
    mockServiceWorker(undefined);
    expect(canSaveOffline()).toBe(false);
  });

  it("loads the gig list, the gig, the song list and every song in setlist order", async () => {
    expect(await saveGigForOffline("g1")).toEqual({ saved: 3, total: 3 });
    expect(mocked.listGigs).toHaveBeenCalledTimes(1);
    expect(mocked.getGig).toHaveBeenCalledWith("g1");
    expect(mocked.getSong.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c"]);
  });

  it("loads the gig's cover photo too, when it has one", async () => {
    await saveGigForOffline("g1");
    expect(mocked.getCover).not.toHaveBeenCalled();
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a"], cover: "c1" });
    await saveGigForOffline("g1");
    expect(mocked.getCover).toHaveBeenCalledWith("c1");
  });

  it("still saves the songs when the cover photo can't load (the gig shows another picture offline)", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a"], cover: "c1" });
    mocked.getCover.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    expect(await saveGigForOffline("g1")).toEqual({ saved: 1, total: 1 });
  });

  it("loads the songs one at a time", async () => {
    let inFlight = 0;
    let most = 0;
    mocked.getSong.mockImplementation(async (id: string) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return { id };
    });
    await saveGigForOffline("g1");
    expect(most).toBe(1);
  });

  it("asks the browser to keep the saved copies", async () => {
    const persist = vi.fn(async () => true);
    Object.defineProperty(navigator, "storage", { configurable: true, value: { persist } });
    try {
      await saveGigForOffline("g1");
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).storage;
    }
  });

  it("still saves when the browser refuses to keep storage", async () => {
    const persist = vi.fn(async () => Promise.reject(new Error("no")));
    Object.defineProperty(navigator, "storage", { configurable: true, value: { persist } });
    try {
      expect(await saveGigForOffline("g1")).toEqual({ saved: 3, total: 3 });
    } finally {
      delete (navigator as unknown as Record<string, unknown>).storage;
    }
  });

  it("counts songs that could not be saved", async () => {
    mocked.getSong.mockImplementation(async (id: string) => {
      if (id === "b") throw new ApiError(0, "offline");
      return { id };
    });
    expect(await saveGigForOffline("g1")).toEqual({ saved: 2, total: 3 });
  });

  it("fails when the gig itself cannot be loaded", async () => {
    mocked.getGig.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    await expect(saveGigForOffline("g1")).rejects.toThrow("Can't reach the server.");
    expect(mocked.getSong).not.toHaveBeenCalled();
  });

  it("refuses before the service worker controls the page", async () => {
    mockServiceWorker({ register: vi.fn(), controller: null });
    await expect(saveGigForOffline("g1")).rejects.toThrow(NOT_READY);
    expect(mocked.getGig).not.toHaveBeenCalled();
    expect(NOT_READY).toBe("Offline mode is still setting up. Reload the page and try again.");
  });
});

describe("saveGigForOffline counts only what the phone really kept", () => {
  const kept = new Set<string>();
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listGigs.mockResolvedValue([]);
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a", "b"] });
    mocked.listSongs.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    mocked.getSong.mockImplementation(async (id: string) => ({ id }));
    mockServiceWorker({ register: vi.fn(), controller: {} });
    kept.clear();
    for (const k of ["/api/hq/h1/gigs/g1", "/api/hq/h1/songs", "/api/hq/h1/songs/a", "/api/hq/h1/songs/b"]) kept.add(k);
    vi.stubGlobal("caches", { match: async (key: string) => (kept.has(key) ? new Response("{}") : undefined) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("counts every song when all are there", async () => {
    expect(await saveGigForOffline("g1")).toEqual({ saved: 2, total: 2 });
  });

  it("doesn't count a song that loaded but couldn't be stored (storage full)", async () => {
    kept.delete("/api/hq/h1/songs/b");
    expect(await saveGigForOffline("g1")).toEqual({ saved: 1, total: 2 });
  });

  it("fails and says why when the gig itself, or the songs list it needs, wasn't stored", async () => {
    for (const k of ["/api/hq/h1/gigs/g1", "/api/hq/h1/songs"]) {
      kept.delete(k);
      const error = await saveGigForOffline("g1").catch((e: unknown) => e);
      expect(offlineSaveReport({ error })).toEqual({ kind: "bad", text: "Could not save for offline. Not enough storage." });
      kept.add(k);
    }
  });

  it("asks the server for each song, however slow, rather than settle for an old copy", async () => {
    await saveGigForOffline("g1");
    expect(mocked.getSong).toHaveBeenCalledWith("a", { fresh: true });
  });
});
