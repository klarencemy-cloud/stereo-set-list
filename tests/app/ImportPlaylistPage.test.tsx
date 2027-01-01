import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Link, Outlet, RouterProvider, createMemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: { getGig: vi.fn(), updateGig: vi.fn(), listSongs: vi.fn(), importSongs: vi.fn(), readPlaylist: vi.fn() },
  };
});

import { UUID } from "../../netlify/functions/lib/checks";
import { api, ApiError } from "../../src/app/api";
import { FROM_CALENDAR } from "../../src/app/calendarPlace";
import GigPage from "../../src/app/pages/GigPage";
import ImportPlaylistPage from "../../src/app/pages/ImportPlaylistPage";
import { clearLists } from "../../src/app/listCache";
import { clearSongCache, loadGigAndSongs, rememberGig } from "../../src/app/songCache";
import type { Gig } from "../../src/shared/types";
import { later } from "./later";
import { fakeMedia } from "./media";
import { answer, asked } from "./question";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const mk = (id: string, title: string, artist = "A") => ({
  id, title, artist, sourceUrl: null, originalKey: "C", bandKey: "C", capo: 0, content: "", updatedAt: "x",
});
const sl = (...ids: string[]) => ids.map((songId) => ({ type: "song" as const, songId }));
const songs = [mk("s1", "Alpha"), mk("s2", "Beta"), mk("s3", "Gamma")];
const yellow = mk("s9", "Yellow", "Coldplay");
const gig = { id: "g1", name: "Winter Show", date: "2026-12-20", setlist: sl("s1", "s2"), songIds: ["s1", "s2"], updatedAt: "v1" };
/** The gig as a bandmate saved it: other songs, one of them (s8) not on this phone yet. */
const theirGig = { ...gig, setlist: sl("s3", "s8"), songIds: ["s3", "s8"], updatedAt: "v2" };
const conflict = () => new ApiError(409, "Someone else changed this gig. Reload to see their changes.", theirGig);
const NO_SIGNAL = "Can't reach the server. Check your connection.";
const FRIDAY = [{ title: "Alpha", artist: "A" }, { title: "Gamma", artist: "A" }, { title: "Yellow", artist: "Coldplay" }];

/** The page under a link of the menu, opened from its gig. */
function open({ from = ["/gigs/g1"], state, gigPage = <p>the gig</p> }: { from?: string[]; state?: unknown; gigPage?: JSX.Element } = {}) {
  const menu = <><Link to="/songs">Songs</Link><Outlet /></>;
  const children = [
    { path: "/gigs/:id/import", element: <ImportPlaylistPage /> },
    { path: "/gigs/:id", element: gigPage },
    { path: "/songs", element: <p>every song</p> },
  ];
  const entries = [...from, { pathname: "/gigs/g1/import", state }];
  const router = createMemoryRouter([{ element: menu, children }], { initialEntries: entries });
  render(<RouterProvider router={router} />);
  return router;
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const follow = (name: string) => act(async () => void fireEvent.click(screen.getByRole("link", { name })));
const row = (title: string) => within(screen.getByText(title).closest("label")!);
const box = (title: string) => row(title).getByRole("checkbox");

async function load(tracks = FRIDAY, over: object = {}) {
  mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks, truncated: false, ...over });
  fireEvent.change(await screen.findByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
  await press("Load");
}

async function paste(text: string) {
  await screen.findByLabelText("Spotify playlist");
  if (!screen.queryByLabelText("Paste track list")) await press("Paste track list");
  fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: text } });
}

beforeEach(() => {
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.getGig.mockResolvedValue({ ...gig });
  mocked.listSongs.mockResolvedValue(songs.map((s) => ({ ...s })));
  mocked.importSongs.mockResolvedValue([songs[2], yellow]);
  mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch, updatedAt: "v2" }));
});

afterEach(() => vi.useRealTimers());

describe("Import Playlist, left with something to lose", () => {
  const LOSES = [
    { what: "a list was pasted", lose: () => paste("Yellow - Coldplay") },
    { what: "a tick was changed", lose: async () => { await load(); fireEvent.click(box("Gamma")); } },
  ];
  const WAYS = [
    { way: "Cancel", go: () => follow("Cancel"), to: "/gigs/g1" },
    { way: "Back to gig", go: () => follow("Back to gig"), to: "/gigs/g1" },
    { way: "a link of the menu", go: () => follow("Songs"), to: "/songs" },
    { way: "the browser's Back", go: (router: ReturnType<typeof open>) => act(async () => void router.navigate(-1)), to: "/gigs/g1" },
  ];
  const cases = LOSES.flatMap((l) => WAYS.map((w) => ({ ...l, ...w })));

  it.each(cases)("asks on $way after $what", async ({ lose, go, to }) => {
    const router = open();
    await lose();
    await go(router);
    expect(router.state.location.pathname).toBe("/gigs/g1/import");
    expect(asked()).toContain("Leave without saving?");
    expect(asked()).toContain("The songs you chose aren't in the setlist yet.");
    await answer("Keep editing");
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/gigs/g1/import");
    expect(screen.getByText("Yellow")).toBeInTheDocument();

    await go(router);
    await answer("Leave without saving");
    expect(router.state.location.pathname).toBe(to);
  });

  it.each(WAYS)("doesn't ask on $way when a playlist was only loaded", async ({ go, to }) => {
    const router = open();
    await load();
    await go(router);
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe(to);
  });

  it("doesn't ask once the tick is back, nor once the pasted list is empty again", async () => {
    const router = open();
    await load();
    fireEvent.click(box("Gamma"));
    fireEvent.click(box("Gamma"));
    await paste("Yellow - Coldplay");
    await paste(" ");
    await follow("Cancel");
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/gigs/g1");
  });

  it("asks about a pasted list that a playlist loaded since took the place of", async () => {
    open();
    await paste("Delta - Nobody");
    await load();
    expect(screen.queryByLabelText("Paste track list")).toBeNull();
    await follow("Cancel");
    expect(asked()).toContain("Leave without saving?");
  });

  it("doesn't ask once the list whose songs couldn't be added is empty again", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(0, NO_SIGNAL));
    const router = open();
    await paste("Yellow - Coldplay");
    await press("Add 1 song");
    await paste("");
    await follow("Cancel");
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/gigs/g1");
  });

  it("doesn't ask after a save that worked", async () => {
    const router = open();
    await load();
    fireEvent.click(box("Yellow"));
    await press("Add 1 song");
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/gigs/g1");
  });

  it("asks again after a save that didn't", async () => {
    const router = open();
    mocked.importSongs.mockRejectedValue(new Error("down"));
    await paste("Yellow - Coldplay");
    await press("Add 1 song");
    await follow("Cancel");
    expect(asked()).toContain("Leave without saving?");
    expect(router.state.location.pathname).toBe("/gigs/g1/import");
  });
});

describe("Import Playlist, adding the songs", () => {
  it("marks tracks already in the setlist and adds the rest to the end, in order, then shows the gig", async () => {
    const router = open();
    await load();
    expect(row("Alpha").getByText("in setlist")).toBeInTheDocument();
    expect(box("Alpha")).toBeDisabled();
    await press("Add 2 songs");
    expect(mocked.importSongs).toHaveBeenCalledWith(FRIDAY.slice(1), expect.stringMatching(UUID));
    expect(mocked.updateGig.mock.calls).toEqual([["g1", { setlist: sl("s1", "s2", "s3", "s9") }, "v1"]]);
    expect(router.state.location.pathname).toBe("/gigs/g1");
  });

  it("can't add when nothing is ticked", async () => {
    open();
    await load([{ title: "Alpha", artist: "A" }]);
    expect(button("Add songs")).toHaveAttribute("aria-disabled", "true");
    await press("Add songs");
    expect(mocked.importSongs).not.toHaveBeenCalled();
  });

  it("adds nothing while the ticked songs don't fit in the setlist, and says how many do", async () => {
    // Alpha and Beta are in the setlist, with 96 other songs: room for two more.
    const others = Array.from({ length: 96 }, (_, i) => mk(`o${i}`, `Other ${i}`));
    mocked.listSongs.mockResolvedValue([...songs, ...others]);
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s1", "s2", ...others.map((s) => s.id)) });
    open();
    await load([...FRIDAY, { title: "Clocks", artist: "Coldplay" }]);
    expect(screen.getByText("Only 2 more songs fit in this setlist. Untick 1 to go on.")).toBeInTheDocument();
    expect(button("Add 3 songs")).toHaveAttribute("aria-disabled", "true");
    await press("Add 3 songs");
    expect(mocked.importSongs).not.toHaveBeenCalled();
    for (const title of ["Gamma", "Yellow", "Clocks"]) expect(box(title)).toBeChecked();

    fireEvent.click(box("Clocks"));
    expect(screen.queryByText(/to go on/)).toBeNull();
    await press("Add 2 songs");
    expect(mocked.importSongs.mock.calls[0][0]).toEqual(FRIDAY.slice(1));
    expect(mocked.updateGig).toHaveBeenCalledTimes(1);
  });

  it("keeps a song of the setlist that this phone doesn't know", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s1", "s8", "s2"), songIds: ["s1", "s8", "s2"] });
    open();
    await load();
    await press("Add 2 songs");
    expect(mocked.updateGig.mock.calls[0][1]).toEqual({ setlist: sl("s1", "s8", "s2", "s3", "s9") });
  });

  it("shows the playlist as it was ticked while its songs are being added, with Add, Load and the ticks off", async () => {
    const imported = later();
    const saved = later();
    mocked.importSongs.mockReturnValue(imported.promise);
    mocked.updateGig.mockReturnValue(saved.promise);
    open();
    await load();
    await press("Add 2 songs");
    const same = () => {
      expect(button("Add 2 songs")).toHaveAttribute("aria-disabled", "true");
      expect(button("Load")).toHaveAttribute("aria-disabled", "true");
      for (const title of ["Gamma", "Yellow"]) {
        expect(box(title)).toBeChecked();
        expect(box(title)).toBeDisabled();
        expect(row(title).queryByText("in setlist")).toBeNull();
      }
    };
    same();
    await imported.answer([songs[2], yellow]);
    same();
    await press("Add 2 songs");
    expect(mocked.importSongs).toHaveBeenCalledTimes(1);
    await saved.answer({ ...gig, updatedAt: "v2" });
    expect(screen.getByText("the gig")).toBeInTheDocument();
  });

  it("leaves the setlist alone when the page was left while the songs were being made", async () => {
    const imported = later();
    mocked.importSongs.mockReturnValue(imported.promise);
    open();
    await load();
    await press("Add 2 songs");
    await follow("Songs");
    await answer("Leave without saving");
    await imported.answer([songs[2], yellow]);
    expect(mocked.updateGig).not.toHaveBeenCalled();
    expect(screen.getByText("every song")).toBeInTheDocument();
  });

  it("says the playlist's picture becomes the photo of a gig without one, and sends it with the setlist", async () => {
    const cover = "https://i.scdn.co/image/playlist-cover";
    open();
    await load(FRIDAY, { cover });
    expect(screen.getByText("This playlist's picture becomes the gig's photo.")).toBeInTheDocument();
    await press("Add 2 songs");
    expect(mocked.updateGig.mock.calls[0][1]).toHaveProperty("spotifyCover", cover);
  });

  it("leaves the playlist's picture out for a gig with a photo of its own", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: "11111111-1111-4111-8111-111111111111" });
    open();
    await load(FRIDAY, { cover: "https://i.scdn.co/image/playlist-cover" });
    expect(screen.queryByText("This playlist's picture becomes the gig's photo.")).toBeNull();
    await press("Add 2 songs");
    expect(mocked.updateGig.mock.calls[0][1]).not.toHaveProperty("spotifyCover");
  });

  it("gives the keyboard its place on the gig's page once the songs are added", async () => {
    open({ gigPage: <GigPage /> });
    await load();
    button("Add 2 songs").focus();
    await press("Add 2 songs");
    expect(screen.getByRole("heading", { level: 1, name: "Winter Show" })).toHaveFocus();
  });
});

describe("Import Playlist, when adding didn't work", () => {
  const YELLOW = [{ title: "Yellow", artist: "Coldplay" }];
  const alerts = () => screen.queryAllByRole("alert").map((a) => a.textContent);

  it("keeps the ticks when the songs can't be made", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(0, NO_SIGNAL));
    open();
    await load(YELLOW);
    await press("Add 1 song");
    expect(alerts()).toEqual([expect.stringContaining(NO_SIGNAL)]);
    expect(mocked.updateGig).not.toHaveBeenCalled();
    expect(box("Yellow")).toBeChecked();
    expect(button("Add 1 song")).not.toHaveAttribute("aria-disabled");
  });

  it("keeps the ticks when the setlist can't be saved", async () => {
    mocked.importSongs.mockResolvedValue([yellow]);
    mocked.updateGig.mockRejectedValue(new ApiError(400, "a setlist can hold at most 100 songs"));
    open();
    await load(YELLOW);
    await press("Add 1 song");
    expect(alerts()).toEqual([expect.stringContaining("a setlist can hold at most 100 songs")]);
    expect(box("Yellow")).toBeChecked();
    expect(button("Add 1 song")).not.toHaveAttribute("aria-disabled");
  });

  it("says only why the last try failed", async () => {
    mocked.importSongs.mockResolvedValueOnce([yellow]).mockRejectedValueOnce(new ApiError(500, "Import is down"));
    mocked.updateGig.mockRejectedValueOnce(new ApiError(500, "The server is down."));
    open();
    await load(YELLOW);
    await press("Add 1 song");
    expect(alerts()).toEqual([expect.stringContaining("The server is down.")]);
    await press("Add 1 song");
    expect(alerts()).toEqual([expect.stringContaining("Import is down")]);
  });

  it("tells the server which tries are of the same import, and starts anew once the page is opened again", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(500, "Import is down"));
    const router = open();
    const send = async () => {
      await press("Add 1 song");
      return mocked.importSongs.mock.lastCall![1];
    };
    await load(YELLOW);
    const first = await send();
    expect(await send()).toBe(first);
    await follow("Cancel");
    await answer("Leave without saving");
    await act(async () => void router.navigate("/gigs/g1/import"));
    await load(YELLOW);
    expect(await send()).not.toBe(first);
  });

  it("notices a bandmate's change, and adds to their setlist after Reload, with the ticks kept", async () => {
    mocked.importSongs.mockResolvedValue([yellow]);
    mocked.updateGig.mockRejectedValueOnce(conflict());
    open();
    await load(FRIDAY);
    fireEvent.click(box("Gamma"));
    await press("Add 1 song");
    expect(alerts()).toEqual([expect.stringContaining("Someone else changed this gig.")]);
    expect(row("Alpha").getByText("in setlist")).toBeInTheDocument();

    mocked.getGig.mockResolvedValue(theirGig);
    button("Reload").focus();
    await press("Reload");
    expect(alerts()).toEqual([]);
    expect(row("Gamma").getByText("in setlist")).toBeInTheDocument();
    expect(row("Alpha").queryByText("in setlist")).toBeNull();
    expect(box("Yellow")).toBeChecked();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(asked()).toBeNull();

    mocked.updateGig.mockClear();
    // Theirs no longer has Alpha, so the playlist offers it.
    fireEvent.click(box("Alpha"));
    await press("Add 1 song");
    expect(mocked.updateGig.mock.calls).toEqual([["g1", { setlist: sl("s3", "s8", "s9") }, "v2"]]);
  });

  it("says nothing of an older failure once their version is taken", async () => {
    mocked.importSongs.mockResolvedValueOnce([yellow]).mockRejectedValueOnce(new ApiError(0, NO_SIGNAL));
    mocked.updateGig.mockRejectedValueOnce(conflict());
    open();
    await load(YELLOW);
    await press("Add 1 song");
    await press("Add 1 song");
    expect(alerts()).toContainEqual(expect.stringContaining(NO_SIGNAL));
    await press("Reload");
    expect(alerts()).toEqual([]);
  });

  it("holds back a newer copy of the gig while songs are added, and shows it once that failed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await loadGigAndSongs("g1");
    vi.setSystemTime(Date.now() + 60_001);
    const newer = later();
    mocked.getGig.mockReturnValue(newer.promise);
    const imported = later();
    mocked.importSongs.mockReturnValue(imported.promise);
    open();
    await load(FRIDAY);
    await press("Add 2 songs");
    await newer.answer({ ...gig, name: "Spring Show", updatedAt: "v2" });
    expect(screen.getByText("Winter Show")).toBeInTheDocument();
    await imported.fail(new ApiError(500, "Import is down"));
    expect(screen.getByText("Spring Show")).toBeInTheDocument();
    expect(alerts()).toEqual([expect.stringContaining("Import is down")]);
  });

  it("offers Reload only once the songs being added have been answered for, so they can't be saved over the bandmate's setlist", async () => {
    mocked.importSongs.mockResolvedValueOnce([yellow]);
    mocked.updateGig.mockRejectedValue(conflict());
    open();
    await load(YELLOW);
    await press("Add 1 song");
    const again = later();
    mocked.importSongs.mockReturnValue(again.promise);
    await press("Add 1 song");
    expect(button("Reload")).toHaveAttribute("aria-disabled", "true");
    await press("Reload");
    await again.answer([yellow]);
    // Saved from the version on show, so the server reports the conflict again.
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { setlist: sl("s1", "s2", "s9") }, "v1");
    expect(button("Reload")).not.toHaveAttribute("aria-disabled");
  });
});

describe("Import Playlist, opened", () => {
  it("opens from its address alone", async () => {
    const arrives = later();
    mocked.getGig.mockReturnValue(arrives.promise);
    open({ from: [] });
    expect(screen.getByRole("heading", { level: 1, name: "Import Playlist" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to gig" })).toHaveAttribute("href", "/gigs/g1");
    expect(screen.queryByLabelText("Spotify playlist")).toBeNull();
    expect(await screen.findByText("Loading...")).toHaveAttribute("role", "status");
    await arrives.answer({ ...gig });
    expect(screen.getByText("Winter Show")).toBeInTheDocument();
    expect(screen.getByLabelText("Spotify playlist")).toHaveFocus();
    expect(screen.queryByText("Loading...")).toBeNull();
  });

  it("says so when the gig can't be loaded, with the way back", async () => {
    mocked.getGig.mockRejectedValue("?");
    open({ from: [] });
    expect(await screen.findByText("Could not load this gig.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Import Playlist" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to gig" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Spotify playlist")).toBeNull();
  });

  it("starts in the link's box", async () => {
    rememberGig({ ...gig } as Gig);
    open();
    await act(async () => {});
    expect(screen.getByLabelText("Spotify playlist")).toHaveFocus();
  });

  it("starts at the heading on a touch screen, where the keyboard would open over the page", async () => {
    fakeMedia((query) => ({ matches: query === "(pointer: coarse)" }));
    open();
    await screen.findByLabelText("Spotify playlist");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it.each(["Cancel", "Back to gig", "Add 2 songs"])("gives the gig back where its own way back leads: %s", async (name) => {
    const router = open({ state: FROM_CALENDAR });
    await load();
    await (name.startsWith("Add") ? press(name) : follow(name));
    expect(router.state.location).toMatchObject({ pathname: "/gigs/g1", state: FROM_CALENDAR });
  });
});
