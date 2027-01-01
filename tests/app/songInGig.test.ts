import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { getSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn() } };
});

import { api, ApiError } from "../../src/app/api";
import { CACHE_TTL_MS } from "../../src/app/cache";
import { editSongPath, gigIdFrom, songPath, stageEntry, useSongPlace } from "../../src/app/components/songInGig";
import { clearLists } from "../../src/app/listCache";
import { clearSongCache } from "../../src/app/songCache";
import type { SetlistItem } from "../../src/shared/types";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const songItem = (songId: string, note?: string): SetlistItem => ({ type: "song", songId, ...(note && { note }) });
const breakItem = (label: string): SetlistItem => ({ type: "break", id: `break ${label}`, label });
const gig = (id: string, ...setlist: SetlistItem[]) => ({ id, name: "Show", date: "2026-12-20", setlist });

const noSignal = () => new ApiError(0, "Can't reach the server.");
const never = () => new Promise<never>(() => {});
const NO_PLACE = { place: null, waiting: false };
const WAITING = { place: null, waiting: true };

/** Opens a song from a gig, and lets whatever the server already answers arrive. */
async function open(songId: string, gigId: string | null = "g1") {
  const draws: ({ songId: string; gigId: string | null } & ReturnType<typeof useSongPlace>)[] = [];
  const hook = renderHook(
    ({ songId, gigId }) => {
      const answer = useSongPlace(songId, gigId);
      draws.push({ songId, gigId, ...answer });
      return answer;
    },
    { initialProps: { songId, gigId } },
  );
  await act(async () => {});
  return {
    now: () => hook.result.current,
    /** What each draw of the page was told, in order. */
    draws,
    /** Draws the page again with nothing changed. */
    redraw: () => hook.rerender({ songId, gigId }),
    moveTo: (songId: string, to = gigId) => act(async () => hook.rerender({ songId, gigId: to })),
  };
}

beforeEach(() => {
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.getSong.mockImplementation(async (id: string) => ({ id, title: `Song ${id}` }));
  mocked.listSongs.mockResolvedValue(["sA", "sB", "sC"].map((id) => ({ id, title: `Song ${id}` })));
  mocked.getGig.mockResolvedValue(gig("g1", songItem("sA"), songItem("sB"), songItem("sC")));
});

describe("a song's place in its gig", () => {
  it("is between the song before and the song after", async () => {
    const { now } = await open("sB");
    expect(now()).toEqual({
      place: {
        at: 2,
        of: 3,
        title: "Song sB",
        note: null,
        breaks: [],
        prev: { id: "sA", title: "Song sA", to: "/songs/sA?gig=g1" },
        next: { id: "sC", title: "Song sC", to: "/songs/sC?gig=g1" },
      },
      waiting: false,
    });
  });

  it("has no song before the first and none after the last", async () => {
    const first = await open("sA");
    expect(first.now().place).toMatchObject({ at: 1, of: 3, prev: null, next: { id: "sB" } });
    const last = await open("sC");
    expect(last.now().place).toMatchObject({ at: 3, of: 3, prev: { id: "sB" }, next: null });
  });

  it("is 1 of 1, with nothing on either side, for a gig's only song", async () => {
    mocked.getGig.mockResolvedValue(gig("g1", songItem("sA")));
    const { now } = await open("sA");
    expect(now().place).toMatchObject({ at: 1, of: 1, prev: null, next: null });
  });

  it("brings the setlist note for that song only, and the breaks before the next song", async () => {
    mocked.getGig.mockResolvedValue(
      gig("g1", songItem("sA", "Slow count-in"), breakItem("Break"), breakItem("Set 2"), songItem("sB"), songItem("sC")),
    );
    const { now, moveTo } = await open("sA");
    expect(now().place).toMatchObject({ note: "Slow count-in", breaks: ["Break", "Set 2"], next: { id: "sB" } });
    await moveTo("sB");
    expect(now().place).toMatchObject({ note: null, breaks: [], at: 2, of: 3 });
  });

  it("skips a song deleted after it was added", async () => {
    mocked.getGig.mockResolvedValue(gig("g1", songItem("sA"), songItem("gone"), songItem("sC")));
    const { now } = await open("sA");
    expect(now().place).toMatchObject({ at: 1, of: 2, next: { id: "sC" } });
  });

  it("is none for a song that isn't in the setlist", async () => {
    const { now } = await open("other");
    expect(now()).toEqual(NO_PLACE);
  });

  it("is none outside a gig, without asking for one", async () => {
    const { now } = await open("sA", null);
    expect(now()).toEqual(NO_PLACE);
    expect(mocked.getGig).not.toHaveBeenCalled();
  });

  it("hands stage the same list of breaks each time the page is drawn", async () => {
    const { now, redraw } = await open("sA");
    const { breaks } = now().place!;
    redraw();
    expect(now().place!.breaks).toBe(breaks);
  });

  it("fetches the songs on either side ahead", async () => {
    await open("sB");
    expect(mocked.getSong.mock.calls.map(([id]) => id).sort()).toEqual(["sA", "sC"]);
  });
});

describe("while the setlist is fetched", () => {
  afterEach(() => vi.useRealTimers());
  /** Lets the setlist on this phone go old, as it does after a song or two at a gig. */
  function letItAge() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
  }

  it("waits when this phone has no setlist yet", async () => {
    mocked.getGig.mockImplementation(never);
    const { now } = await open("sA");
    expect(now()).toEqual(WAITING);
  });

  it("stops waiting, with no place, when there is none here and the fetch fails", async () => {
    mocked.getGig.mockRejectedValue(noSignal());
    const { now } = await open("sA");
    expect(now()).toEqual(NO_PLACE);
  });

  it("asks once while moving through the gig", async () => {
    const { now, moveTo } = await open("sA");
    await moveTo("sB");
    await moveTo("sC");
    expect(now().place?.at).toBe(3);
    expect(mocked.getGig).toHaveBeenCalledTimes(1);
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("answers from an old setlist at once, then from the newer one", async () => {
    const { now, moveTo } = await open("sA");
    letItAge();
    let answer!: (g: unknown) => void;
    mocked.getGig.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await moveTo("sB");
    expect(now()).toMatchObject({ place: { at: 2, of: 3, next: { id: "sC" } }, waiting: false });
    // A bandmate took the last song out.
    await act(async () => answer(gig("g1", songItem("sA"), songItem("sB"))));
    expect(now().place).toMatchObject({ at: 2, of: 2, next: null });
  });

  it("keeps the old answer when the newer setlist can't be fetched", async () => {
    const { now, moveTo } = await open("sA");
    letItAge();
    mocked.getGig.mockRejectedValue(noSignal());
    await moveTo("sB");
    expect(mocked.getGig).toHaveBeenCalledTimes(2);
    expect(now()).toMatchObject({ place: { at: 2, of: 3, next: { id: "sC" } }, waiting: false });
  });

  it("waits again when this phone has forgotten the setlist since", async () => {
    const { now, moveTo } = await open("sA");
    clearSongCache();
    mocked.getGig.mockImplementation(never);
    await moveTo("sB");
    expect(now()).toEqual(WAITING);
  });

  it("never answers for one gig with another's setlist", async () => {
    const { now, moveTo, draws } = await open("sA");
    let answer!: (g: unknown) => void;
    mocked.getGig.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await moveTo("sA", "g2");
    expect(now()).toEqual(WAITING);
    // Not even for one draw.
    expect(draws.filter((d) => d.gigId === "g2" && d.place)).toEqual([]);
    await act(async () => answer(gig("g2", songItem("sC"), songItem("sA"))));
    expect(now().place).toMatchObject({ at: 2, of: 2, prev: { to: "/songs/sC?gig=g2" }, next: null });
    await moveTo("sA", null);
    expect(now()).toEqual(NO_PLACE);
  });
});

describe("a song's address", () => {
  it("carries the gig it was opened from", () => {
    expect(songPath("s1", "g1")).toBe("/songs/s1?gig=g1");
    expect(editSongPath("s1", "g1")).toBe("/songs/s1/edit?gig=g1");
  });

  it("is the plain address outside a gig", () => {
    expect(songPath("s1", null)).toBe("/songs/s1");
    expect(editSongPath("s1", null)).toBe("/songs/s1/edit");
  });

  it("gives the page back the same gig, whatever its id", () => {
    const gigIn = (path: string) => gigIdFrom(new URL(path, "http://band.test").searchParams);
    expect(gigIn(songPath("s1", "g&1 #2"))).toBe("g&1 #2");
    expect(gigIn(editSongPath("s1", "g&1 #2"))).toBe("g&1 #2");
    expect(gigIn(songPath("s1", null))).toBeNull();
  });
});

describe("a gig's Stage mode button", () => {
  it("opens the first song in stage, inside the gig, past a break before it", () => {
    expect(stageEntry(gig("g1", breakItem("Set 1"), songItem("s1"), songItem("s2")))).toEqual({ to: "/songs/s1?gig=g1", state: { openStage: true } });
  });

  it("goes nowhere when the gig has no songs", () => {
    expect(stageEntry(gig("g1"))).toBeNull();
  });
});
