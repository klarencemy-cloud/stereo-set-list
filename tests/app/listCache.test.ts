import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { ...actual.api, listSongs: vi.fn(), listGigs: vi.fn(), listTracks: vi.fn(), listEvents: vi.fn(), listCategories: vi.fn() } };
});

import { api, ApiError } from "../../src/app/api";
import { changeList, clearLists, loadFresh, loadList, peekList, useList, withRow, withRowIfThere } from "../../src/app/listCache";
import { CACHE_TTL_MS } from "../../src/app/cache";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const summary = (id: string) => ({
  id, title: id, artist: "", sourceUrl: null, originalKey: "", bandKey: "", capo: 0, bpm: null, beatsPerBar: null, updatedAt: "x",
});

beforeEach(() => {
  clearLists();
  for (const name of ["listSongs", "listGigs", "listTracks", "listEvents", "listCategories"]) mocked[name].mockReset();
  mocked.listSongs.mockResolvedValue([summary("s1")]);
  mocked.listGigs.mockResolvedValue([]);
  mocked.listTracks.mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

describe("useList", () => {
  it("loads the list the first time", async () => {
    const { result } = renderHook(() => useList("songs"));
    expect(result.current.list).toBeNull();
    await waitFor(() => expect(result.current.list).toEqual([summary("s1")]));
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("shows the last list at once when the page is opened again, without asking the server", async () => {
    const first = renderHook(() => useList("songs"));
    await waitFor(() => expect(first.result.current.list).not.toBeNull());
    first.unmount();

    const again = renderHook(() => useList("songs"));
    expect(again.result.current.list).toEqual([summary("s1")]);
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("after the cache time, shows the old list and refreshes it in the background", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = renderHook(() => useList("songs"));
    await waitFor(() => expect(first.result.current.list).not.toBeNull());
    first.unmount();

    vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
    mocked.listSongs.mockResolvedValue([summary("s1"), summary("s2")]);
    const again = renderHook(() => useList("songs"));
    expect(again.result.current.list).toEqual([summary("s1")]);
    await waitFor(() => expect(again.result.current.list).toHaveLength(2));
    expect(mocked.listSongs).toHaveBeenCalledTimes(2);
  });

  it("keeps showing the old list, without an error, when the background refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = renderHook(() => useList("songs"));
    await waitFor(() => expect(first.result.current.list).not.toBeNull());
    first.unmount();

    vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
    mocked.listSongs.mockRejectedValue(new ApiError(0, "offline"));
    const again = renderHook(() => useList("songs"));
    await waitFor(() => expect(mocked.listSongs).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(again.result.current.list).toEqual([summary("s1")]);
    expect(again.result.current.error).toBe("");
  });

  it("shows the error when there is no list to show", async () => {
    mocked.listSongs.mockRejectedValue(new ApiError(0, "offline"));
    const { result } = renderHook(() => useList("songs"));
    await waitFor(() => expect(result.current.error).toBe("You need a connection to see the songs."));
    expect(result.current.list).toBeNull();
  });

  it.each([
    ["songs", "listSongs", "You need a connection to see the songs."],
    ["gigs", "listGigs", "You need a connection to see the gigs."],
    ["tracks", "listTracks", "You need a connection to see the original songs."],
    ["events", "listEvents", "You need a connection to see the events."],
    ["categories", "listCategories", "You need a connection to see the categories."],
  ] as const)("says in plain words why there is no list of %s", async (name, call, noSignal) => {
    mocked[call].mockRejectedValueOnce(new ApiError(0, "offline")).mockRejectedValueOnce(new TypeError("network error"));
    const { result } = renderHook(() => useList(name));
    await waitFor(() => expect(result.current.error).toBe(noSignal));
    await act(() => result.current.reload());
    expect(result.current.error).toBe("Something went wrong. Try again.");
  });

  it("a failed load is not remembered: the next visit tries again", async () => {
    mocked.listSongs.mockRejectedValueOnce(new ApiError(0, "offline"));
    const first = renderHook(() => useList("songs"));
    await waitFor(() => expect(first.result.current.error).toBe("You need a connection to see the songs."));
    first.unmount();

    const again = renderHook(() => useList("songs"));
    await waitFor(() => expect(again.result.current.list).toEqual([summary("s1")]));
  });

  it("two pages opening the same list ask the server once", async () => {
    renderHook(() => useList("songs"));
    renderHook(() => useList("songs"));
    await waitFor(() => expect(peekList("songs")).toBeDefined());
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("reload always asks the server", async () => {
    const { result } = renderHook(() => useList("songs"));
    await waitFor(() => expect(result.current.list).not.toBeNull());
    mocked.listSongs.mockResolvedValue([]);
    await act(() => result.current.reload());
    expect(result.current.list).toEqual([]);
    expect(mocked.listSongs).toHaveBeenCalledTimes(2);
  });

  it("loadList answers from the saved list while it is fresh, and asks the server when it is not", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    expect(await loadList("songs")).toEqual([summary("s1")]);
    expect(await loadList("songs")).toEqual([summary("s1")]);
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
    await loadList("songs");
    expect(mocked.listSongs).toHaveBeenCalledTimes(2);
  });

  it("keeps each list apart", async () => {
    mocked.listGigs.mockResolvedValue([{ id: "g1" }]);
    const songs = renderHook(() => useList("songs"));
    const gigs = renderHook(() => useList("gigs"));
    await waitFor(() => expect(gigs.result.current.list).toEqual([{ id: "g1" }]));
    await waitFor(() => expect(songs.result.current.list).toEqual([summary("s1")]));
  });
});

/** An answer that comes when the test says so. */
function later() {
  let answer!: (rows: unknown) => void;
  const promise = new Promise((resolve) => (answer = resolve));
  return { promise, answer: (rows: unknown) => act(async () => answer(rows)) };
}

describe("changeList", () => {
  const renamed = { ...summary("s1"), title: "New" };
  const rename = () => act(() => changeList("songs", (rows) => withRowIfThere(rows, renamed)));

  it("changes the open page and the saved list together", async () => {
    const h = renderHook(() => useList("songs"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    rename();
    expect(h.result.current.list).toEqual([renamed]);
    expect(peekList("songs")).toEqual([renamed]);
    h.unmount();
    expect(renderHook(() => useList("songs")).result.current.list).toEqual([renamed]);
  });

  it("leaves the other lists alone", async () => {
    const h = renderHook(() => useList("gigs"));
    await waitFor(() => expect(h.result.current.list).toEqual([]));
    rename();
    expect(h.result.current.list).toEqual([]);
  });

  it("makes no list where there is none", () => {
    changeList("songs", (rows) => withRow(rows, renamed));
    expect(peekList("songs")).toBeUndefined();
  });

  it("an answer asked for before the change is ignored, on the page and in the saved list", async () => {
    const h = renderHook(() => useList("songs"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    const old = later();
    mocked.listSongs.mockReturnValueOnce(old.promise);
    let reloading!: Promise<void>;
    act(() => void (reloading = h.result.current.reload()));
    rename();
    await old.answer([summary("s1")]);
    await reloading;
    expect(h.result.current.list).toEqual([renamed]);
    expect(peekList("songs")).toEqual([renamed]);
  });

  it("a change made before the first answer is not missing: the server is asked again", async () => {
    const old = later();
    mocked.listSongs.mockReturnValueOnce(old.promise).mockResolvedValue([renamed]);
    const h = renderHook(() => useList("songs"));
    rename();
    await old.answer([summary("s1")]);
    await waitFor(() => expect(h.result.current.list).toEqual([renamed]));
    expect(peekList("songs")).toEqual([renamed]);
    expect(mocked.listSongs).toHaveBeenCalledTimes(2);
  });

  it("says why when asking again after such a change fails, and never shows the list without it", async () => {
    const old = later();
    mocked.listSongs.mockReturnValueOnce(old.promise).mockRejectedValue(new ApiError(0, "offline"));
    const h = renderHook(() => useList("songs"));
    rename();
    await old.answer([summary("s1")]);
    await waitFor(() => expect(h.result.current.error).toBe("You need a connection to see the songs."));
    expect(h.result.current.list).toBeNull();
  });

  it("an answer asked for after the change shows", async () => {
    const h = renderHook(() => useList("songs"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    rename();
    mocked.listSongs.mockResolvedValue([summary("s2")]);
    await act(() => h.result.current.reload());
    expect(h.result.current.list).toEqual([summary("s2")]);
  });
});

describe("a reload that fails", () => {
  it("says nothing while a list is showing", async () => {
    const h = renderHook(() => useList("songs"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    mocked.listSongs.mockRejectedValue(new ApiError(0, "offline"));
    await act(() => h.result.current.reload());
    expect(h.result.current.error).toBe("");
    expect(h.result.current.list).toEqual([summary("s1")]);
  });

  it("gives the reason when there is no list to show, until one arrives", async () => {
    mocked.listSongs.mockRejectedValue(new ApiError(0, "offline"));
    const h = renderHook(() => useList("songs"));
    await waitFor(() => expect(h.result.current.error).toBe("You need a connection to see the songs."));
    mocked.listSongs.mockRejectedValue(new ApiError(500, "Server is down"));
    await act(() => h.result.current.reload());
    expect(h.result.current.error).toBe("Server is down");
    mocked.listSongs.mockResolvedValue([summary("s1")]);
    await act(() => h.result.current.reload());
    expect(h.result.current.error).toBe("");
  });
});

describe("loadFresh", () => {
  const event = (id: string) => ({ id });

  it("shows the server's answer on the open page and saves it, even when an older answer comes later", async () => {
    const old = later();
    mocked.listEvents.mockReturnValueOnce(old.promise).mockResolvedValueOnce([event("e2")]);
    const h = renderHook(() => useList("events"));
    await act(async () => expect(await loadFresh("events")).toEqual([event("e2")]));
    expect(mocked.listEvents).toHaveBeenLastCalledWith({ fresh: true });
    expect(h.result.current.list).toEqual([event("e2")]);
    await old.answer([event("e1")]);
    expect(h.result.current.list).toEqual([event("e2")]);
    expect(peekList("events")).toEqual([event("e2")]);
  });

  it("doesn't undo a change made while it was on its way", async () => {
    mocked.listEvents.mockResolvedValueOnce([event("e1")]);
    const h = renderHook(() => useList("events"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    const old = later();
    mocked.listEvents.mockReturnValueOnce(old.promise);
    const loading = loadFresh("events");
    act(() => changeList("events", () => []));
    await old.answer([event("e1")]);
    await loading;
    expect(h.result.current.list).toEqual([]);
    expect(peekList("events")).toEqual([]);
  });
});

describe("a change through api.ts", () => {
  async function cacheAll() {
    for (const name of ["songs", "gigs", "tracks"] as const) {
      const h = renderHook(() => useList(name));
      await waitFor(() => expect(h.result.current.list).not.toBeNull());
      h.unmount();
    }
  }

  function fakeFetch(body: unknown = { id: "x", songId: "s9" }) {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  afterEach(() => vi.unstubAllGlobals());

  // Songs and band recordings are tied together on the server (an original song is its band
  // recording: renaming or deleting one changes the other), so a change to either makes both lists
  // out of date. Gigs hold songs only by id, so they go out of date when a gig changes or a song is
  // taken out of setlists.
  const changes: [string, () => Promise<unknown>, ("songs" | "gigs" | "tracks")[], unknown?][] = [
    ["createSong", () => api.createSong({} as never), ["songs", "tracks"]],
    ["updateSong", () => api.updateSong("s1", {}), ["songs", "tracks"]],
    ["deleteSong", () => api.deleteSong("s1"), ["songs", "gigs", "tracks"]],
    ["importSongs", () => api.importSongs([]), ["songs", "tracks"], [{ id: "s9" }]],
    ["createGig", () => api.createGig({} as never), ["gigs"]],
    ["updateGig", () => api.updateGig("g1", {}), ["gigs"]],
    ["deleteGig", () => api.deleteGig("g1"), ["gigs"]],
    ["createTrack", () => api.createTrack("t", 1), ["songs", "tracks"]],
    ["updateTrack", () => api.updateTrack("t1", "t"), ["songs", "tracks"]],
    ["putTrackPart", () => api.putTrackPart("t1", 0, new ArrayBuffer(1)), ["songs", "tracks"]],
    ["linkTrackSong", () => api.linkTrackSong("t1"), ["songs", "tracks"]],
    ["deleteTrack", () => api.deleteTrack("t1"), ["songs", "gigs", "tracks"]],
  ];
  const fetcherOf = { songs: "listSongs", gigs: "listGigs", tracks: "listTracks" } as const;

  it.each(changes)("%s marks the lists it changes out of date, and only those", async (_name, run, stale, body) => {
    await cacheAll();
    fakeFetch(body);
    await run();
    for (const name of ["songs", "gigs", "tracks"] as const) {
      // Still there to show at once...
      expect(peekList(name), name).toBeDefined();
      // ...but asked for again if it is out of date.
      await loadList(name);
      expect(mocked[fetcherOf[name]], name).toHaveBeenCalledTimes(stale.includes(name) ? 2 : 1);
    }
  });

  it("after a save, a page opening the list shows it at once and refreshes it quietly", async () => {
    await cacheAll();
    fakeFetch();
    await api.updateSong("s1", {});
    mocked.listSongs.mockResolvedValue([summary("s1"), summary("s2")]);
    const h = renderHook(() => useList("songs"));
    expect(h.result.current.list).toEqual([summary("s1")]);
    await waitFor(() => expect(h.result.current.list).toHaveLength(2));
  });

  it("a delete takes its row out of the saved list at once", async () => {
    mocked.listGigs.mockResolvedValue([{ id: "g1" }, { id: "g2" }]);
    mocked.listTracks.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    await cacheAll();
    fakeFetch();
    await api.deleteGig("g1");
    await api.deleteSong("s1");
    await api.deleteTrack("t1");
    expect(peekList("gigs")).toEqual([{ id: "g2" }]);
    expect(peekList("songs")).toEqual([]);
    expect(peekList("tracks")).toEqual([{ id: "t2" }]);
  });

  it("a load that started before the change does not put the old list back", async () => {
    let answer!: (v: unknown) => void;
    mocked.listSongs.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const h = renderHook(() => useList("songs"));
    fakeFetch();
    await api.deleteSong("s1");
    await act(async () => answer([summary("s1")]));
    expect(peekList("songs")).toBeUndefined();
    // The page that asked still shows what it got.
    expect(h.result.current.list).toEqual([summary("s1")]);
  });

  it("a record the server no longer has leaves the saved list at once, and an open page keeps it", async () => {
    mocked.listEvents.mockResolvedValue([{ id: "e1" }, { id: "e2" }]);
    const h = renderHook(() => useList("events"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ message: "event not found" }, { status: 404 })));
    await expect(api.updateEvent("e1", {})).rejects.toMatchObject({ status: 404 });
    expect(peekList("events")).toEqual([{ id: "e2" }]);
    expect(h.result.current.list).toHaveLength(2);
    await loadList("events");
    expect(mocked.listEvents).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["updateTrack", () => api.updateTrack("t1", "New")],
    ["linkTrackSong", () => api.linkTrackSong("t1")],
    ["deleteTrack", () => api.deleteTrack("t1")],
  ])("%s of a recording that is gone takes it out of the saved list", async (_name, run) => {
    mocked.listTracks.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    await cacheAll();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ message: "track not found" }, { status: 404 })));
    await expect(run()).rejects.toMatchObject({ status: 404 });
    expect(peekList("tracks")).toEqual([{ id: "t2" }]);
  });

  it("a page that is open keeps its list after a change", async () => {
    const h = renderHook(() => useList("songs"));
    await waitFor(() => expect(h.result.current.list).not.toBeNull());
    fakeFetch();
    await api.updateSong("s1", {});
    expect(h.result.current.list).toEqual([summary("s1")]);
  });
});
