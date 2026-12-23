import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: { ...actual.api, getSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn(), listGigs: vi.fn() },
  };
});

import { api, ApiError } from "../../src/app/api";
import { CACHE_TTL_MS } from "../../src/app/cache";
import { clearLists, loadList, peekList, refreshList } from "../../src/app/listCache";
import { toSongSummary } from "../../src/shared/song";
import {
  clearSongCache,
  loadGig,
  loadGigAndSongs,
  loadSetlist,
  loadSong,
  peekGig,
  peekSetlist,
  peekSong,
  prefetchSong,
  rememberGig,
  rememberSong,
} from "../../src/app/songCache";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const song = (id: string, bandKey = "A") => ({
  id, title: id, artist: "X", sourceUrl: null, originalKey: "A", bandKey, capo: 0, content: "", bpm: null, beatsPerBar: null, updatedAt: "x",
});

beforeEach(() => {
  clearSongCache();
  clearLists();
  Object.values(mocked).filter((f) => vi.isMockFunction(f)).forEach((f) => f.mockReset());
  mocked.getSong.mockImplementation(async (id: string) => song(id));
});
afterEach(() => vi.useRealTimers());

describe("songCache", () => {
  it("keeps entries for 60 seconds", () => {
    expect(CACHE_TTL_MS).toBe(60_000);
  });

  it("fetches a song once for two loads", async () => {
    const [a, b] = await Promise.all([loadSong("s1"), loadSong("s1")]);
    await loadSong("s1");
    expect(a).toEqual(song("s1"));
    expect(b).toEqual(song("s1"));
    expect(mocked.getSong).toHaveBeenCalledTimes(1);
  });

  it("peekSong is empty until the song arrives", async () => {
    const p = loadSong("s1");
    expect(peekSong("s1")).toBeUndefined();
    await p;
    expect(peekSong("s1")).toEqual(song("s1"));
  });

  it("retries after a failed load", async () => {
    mocked.getSong.mockRejectedValueOnce(new ApiError(0, "offline"));
    await expect(loadSong("s1")).rejects.toThrow("offline");
    expect(peekSong("s1")).toBeUndefined();
    await expect(loadSong("s1")).resolves.toEqual(song("s1"));
    expect(mocked.getSong).toHaveBeenCalledTimes(2);
  });

  it("prefetchSong swallows errors", async () => {
    mocked.getSong.mockRejectedValueOnce(new ApiError(0, "offline"));
    prefetchSong("s1");
    await Promise.resolve();
    await Promise.resolve();
    expect(peekSong("s1")).toBeUndefined();
  });

  it("refetches after 60 seconds", async () => {
    vi.useFakeTimers();
    await loadSong("s1");
    vi.advanceTimersByTime(60_001);
    await loadSong("s1");
    expect(mocked.getSong).toHaveBeenCalledTimes(2);
  });

  it("peekSong still shows a copy older than 60 seconds, so the page needn't show Loading", async () => {
    vi.useFakeTimers();
    await loadSong("s1");
    vi.advanceTimersByTime(60_001);
    expect(peekSong("s1")).toEqual(song("s1"));
  });

  it("peekSong keeps the old copy while it is refetched, and after a failed refetch", async () => {
    vi.useFakeTimers();
    await loadSong("s1");
    vi.advanceTimersByTime(60_001);
    let fail!: (e: Error) => void;
    mocked.getSong.mockImplementationOnce(() => new Promise((_, rej) => (fail = rej)));
    const p = loadSong("s1");
    expect(peekSong("s1")).toEqual(song("s1"));
    fail(new ApiError(0, "offline"));
    await expect(p).rejects.toThrow("offline");
    expect(peekSong("s1")).toEqual(song("s1"));
    // The old copy is still out of date: the next load tries the server again.
    await loadSong("s1");
    expect(mocked.getSong).toHaveBeenCalledTimes(3);
  });

  it("peekSong shows the new copy once the refetch arrives", async () => {
    vi.useFakeTimers();
    await loadSong("s1");
    vi.advanceTimersByTime(60_001);
    mocked.getSong.mockResolvedValueOnce(song("s1", "Bb"));
    await loadSong("s1");
    expect(peekSong("s1")?.bandKey).toBe("Bb");
  });

  it("a change to the song forgets it altogether", async () => {
    await loadSong("s1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(song("s1")), { status: 200 })));
    try {
      await api.updateSong("s1", {});
    } finally {
      vi.unstubAllGlobals();
    }
    expect(peekSong("s1")).toBeUndefined();
  });

  it("rememberSong replaces the cached copy", async () => {
    await loadSong("s1");
    rememberSong(song("s1", "Bb"));
    expect(peekSong("s1")?.bandKey).toBe("Bb");
    expect((await loadSong("s1")).bandKey).toBe("Bb");
    expect(mocked.getSong).toHaveBeenCalledTimes(1);
  });

  it("rememberSong also updates the song's row in the songs list, so the Songs tab shows the new key", async () => {
    mocked.listSongs.mockResolvedValue([toSongSummary(song("s1")), toSongSummary(song("s2"))]);
    await loadList("songs");
    rememberSong(song("s1", "Bb"));
    expect(peekList("songs")?.map((s) => s.bandKey)).toEqual(["Bb", "A"]);
  });

  it("loadSetlist uses the gig and songs list the app already has", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a"] });
    mocked.listSongs.mockResolvedValue([song("a")]);
    await loadGig("g1");
    await loadList("songs");
    expect((await loadSetlist("g1")).ids).toEqual(["a"]);
    expect(mocked.getGig).toHaveBeenCalledTimes(1);
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("loadSetlist drops deleted songs and is fetched once", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a", "gone", "b"] });
    mocked.listSongs.mockResolvedValue([song("a"), song("b")]);
    expect((await loadSetlist("g1")).ids).toEqual(["a", "b"]);
    expect((await loadSetlist("g1")).ids).toEqual(["a", "b"]);
    expect(mocked.getGig).toHaveBeenCalledTimes(1);
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("loadSetlist returns the notes by song id, and the breaks after each song", async () => {
    mocked.getGig.mockResolvedValue({
      id: "g1",
      name: "G",
      date: "2026-12-20",
      songIds: ["s1", "s2"],
      setlist: [
        { type: "song", songId: "s1", note: "Klarence count-in" },
        { type: "break", id: "k", label: "Set 2" },
        { type: "song", songId: "s2" },
        { type: "song", songId: "gone", note: "lost" },
      ],
    });
    mocked.listSongs.mockResolvedValue([song("s1"), song("s2")]);
    expect(await loadSetlist("g1")).toEqual({
      ids: ["s1", "s2"],
      notes: { s1: "Klarence count-in" },
      breaksAfter: { s1: ["Set 2"] },
      titles: { s1: "s1", s2: "s2" },
    });
  });

  it("loadSetlist puts a break after a deleted song with the song before, and drops breaks before the first song", async () => {
    mocked.getGig.mockResolvedValue({
      id: "g1",
      name: "G",
      date: "2026-12-20",
      songIds: ["s1", "gone", "s2"],
      setlist: [
        { type: "break", id: "k0", label: "Doors" },
        { type: "song", songId: "s1" },
        { type: "song", songId: "gone" },
        { type: "break", id: "k1", label: "Set 2" },
        { type: "break", id: "k2", label: "" },
        { type: "song", songId: "s2" },
      ],
    });
    mocked.listSongs.mockResolvedValue([song("s1"), song("s2")]);
    expect((await loadSetlist("g1")).breaksAfter).toEqual({ s1: ["Set 2", ""] });
  });

  it("loadSetlist works with a legacy gig that only has songIds", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a"] });
    mocked.listSongs.mockResolvedValue([song("a")]);
    expect(await loadSetlist("g1")).toEqual({ ids: ["a"], notes: {}, breaksAfter: {}, titles: { a: "a" } });
  });

  it("loadSetlist retries after a failure", async () => {
    mocked.getGig.mockRejectedValueOnce(new ApiError(0, "offline"));
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a"] });
    mocked.listSongs.mockResolvedValue([song("a")]);
    await expect(loadSetlist("g1")).rejects.toThrow("offline");
    expect((await loadSetlist("g1")).ids).toEqual(["a"]);
  });

  describe("peekSetlist", () => {
    beforeEach(() => {
      mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["a", "gone", "b"] });
      mocked.listSongs.mockResolvedValue([song("a"), song("b")]);
    });

    it("is undefined until both the gig and the songs list are on this phone, and never fetches", async () => {
      expect(peekSetlist("g1")).toBeUndefined();
      await loadGig("g1");
      expect(peekSetlist("g1")).toBeUndefined();
      await loadList("songs");
      expect(peekSetlist("g1")?.ids).toEqual(["a", "b"]);
      expect(mocked.getGig).toHaveBeenCalledTimes(1);
      expect(mocked.listSongs).toHaveBeenCalledTimes(1);
    });

    it("gives the same answer as loadSetlist", async () => {
      const loaded = await loadSetlist("g1");
      expect(peekSetlist("g1")).toEqual(loaded);
    });

    it("still answers once the copies on this phone are old", async () => {
      await loadSetlist("g1");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
      expect(peekSetlist("g1")?.ids).toEqual(["a", "b"]);
    });

    it("uses the gig from the Gigs list when the gig itself wasn't opened", async () => {
      mocked.listGigs.mockResolvedValue([{ id: "g1", name: "G", date: "2026-12-20", songIds: ["b", "a"] }]);
      await loadList("gigs");
      await loadList("songs");
      expect(peekSetlist("g1")?.ids).toEqual(["b", "a"]);
      expect(mocked.getGig).not.toHaveBeenCalled();
    });
  });

  describe("gigs", () => {
    const gig = (id: string, name = "G") => ({ id, name, date: "2026-12-20", setlist: [], songIds: [], updatedAt: "v1" });
    beforeEach(() => mocked.getGig.mockImplementation(async (id: string) => gig(id)));

    it("loadGig fetches a gig once within 60 seconds", async () => {
      await loadGig("g1");
      expect(await loadGig("g1")).toEqual(gig("g1"));
      expect(mocked.getGig).toHaveBeenCalledTimes(1);
    });

    it("peekGig is empty until the gig arrives, then keeps it even when old", async () => {
      vi.useFakeTimers();
      const p = loadGig("g1");
      expect(peekGig("g1")).toBeUndefined();
      await p;
      vi.advanceTimersByTime(60_001);
      expect(peekGig("g1")).toEqual(gig("g1"));
      await loadGig("g1");
      expect(mocked.getGig).toHaveBeenCalledTimes(2);
    });

    it("rememberGig replaces the cached copy", async () => {
      await loadGig("g1");
      rememberGig(gig("g1", "Renamed"));
      expect((await loadGig("g1")).name).toBe("Renamed");
      expect(mocked.getGig).toHaveBeenCalledTimes(1);
    });

    it("rememberGig also updates the gig's row in the Gigs list", async () => {
      mocked.listGigs.mockResolvedValue([gig("g1"), gig("g2")]);
      await loadList("gigs");
      rememberGig(gig("g1", "Renamed"));
      expect(peekList("gigs")?.map((g) => g.name)).toEqual(["Renamed", "G"]);
    });

    it("a change to the gig's setlist forgets it", async () => {
      await loadGig("g1");
      await loadGig("g2");
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(gig("g1")), { status: 200 })));
      try {
        await api.updateGig("g1", {});
      } finally {
        vi.unstubAllGlobals();
      }
      expect(peekGig("g1")).toBeUndefined();
      expect(peekGig("g2")).toEqual(gig("g2"));
    });
  });

  it("clearSongCache forgets everything", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: [] });
    mocked.listSongs.mockResolvedValue([]);
    await loadSong("s1");
    await loadSetlist("g1");
    await loadGig("g1");
    clearSongCache();
    expect(peekSong("s1")).toBeUndefined();
    expect(peekGig("g1")).toBeUndefined();
    await loadSong("s1");
    await loadSetlist("g1");
    expect(mocked.getSong).toHaveBeenCalledTimes(2);
    // loadSetlist reads the gig through loadGig, so the first two loads asked once.
    expect(mocked.getGig).toHaveBeenCalledTimes(2);
  });
});

describe("a gig with a song the saved Songs list doesn't know", () => {
  const row = (id: string) => toSongSummary(song(id));
  const gigWith = (...ids: string[]) => ({ id: "g1", name: "G", date: "2026-12-20", setlist: ids.map((songId) => ({ type: "song", songId })), songIds: ids });

  it("asks for the list again, so stage and Next don't skip the song", async () => {
    mocked.listSongs.mockResolvedValueOnce([row("s1")]).mockResolvedValue([row("s1"), row("s2")]);
    mocked.getGig.mockResolvedValue(gigWith("s1", "s2"));
    await loadList("songs");
    expect((await loadSetlist("g1")).ids).toEqual(["s1", "s2"]);
    expect(mocked.listSongs).toHaveBeenCalledTimes(2);
  });

  it("uses the list it has when asking again fails", async () => {
    mocked.listSongs.mockResolvedValueOnce([row("s1")]).mockRejectedValue(new ApiError(0, "offline"));
    mocked.getGig.mockResolvedValue(gigWith("s1", "s2"));
    await loadList("songs");
    expect((await loadSetlist("g1")).ids).toEqual(["s1"]);
  });

  it("brings the newest list, when a newer one arrived while the gig was still loading", async () => {
    let answer!: (gig: object) => void;
    mocked.getGig.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    mocked.listSongs.mockResolvedValueOnce([row("s1")]).mockResolvedValue([row("s1"), row("s2")]);
    const loading = loadGigAndSongs("g1");
    await loadList("songs");
    await refreshList("songs");
    answer(gigWith("s1"));
    expect((await loading)[1].map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("doesn't ask again when every song is known", async () => {
    mocked.listSongs.mockResolvedValue([row("s1")]);
    mocked.getGig.mockResolvedValue(gigWith("s1"));
    await loadSetlist("g1");
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });
});

describe("prefetchSong for a song already on this phone", () => {
  it("asks nothing, even when the copy is old: opening the song refreshes it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await loadSong("s1");
    vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
    await prefetchSong("s1");
    expect(mocked.getSong).toHaveBeenCalledTimes(1);
    await loadSong("s1");
    expect(mocked.getSong).toHaveBeenCalledTimes(2);
  });

  it("says when the song is here, and never fails", async () => {
    expect(await prefetchSong("s1")).toBe(true);
    mocked.getSong.mockRejectedValue(new ApiError(0, "offline"));
    expect(await prefetchSong("s2")).toBe(false);
  });
});
