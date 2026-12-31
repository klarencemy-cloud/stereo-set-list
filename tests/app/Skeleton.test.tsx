import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: { listGigs: vi.fn(), listSongs: vi.fn(), listTracks: vi.fn(), getGig: vi.fn(), getSong: vi.fn() },
  };
});

import { api, ApiError } from "../../src/app/api";
import { SKELETON_DELAY_MS, Skeleton } from "../../src/app/components/Skeleton";
import { NowPlayingProvider } from "../../src/app/components/NowPlaying";
import GigPage from "../../src/app/pages/GigPage";
import GigsPage from "../../src/app/pages/GigsPage";
import SongFormPage from "../../src/app/pages/SongFormPage";
import SongPage from "../../src/app/pages/SongPage";
import SongsPage from "../../src/app/pages/SongsPage";
import TracksPage from "../../src/app/pages/TracksPage";
import { clearLists } from "../../src/app/listCache";
import { clearSongCache } from "../../src/app/songCache";
import { LOADING_LINE } from "../shared/loadingLine";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const song = {
  id: "s1", title: "Alpha", artist: "A", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0,
  content: "la la", updatedAt: "x",
};
const gig = { id: "g1", name: "Winter Show", date: "2099-12-20", setlist: [], songIds: [], updatedAt: "v1" };
const track = { id: "t1", title: "Demo Song", size: 3, parts: 1, uploadedParts: 1, createdAt: "x" };

/** Every page that waits for the server: its path, the call it waits for, and something it shows once that answers. */
const PAGES = [
  { name: "Gigs", path: "/", call: "listGigs", answer: [gig], shows: () => screen.getByRole("heading", { name: "Winter Show" }) },
  { name: "Songs", path: "/songs", call: "listSongs", answer: [song], shows: () => screen.getByText("Alpha") },
  { name: "Original Songs", path: "/tracks", call: "listTracks", answer: [track], shows: () => screen.getByText("Demo Song") },
  { name: "gig", path: "/gigs/g1", call: "getGig", answer: gig, shows: () => screen.getByRole("heading", { name: "Winter Show" }) },
  { name: "song", path: "/songs/s1", call: "getSong", answer: song, shows: () => screen.getByRole("heading", { name: "Alpha" }) },
  { name: "Edit song", path: "/songs/s1/edit", call: "getSong", answer: song, shows: () => screen.getByDisplayValue("Alpha") },
];

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/", element: <GigsPage /> },
      { path: "/songs", element: <SongsPage /> },
      { path: "/tracks", element: <TracksPage /> },
      { path: "/gigs/:id", element: <GigPage /> },
      { path: "/songs/new", element: <SongFormPage /> },
      { path: "/songs/:id", element: <SongPage /> },
      { path: "/songs/:id/edit", element: <SongFormPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <NowPlayingProvider hqOpen>
      <RouterProvider router={router} />
    </NowPlayingProvider>,
  );
  return router;
}

/** Lets the clock run (and waiting promises finish). */
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const skeleton = () => screen.queryByTestId("skeleton");

/** A server call answered (or failed) by hand, partway through a test. */
function pendingCall(name: string) {
  let answer!: (value: unknown) => void;
  let fail!: (error: Error) => void;
  mocked[name].mockReturnValue(new Promise((resolve, reject) => { answer = resolve; fail = reject; }));
  return { answer: (v: unknown) => act(async () => answer(v)), fail: (e: Error) => act(async () => fail(e)) };
}

beforeEach(() => {
  vi.useFakeTimers();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  clearLists();
  clearSongCache();
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.listGigs.mockResolvedValue([gig]);
  mocked.listSongs.mockResolvedValue([song]);
});
afterEach(() => vi.useRealTimers());

describe("Skeleton", () => {
  it("waits 0.2 seconds before showing, so a fast load never flashes it", async () => {
    render(<Skeleton><i>shapes</i></Skeleton>);
    expect(SKELETON_DELAY_MS).toBe(200);
    await wait(199);
    expect(skeleton()).toBeNull();
    await wait(1);
    expect(skeleton()).toHaveTextContent("shapes");
  });

  it("has its status line from the start, before the 0.2 seconds, where the button walk in Chrome looks for it", () => {
    render(<Skeleton><i>shapes</i></Skeleton>);
    expect(document.querySelector(LOADING_LINE)).not.toBeNull();
  });

  it("is hidden from screen readers, which hear that the page is loading instead", async () => {
    render(<Skeleton><i>shapes</i></Skeleton>);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    await wait(SKELETON_DELAY_MS);
    expect(skeleton()).toHaveAttribute("aria-hidden", "true");
    expect(status).toHaveTextContent(/^Loading\.\.\.$/);
  });
});

describe.each(PAGES)("the $name page while it loads", ({ path, call, answer, shows }) => {
  it("shows a skeleton with no words in it, then the page in its place", async () => {
    const server = pendingCall(call);
    renderAt(path);
    await wait(SKELETON_DELAY_MS);
    expect(skeleton()).toBeInTheDocument();
    expect(skeleton()).toHaveTextContent(/^$/);
    expect(screen.getByText("Loading...")).toHaveAttribute("role", "status");
    await server.answer(answer);
    expect(shows()).toBeInTheDocument();
    expect(skeleton()).toBeNull();
    expect(screen.queryByText("Loading...")).toBeNull();
  });

  it("shows why it couldn't load in place of the skeleton", async () => {
    const server = pendingCall(call);
    renderAt(path);
    await wait(SKELETON_DELAY_MS);
    expect(skeleton()).toBeInTheDocument();
    await server.fail(new ApiError(500, "The server is down."));
    expect(screen.getByRole("alert")).toHaveTextContent("The server is down.");
    expect(skeleton()).toBeNull();
  });
});

describe("a skeleton has a shape for every part of the real page's rows, so nothing jumps when it loads", () => {
  const gigWithSong = { ...gig, setlist: [{ type: "song", songId: "s1" }], songIds: ["s1"] };

  it.each([
    { part: "Gigs row", path: "/", call: "listGigs", answer: [gig, { ...gig, id: "g2" }], row: ".list-row" },
    { part: "Songs row", path: "/songs", call: "listSongs", answer: [song], row: ".song-row" },
    { part: "Original Songs card", path: "/tracks", call: "listTracks", answer: [track], row: ".track-card" },
    { part: "Original Songs card's words", path: "/tracks", call: "listTracks", answer: [track], row: ".track-changes" },
    { part: "setlist row", path: "/gigs/g1", call: "getGig", answer: gigWithSong, row: ".setlist-row" },
    { part: "Edit song Details panel", path: "/songs/s1/edit", call: "getSong", answer: song, row: ".panel-details" },
    { part: "Edit song link row", path: "/songs/s1/edit", call: "getSong", answer: song, row: ".import-row" },
    { part: "Edit song chords box and its hint", path: "/songs/s1/edit", call: "getSong", answer: song, row: ".chords-write" },
  ])("$part", async ({ path, call, answer, row }) => {
    const server = pendingCall(call);
    renderAt(path);
    await wait(SKELETON_DELAY_MS);
    const shapes = skeleton()!.querySelector(row)?.childElementCount;
    await server.answer(answer);
    await wait(0);
    expect(skeleton()).toBeNull();
    expect(shapes).toBe(document.querySelector(row)!.childElementCount);
  });
});

describe("what works while a page loads", () => {
  it.each([
    { page: "Gigs", path: "/", call: "listGigs", controls: [["heading", "Gigs"], ["button", "New gig"]] },
    { page: "Songs", path: "/songs", call: "listSongs", controls: [["heading", "Songs"], ["searchbox", "Search songs"], ["link", "Add song"]] },
    { page: "Original Songs", path: "/tracks", call: "listTracks", controls: [["heading", "Original Songs"], ["form", "Upload recording"]] },
  ])("keeps the $page heading and controls", async ({ path, call, controls }) => {
    pendingCall(call);
    renderAt(path);
    await wait(SKELETON_DELAY_MS);
    expect(skeleton()).toBeInTheDocument();
    for (const [role, name] of controls) expect(screen.getByRole(role, { name })).toBeInTheDocument();
  });

  it.each([
    { from: "a gig", path: "/gigs/g1", call: "getGig", link: "All gigs", to: "/" },
    { from: "a song", path: "/songs/s1", call: "getSong", link: "All songs", to: "/songs" },
    { from: "a song opened from a gig", path: "/songs/s1?gig=g1", call: "getSong", link: "Back to gig", to: "/gigs/g1" },
    { from: "Edit song", path: "/songs/s1/edit", call: "getSong", link: "Cancel", to: "/songs/s1" },
  ])("leaves $from by its back link", async ({ path, call, link, to }) => {
    pendingCall(call);
    mocked[call === "getGig" ? "getSong" : "getGig"].mockResolvedValue(gig);
    const router = renderAt(path);
    fireEvent.click(screen.getByRole("link", { name: link }));
    await wait(0);
    expect(router.state.location.pathname).toBe(to);
  });

  it.each([
    { page: "gig", path: "/gigs/g1", call: "getGig", link: "All gigs" },
    { page: "song", path: "/songs/s1", call: "getSong", link: "All songs" },
  ])("keeps the back link when the $page fails to load", async ({ path, call, link }) => {
    mocked[call].mockRejectedValue(new ApiError(404, "Not found"));
    renderAt(path);
    await wait(0);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: link })).toBeInTheDocument();
  });
});

describe("Edit song", () => {
  it("has no fields to type in, and no Save, until the song is here", async () => {
    const server = pendingCall("getSong");
    renderAt("/songs/s1/edit");
    expect(screen.getByRole("heading", { name: "Edit song" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    await server.answer(song);
    expect(screen.getByLabelText("Title")).toHaveValue("Alpha");
  });

  it("shows no empty form when the song can't be loaded", async () => {
    mocked.getSong.mockRejectedValue(new ApiError(404, "Song not found"));
    renderAt("/songs/s1/edit");
    await wait(0);
    expect(screen.getByRole("alert")).toHaveTextContent("This song wasn't found. It may have been deleted, or be in another HQ.");
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("Add song has nothing to load, so its form is there at once", () => {
    renderAt("/songs/new");
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });
});
