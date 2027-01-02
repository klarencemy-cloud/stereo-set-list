import { useLayoutEffect, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from "vitest";
import { act, cleanup, render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: {
      getSong: vi.fn(), updateSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn(), getTrack: vi.fn(), getTrackPart: vi.fn(),
    } };
});

import { api, ApiError } from "../../src/app/api";
import { NowPlayingProvider, useNowPlaying } from "../../src/app/components/NowPlaying";
import SongPage from "../../src/app/pages/SongPage";
import { clearSongCache, loadSong, peekSong, rememberSong } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";
import { CACHE_TTL_MS } from "../../src/app/cache";
import { FakeAudioContext, fakeAudio } from "./fakeAudio";
import { fakeMedia } from "./media";
import { fakeResizeObserver, key, longVerse, press, pressed, serveGig, serveInstead, servedSong, slide, slideAreaIs } from "./stageHelpers";
import { answer, asked } from "./question";
import { later } from "./later";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const song = {
  id: "s1",
  title: "Test Song",
  artist: "The Band",
  sourceUrl: null,
  originalKey: "G",
  bandKey: "A",
  capo: 0,
  content: "[Intro]\n[ch]G[/ch] [ch]C[/ch]\nla la",
  updatedAt: "x",
};

/** The page in a data router, as the app has: its warning before leaving with a changed print needs one. `beside` is drawn above the page. */
function openAt(at: string | { pathname: string; state: unknown }, beside?: ReactNode) {
  const router = createMemoryRouter(
    [
      { element: <NowPlayingProvider hqOpen>{beside}<Outlet /></NowPlayingProvider>, children: [
        { path: "/songs/:id", element: <SongPage /> },
        { path: "/songs/:id/edit", element: <div>edit page</div> },
      ] },
    ],
    { initialEntries: [at] },
  );
  return { ...render(<RouterProvider router={router} />), router };
}
const renderPage = (path = "/songs/s1") => openAt(path);

/** The key in the song's head. */
const keyBox = async () => (await screen.findByText("Key:")).parentElement;

beforeEach(() => {
  document.body.className = "";
  localStorage.clear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.getSong.mockResolvedValue({ ...song });
});

describe("SongPage", () => {
  it("shows chords in the band key and the key line", async () => {
    renderPage();
    expect(await keyBox()).toHaveTextContent(/^Key: A$/);
    const chords = Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    expect(chords).toEqual(["A", "D"]);
    expect(screen.getByText(/No capo$/)).toBeInTheDocument();
  });

  it("renders a section label on its own line", async () => {
    renderPage();
    await screen.findByText("[Intro]");
    expect(screen.getByText("[Intro]")).toBeInTheDocument();
  });

  it("transposes up, saves the new key and updates the chords", async () => {
    mocked.updateSong.mockResolvedValue({ ...song, bandKey: "Bb" });
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    // Sends the version it loaded, so a bandmate's newer key isn't overwritten.
    expect(mocked.updateSong).toHaveBeenCalledWith("s1", { bandKey: "Bb" }, "x");
    await waitFor(() => {
      const chords = Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
      expect(chords).toEqual(["A#", "D#"]);
    });
    expect(screen.getByText("Changes the key for the whole band.")).toBeInTheDocument();
  });

  it("spells a transposed song in sharps, and the ♯ button switches this phone to flats without saving", async () => {
    mocked.getSong.mockResolvedValue({ ...song, bandKey: "Bb" });
    const chords = () => Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    const view = renderPage();
    expect(await keyBox()).toHaveTextContent(/^Key: A#$/);
    expect(chords()).toEqual(["A#", "D#"]);
    const pill = screen.getByRole("button", { name: "Spelling: sharps" });
    expect(pill).toHaveTextContent("♯");
    fireEvent.click(pill);
    expect(chords()).toEqual(["Bb", "Eb"]);
    expect(document.querySelector(".transpose-key")).toHaveTextContent("Bb");
    expect(await keyBox()).toHaveTextContent(/^Key: Bb$/);
    expect(screen.getByRole("button", { name: "Spelling: flats" })).toHaveTextContent("♭");
    expect(mocked.updateSong).not.toHaveBeenCalled();
    // Remembered on this phone for the next visit.
    view.unmount();
    clearSongCache();
    clearLists();
    renderPage();
    await screen.findByText(/No capo$/);
    expect(chords()).toEqual(["Bb", "Eb"]);
  });

  it("shows a song in its original key as written until the spelling button is pressed", async () => {
    mocked.getSong.mockResolvedValue({ ...song, bandKey: "G", content: "[ch]G[/ch] [ch]Bb[/ch] [ch]Gb[/ch]" });
    const chords = () => Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    renderPage();
    await screen.findByText(/No capo$/);
    expect(chords()).toEqual(["G", "Bb", "Gb"]);
    fireEvent.click(screen.getByRole("button", { name: "Spelling: sharps" }));
    expect(chords()).toEqual(["G", "Bb", "Gb"]);
    fireEvent.click(screen.getByRole("button", { name: "Spelling: flats" }));
    expect(chords()).toEqual(["G", "A#", "F#"]);
    expect(screen.getByRole("button", { name: "Spelling: sharps" })).toHaveTextContent("♯");
  });

  it("disables the transpose buttons while a save is pending", async () => {
    let resolve!: (v: unknown) => void;
    mocked.updateSong.mockReturnValue(new Promise((r) => (resolve = r)));
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(screen.getByRole("button", { name: "Transpose up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Transpose down" })).toBeDisabled();
    resolve({ ...song, bandKey: "Bb" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Transpose up" })).toBeEnabled());
    expect(screen.getByRole("button", { name: "Transpose down" })).toBeEnabled();
    expect(mocked.updateSong).toHaveBeenCalledTimes(1);
  });

  it("cycles the speed", async () => {
    renderPage();
    const btn = await screen.findByRole("button", { name: /^Speed 1$/ });
    fireEvent.click(btn);
    expect(screen.getByRole("button", { name: "Speed 1.5" })).toBeInTheDocument();
  });

  it("starts at the speed saved for this song on this device", async () => {
    localStorage.setItem("stereo-set:scroll-speed:s1", "2");
    renderPage();
    expect(await screen.findByRole("button", { name: "Speed 2" })).toBeInTheDocument();
  });

  it("remembers a changed speed for the next visit", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Speed 1" }));
    expect(localStorage.getItem("stereo-set:scroll-speed:s1")).toBe("1.5");
  });

  it("shows the next song's own speed after moving to it (the page is reused)", async () => {
    localStorage.setItem("stereo-set:scroll-speed:s1", "3");
    localStorage.setItem("stereo-set:scroll-speed:sC", "0.5");
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s1", "sC", "sD"] });
    mocked.listSongs.mockResolvedValue(["s1", "sC", "sD"].map((id) => ({ ...song, id, content: undefined })));
    mocked.getSong.mockImplementation(async (id: string) =>
      id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` },
    );
    renderPage("/songs/s1?gig=g1");
    expect(await screen.findByRole("button", { name: "Speed 3" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sC" });
    expect(screen.getByRole("button", { name: "Speed 0.5" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sD" });
    expect(screen.getByRole("button", { name: "Speed 1" })).toBeInTheDocument();
  });

  it("has a Stage toggle that adds the stage class, with an Exit stage button", async () => {
    renderPage();
    const stage = await screen.findByRole("button", { name: "Stage" });
    expect(screen.queryByRole("button", { name: "Exit stage" })).not.toBeInTheDocument();
    fireEvent.click(stage);
    expect(document.body.classList.contains("stage")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    expect(document.body.classList.contains("stage")).toBe(false);
    expect(screen.queryByRole("button", { name: "Exit stage" })).not.toBeInTheDocument();
  });

  it("opens straight in stage mode when a gig's Stage mode button sent it, once", async () => {
    openAt({ pathname: "/songs/s1", state: { openStage: true } });
    await waitFor(() => expect(screen.getByTestId("stage")).toHaveTextContent("Test Song"));
    expect(document.body.classList.contains("stage")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    // Left stage stays left: the request was forgotten once used.
    expect(await screen.findByRole("button", { name: "Stage" })).toBeInTheDocument();
    expect(document.body.classList.contains("stage")).toBe(false);
  });

  it("stays in stage mode while moving to the next song in the gig", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s1", "sC"] });
    mocked.listSongs.mockResolvedValue(["s1", "sC"].map((id) => ({ ...song, id, content: undefined })));
    mocked.getSong.mockImplementation(async (id: string) =>
      id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` },
    );
    renderPage("/songs/s1?gig=g1");
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    await waitFor(() => {
      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    });
    expect(document.body.classList.contains("stage")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    expect(document.body.classList.contains("stage")).toBe(false);
  });

  it("shows the untransposed sheet and a note when the key is unknown", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "H", bandKey: "A" });
    renderPage();
    expect(await screen.findByText("Key unknown. Fix it in Edit.")).toBeInTheDocument();
    const chords = Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    expect(chords).toEqual(["G", "C"]);
  });

  it("shows a ? for the key, and the note, when the song has no key yet", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "", bandKey: "", trackId: "t1" });
    renderPage();
    expect(await keyBox()).toHaveTextContent(/^Key: \?$/);
    expect(screen.getByText("Key unknown. Fix it in Edit.")).toBeInTheDocument();
    const chords = Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    expect(chords).toEqual(["G", "C"]);
    expect(document.querySelector(".transpose-key")).toHaveTextContent("?");
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/key/i);
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("shows an error instead of crashing when transposing an unknown key", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "H", bandKey: "H" });
    renderPage();
    await screen.findByText("Key unknown. Fix it in Edit.");
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/key/i);
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("shows a Source link that opens in a new tab when the song has one", async () => {
    const url = "https://tabs.ultimate-guitar.com/tab/x/y-chords-1";
    mocked.getSong.mockResolvedValue({ ...song, sourceUrl: url });
    renderPage();
    const link = await screen.findByRole("link", { name: "Source" });
    expect(link).toHaveAttribute("href", url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows the Source link of a song saved without https://, with it added", async () => {
    mocked.getSong.mockResolvedValue({ ...song, sourceUrl: "tabs.ultimate-guitar.com/tab/123" });
    renderPage();
    expect(await screen.findByRole("link", { name: "Source" })).toHaveAttribute("href", "https://tabs.ultimate-guitar.com/tab/123");
  });

  it("has no Source link without a source URL or with a non-web URL", async () => {
    renderPage();
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("link", { name: "Source" })).not.toBeInTheDocument();
    cleanup();
    mocked.getSong.mockResolvedValue({ ...song, sourceUrl: "javascript:alert(1)" });
    renderPage();
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("link", { name: "Source" })).not.toBeInTheDocument();
  });

  describe("setlist navigation", () => {
    const summary = (id: string) => ({ ...song, id, content: undefined });
    beforeEach(() => {
      mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["sA", "s1", "gone", "sC"] });
      mocked.listSongs.mockResolvedValue([summary("sA"), summary("s1"), summary("sC")]);
      mocked.getSong.mockImplementation(async (id: string) =>
        id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` },
      );
    });

    it("shows the setlist note for the song, only on that song", async () => {
      mocked.getGig.mockResolvedValue({
        id: "g1",
        name: "Show",
        date: "2026-12-20",
        songIds: ["sA", "s1", "sC"],
        setlist: [
          { type: "song", songId: "sA" },
          { type: "song", songId: "s1", note: "Klarence count-in" },
          { type: "break", id: "k", label: "Set 2" },
          { type: "song", songId: "sC" },
        ],
      });
      renderPage("/songs/s1?gig=g1");
      expect(await screen.findByRole("note")).toHaveTextContent("Klarence count-in");
      fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
      await screen.findByRole("heading", { name: "Song sC" });
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
    });

    it("shows ? for the next song's key while it isn't known", async () => {
      mocked.listSongs.mockResolvedValue([summary("s1"), { ...summary("sC"), bandKey: "", originalKey: "" }]);
      renderPage("/songs/s1?gig=g1");
      expect(await screen.findByRole("link", { name: /^Next song: .*, key unknown$/ })).toHaveTextContent("Next song · ?");
    });

    it("opens the next song at once", async () => {
      renderPage("/songs/s1?gig=g1");
      const next = await screen.findByRole("link", { name: /Next song/ });
      await waitFor(() => expect(peekSong("sC")).toBeDefined());
      fireEvent.click(next);
      expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    });

    it("swiping left on the sheet opens the next song, right goes back", async () => {
      renderPage("/songs/s1?gig=g1");
      await screen.findByRole("link", { name: /Next song/ });
      const sheet = screen.getByTestId("sheet");
      fireEvent.touchStart(sheet, { touches: [{ clientX: 300, clientY: 100 }] });
      fireEvent.touchEnd(sheet, { changedTouches: [{ clientX: 180, clientY: 105 }] });
      expect(await screen.findByRole("heading", { name: "Song sC" })).toBeInTheDocument();
      await screen.findByRole("link", { name: /Previous song/ });
      const next = screen.getByTestId("sheet");
      fireEvent.touchStart(next, { touches: [{ clientX: 100, clientY: 100 }] });
      fireEvent.touchEnd(next, { changedTouches: [{ clientX: 220, clientY: 100 }] });
      expect(await screen.findByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    });

    it("swiping does nothing outside a gig", async () => {
      renderPage("/songs/s1");
      await screen.findByText("[Intro]");
      const sheet = screen.getByTestId("sheet");
      fireEvent.touchStart(sheet, { touches: [{ clientX: 300, clientY: 100 }] });
      fireEvent.touchEnd(sheet, { changedTouches: [{ clientX: 180, clientY: 100 }] });
      expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
      expect(mocked.getSong).toHaveBeenCalledTimes(1);
    });

    it("transposing updates the cached song", async () => {
      mocked.updateSong.mockResolvedValue({ ...song, bandKey: "Bb" });
      renderPage("/songs/s1?gig=g1");
      await screen.findByText("[Intro]");
        fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Transpose up" })).toBeEnabled());
      fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
      await screen.findByRole("heading", { name: "Song sC" });
      fireEvent.click(await screen.findByRole("link", { name: /Previous song/ }));
      expect(await screen.findByText(/No capo$/)).toBeInTheDocument();
      expect(await keyBox()).toHaveTextContent(/^Key: A#$/);
      expect(mocked.getSong.mock.calls.filter(([id]) => id === "s1")).toHaveLength(1);
    });

    it("links to the previous and next song in the gig, keeping the gig", async () => {
      renderPage("/songs/s1?gig=g1");
      const prev = await screen.findByRole("link", { name: /Previous song/ });
      const next = screen.getByRole("link", { name: /Next song/ });
      expect(prev).toHaveAttribute("href", "/songs/sA?gig=g1");
      // "gone" no longer exists, so it is skipped.
      expect(next).toHaveAttribute("href", "/songs/sC?gig=g1");
    });

    it("keeps the gig on the way to the edit form", async () => {
      renderPage("/songs/s1?gig=g1");
      expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute("href", "/songs/s1/edit?gig=g1");
      cleanup();
      renderPage("/songs/s1");
      expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute("href", "/songs/s1/edit");
    });

    it("shows a gig's only song as 1 of 1, with no songs around it", async () => {
      mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s1"] });
      renderPage("/songs/s1?gig=g1");
      expect(await screen.findByText("1 of 1")).toBeInTheDocument();
      expect(screen.queryByText(/(Start|End) of set/)).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Setlist" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
    });

    it("has no Previous button on the first song and no Next on the last", async () => {
      renderPage("/songs/sA?gig=g1");
      await screen.findByRole("link", { name: /Next song/ });
      expect(screen.queryByRole("link", { name: /Previous song/ })).not.toBeInTheDocument();
      cleanup();
      renderPage("/songs/sC?gig=g1");
      await screen.findByRole("link", { name: /Previous song/ });
      expect(screen.queryByRole("link", { name: /Next song/ })).not.toBeInTheDocument();
    });

    it("shows no buttons when opened outside a gig, and does not fetch gigs", async () => {
      renderPage("/songs/s1");
      await screen.findByText("[Intro]");
      expect(screen.queryByRole("link", { name: /Previous song|Next song/ })).not.toBeInTheDocument();
      expect(mocked.getGig).not.toHaveBeenCalled();
    });

    describe("opened from a gig with no setlist on this phone yet", () => {
      it("doesn't call the song the start or end of the set before the setlist arrives", async () => {
        mocked.getGig.mockReturnValue(new Promise(() => {}));
        renderPage("/songs/s1?gig=g1");
        await screen.findByRole("heading", { name: "Test Song" });
        // Their places are kept, so nothing among the tools moves once they are known.
        expect(screen.getByRole("navigation", { name: "Setlist" })).toBeInTheDocument();
        expect(screen.queryByText("Start of set")).not.toBeInTheDocument();
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
      });

      it("has the tools of a song on its own when the setlist can't be loaded", async () => {
        mocked.getGig.mockRejectedValue(new ApiError(0, "Network error"));
        renderPage("/songs/s1?gig=g1");
        await screen.findByRole("heading", { name: "Test Song" });
        await waitFor(() => expect(screen.queryByRole("navigation", { name: "Setlist" })).not.toBeInTheDocument());
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
      });
    });
  });

  // What stage does with a song that isn't there is in StageView.test.tsx; here, what the page hands it and does for it.
  describe("stage when a song in the gig can't load", () => {
    const failed = async () => {
      throw new ApiError(500, "Server error");
    };
    /** The gig s1, sB, sC, opened in stage at s1, then Next until sB is showing. The server fails on sB, or gives `songB`. */
    async function stageToSongB({ setlist, songB = failed }: { setlist?: unknown[]; songB?: () => Promise<unknown> } = {}) {
      serveGig(mocked, { songIds: ["s1", "sB", "sC"], setlist });
      serveInstead(mocked, "sB", songB);
      renderPage("/songs/s1?gig=g1");
      fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
      // The setlist has loaded once the song after this one is being fetched.
      await waitFor(() => expect(mocked.getSong).toHaveBeenCalledWith("sB"));
      key("ArrowRight");
      key("ArrowRight");
      expect(await screen.findByRole("heading", { name: "Song sB" })).toBeInTheDocument();
      if (songB === failed) expect(await screen.findByRole("alert")).toHaveTextContent("Server error");
    }

    it("shows the setlist's title and why, and the clicker still moves on and back", async () => {
      await stageToSongB();
      expect(screen.getByText("Song 2 of 3")).toBeInTheDocument();
      expect(document.body.classList.contains("stage")).toBe(true);

      key("PageDown");
      expect(await screen.findByTestId("stage-slide")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();

      // Back from the first slide of sC lands on sB again (and asks for it again), then back to s1.
      mocked.getSong.mockClear();
      key("PageUp");
      expect(await screen.findByText("Song 2 of 3")).toBeInTheDocument();
      await waitFor(() => expect(mocked.getSong).toHaveBeenCalledWith("sB"));
      key("ArrowLeft");
      expect(await screen.findByRole("heading", { name: "Test Song" })).toBeInTheDocument();
      expect(slide()).toBeInTheDocument();
    });

    it("shows the breaks after a song that didn't load before moving on, and back again", async () => {
      await stageToSongB({
        setlist: [
          { type: "song", songId: "s1" },
          { type: "song", songId: "sB" },
          { type: "break", id: "k", label: "Set 2" },
          { type: "song", songId: "sC" },
        ],
      });

      key("ArrowRight");
      expect(await screen.findByText("Set 2")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Song sB" })).toBeInTheDocument();
      key("ArrowRight");
      expect(await screen.findByRole("heading", { name: "Song sC" })).toBeInTheDocument();

      // Back from sC lands on the break (the last screen of sB), then on sB's own screen.
      key("ArrowLeft");
      expect(await screen.findByText("Set 2")).toBeInTheDocument();
      key("ArrowLeft");
      expect(await screen.findByRole("alert")).toHaveTextContent("Server error");
    });

    it("stays in stage while the song is still loading, and the clicker moves on", async () => {
      await stageToSongB({ songB: () => new Promise(() => {}) });
      expect(screen.getByText("Loading...")).toBeInTheDocument();
      key(" ");
      expect(await screen.findByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    });

    it("tells stage when the song couldn't be fetched offline", async () => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      onTestFinished(() => {
        Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
      });
      await stageToSongB({
        songB: async () => {
          throw new TypeError("Failed to fetch");
        },
      });
      expect(await screen.findByRole("alert")).toHaveTextContent("Not available offline");
    });

    it("leaves stage with Escape", async () => {
      await stageToSongB();
      key("Escape");
      expect(document.body.classList.contains("stage")).toBe(false);
      expect(screen.queryByTestId("stage")).not.toBeInTheDocument();
    });
  });

  it("shows no setlist note outside a gig", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("makes the chord sheet bigger and smaller", async () => {
    localStorage.clear();
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Bigger text" }));
    expect(screen.getByTestId("sheet")).toHaveStyle({ fontSize: "17px" });
    fireEvent.click(screen.getByRole("button", { name: "Smaller text" }));
    fireEvent.click(screen.getByRole("button", { name: "Smaller text" }));
    expect(screen.getByTestId("sheet")).toHaveStyle({ fontSize: "13px" });
    expect(screen.getByRole("button", { name: "Smaller text" })).toBeDisabled();
    localStorage.clear();
  });

  it("keeps the screen on while the song is open, without autoscroll", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    try {
      const { unmount } = renderPage();
      await screen.findByText("[Intro]");
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith("screen");
      unmount();
      expect(release).toHaveBeenCalled();
    } finally {
      delete (navigator as unknown as Record<string, unknown>).wakeLock;
    }
  });

  it("shows an error when the song cannot be loaded", async () => {
    mocked.getSong.mockRejectedValue(new ApiError(404, "Song not found"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Song not found");
  });
});

describe("SongPage original songs", () => {
  const track = { id: "t1", title: "Test Song", size: 3, parts: 1, uploadedParts: 1, songId: "s1", createdAt: "x" };
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:fake");
    URL.revokeObjectURL = vi.fn();
  });

  it("streams an original song: Play points the player at the track's audio, downloading nothing first", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    renderPage();
    const playButton = await screen.findByRole("button", { name: "Play recording" });
    expect(document.querySelector("audio")).toBeNull();
    fireEvent.click(playButton);
    // It plays here, in the same card as Now playing, but not as the floating Now playing.
    const player = await screen.findByRole("region", { name: "Recording" });
    expect(player).toHaveClass("audio-card");
    expect(player.querySelector("audio")).toHaveAttribute("src", "/api/hq/h1/tracks/t1/audio");
    expect(screen.queryByRole("region", { name: "Now playing" })).not.toBeInTheDocument();
    expect(mocked.getTrack).not.toHaveBeenCalled();
    expect(mocked.getTrackPart).not.toHaveBeenCalled();
    fireEvent.click(within(player).getByRole("button", { name: "Stop and close player" }));
    expect(screen.queryByRole("region", { name: "Recording" })).not.toBeInTheDocument();
  });

  it("Download still fetches the whole file", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    mocked.getTrack.mockResolvedValue(track);
    mocked.getTrackPart.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    await waitFor(() => expect(mocked.getTrackPart).toHaveBeenCalledWith("t1", 0));
  });

  it("playing here stops a Now playing song from another page", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    function StartElsewhere() {
      const player = useNowPlaying();
      return <button onClick={() => player.play({ ...track, id: "t9", title: "Other Demo" })}>start other</button>;
    }
    openAt("/songs/s1", <StartElsewhere />);
    fireEvent.click(screen.getByRole("button", { name: "start other" }));
    expect(await screen.findByRole("region", { name: "Now playing" })).toHaveTextContent("Other Demo");
    fireEvent.click(await screen.findByRole("button", { name: "Play recording" }));
    await screen.findByRole("region", { name: "Recording" });
    expect(screen.queryByRole("region", { name: "Now playing" })).not.toBeInTheDocument();
    expect(document.querySelectorAll("audio")).toHaveLength(1);
  });

  it("going on stage stops the song", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play recording" }));
    await screen.findByRole("region", { name: "Recording" });
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    expect(screen.queryByRole("region", { name: "Recording" })).not.toBeInTheDocument();
    expect(document.querySelector("audio")).toBeNull();
  });

  it("has no player for a regular song", async () => {
    renderPage();
    await screen.findByText("Test Song");
    expect(screen.queryByRole("button", { name: "Play recording" })).not.toBeInTheDocument();
  });

  it("keeps the chord sheet when the recording can't load", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play recording" }));
    const player = await screen.findByRole("region", { name: "Recording" });
    fireEvent.error(player.querySelector("audio")!);
    // The card says why, and its X still closes it.
    expect(within(player).getByRole("alert")).toHaveTextContent("Couldn't play the recording");
    expect(screen.getByText("Test Song")).toBeInTheDocument();
    expect(screen.getByText("la la")).toBeInTheDocument();
  });

  it("hints how to add lyrics when the sheet is empty", async () => {
    mocked.getSong.mockResolvedValue({ ...song, artist: "", content: "" });
    renderPage();
    expect(await screen.findByText("No lyrics or chords yet.")).toBeInTheDocument();
    expect(screen.queryByText("by")).not.toBeInTheDocument();
  });
});

describe("SongPage lyrics mode", () => {
  const sheetText = () =>
    Array.from(document.querySelectorAll("[data-testid=sheet] .sheet-line")).map((l) => l.textContent);

  it("hides the chords and closes the gaps they leave, keeping section labels", async () => {
    mocked.getSong.mockResolvedValue({
      ...song,
      content: "[Verse 1]\n[ch]G[/ch]   [ch]C[/ch]\nla la\n[ch]D[/ch]\nlo lo\n\n[Instrumental]\n[ch]G[/ch] [ch]C[/ch]",
    });
    renderPage();
    await screen.findByText("[Verse 1]");
    fireEvent.click(screen.getByRole("button", { name: "Chords" }));
    expect(document.querySelectorAll(".chord")).toHaveLength(0);
    expect(sheetText()).toEqual(["[Verse 1]", "la la", "lo lo", "", "[Instrumental]"]);
    expect(screen.getByRole("button", { name: "Chords" })).toHaveAttribute("aria-pressed", "false");
  });

  it("brings the chords back in the current band key", async () => {
    mocked.updateSong.mockResolvedValue({ ...song, bandKey: "Bb" });
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Chords" }));
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Chords" }));
    await waitFor(() =>
      expect(Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent)).toEqual(["A#", "D#"]),
    );
  });

  it("remembers the choice on this device for every song", async () => {
    const first = renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Chords" }));
    first.unmount();
    clearSongCache();
    clearLists();
    mocked.getSong.mockResolvedValue({ ...song, id: "s2" });
    renderPage("/songs/s2");
    expect(await screen.findByRole("button", { name: "Chords" })).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelectorAll(".chord")).toHaveLength(0);
  });

  it("still shows the empty-song hint with chords off", async () => {
    localStorage.setItem("stereo-set:show-chords", "off");
    mocked.getSong.mockResolvedValue({ ...song, content: "" });
    renderPage();
    expect(await screen.findByText("No lyrics or chords yet.")).toBeInTheDocument();
  });
});

describe("SongPage print lyrics", () => {
  const editor = () => screen.getByRole("dialog", { name: "Print editor" });
  const sheet = () => within(editor()).getByRole("textbox", { name: "Lyric sheet: Test Song" });

  async function openLyrics(version: "Lyrics + chords" | "Lyrics only") {
    await screen.findByText("Test Song");
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    fireEvent.click(screen.getByRole("button", { name: version }));
    return screen.findByRole("dialog", { name: "Print editor" });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.title = "";
  });

  it("asks which version, then opens that one song in the band key in the print editor", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderPage();
    await openLyrics("Lyrics + chords");
    expect(sheet().querySelector(".print-song-title")).toHaveTextContent("Test Song");
    expect(sheet().querySelector(".print-song-meta")).toHaveTextContent("The Band · Key: A");
    expect(Array.from(sheet().querySelectorAll(".chord")).map((c) => c.textContent)).toEqual(["A", "D"]);
    expect(print).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Lyrics only" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("asks before leaving or reloading with a changed sheet, and closes it on another song", async () => {
    mocked.getSong.mockImplementation(async (id: string) => ({ ...song, id, title: id === "s1" ? "Test Song" : "Other Song" }));
    const { router } = renderPage();
    await openLyrics("Lyrics only");
    fireEvent.input(sheet());
    const reload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
    await act(() => router.navigate("/songs/s2"));
    await answer("Keep editing");
    expect(editor()).toBeInTheDocument();
    await act(() => router.navigate("/songs/s2"));
    await answer("Throw away");
    await screen.findByText("Other Song");
    expect(screen.queryByRole("dialog", { name: "Print editor" })).toBeNull();
  });

  it("opens lyrics only without chords", async () => {
    renderPage();
    await openLyrics("Lyrics only");
    expect(sheet().querySelectorAll(".chord")).toHaveLength(0);
    expect(sheet()).toHaveTextContent("[Intro]");
    expect(sheet()).toHaveTextContent("la la");
  });

  it("names the PDF after the song", async () => {
    let titleWhilePrinting = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      titleWhilePrinting = document.title;
    });
    renderPage();
    await openLyrics("Lyrics only");
    fireEvent.click(within(editor()).getByRole("button", { name: "Print" }));
    expect(titleWhilePrinting).toBe("Test Song – Lyric sheet");
  });

  it("sizes the lyrics in 2pt steps from 14pt, between 10pt and 28pt, and Reset puts it back", async () => {
    renderPage();
    await openLyrics("Lyrics + chords");
    const body = () => sheet();
    const smaller = within(editor()).getByRole("button", { name: "Smaller lyrics" });
    const bigger = within(editor()).getByRole("button", { name: "Bigger lyrics" });
    expect(body().style.fontSize).toBe("14pt");
    fireEvent.click(smaller);
    fireEvent.click(smaller);
    expect(body().style.fontSize).toBe("10pt");
    expect(smaller).toBeDisabled();
    for (let i = 0; i < 9; i++) fireEvent.click(bigger);
    expect(body().style.fontSize).toBe("28pt");
    expect(bigger).toBeDisabled();
    // A changed look counts as a change: Close asks first.
    fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    await answer("Keep editing");
    fireEvent.click(within(editor()).getByRole("button", { name: "Reset" }));
    expect(body().style.fontSize).toBe("14pt");
    // Or pick the size straight from the list between A− and A+.
    fireEvent.change(within(editor()).getByRole("combobox", { name: "Lyrics size" }), { target: { value: "22" } });
    expect(body().style.fontSize).toBe("22pt");
    fireEvent.click(within(editor()).getByRole("button", { name: "Reset" }));
    fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Print editor" })).not.toBeInTheDocument();
  });

  it("opens the title and a no-lyrics note for an empty song", async () => {
    mocked.getSong.mockResolvedValue({ ...song, content: "" });
    renderPage();
    await openLyrics("Lyrics + chords");
    expect(sheet()).toHaveTextContent("No lyrics yet");
  });
});

describe("SongPage metronome pill", () => {
  const pill = () => screen.getByRole("button", { name: /^Metronome/ });

  it("says Metronome with no number when the song has no tempo", async () => {
    renderPage();
    await screen.findByText("[Intro]");
    expect(pill()).toHaveTextContent(/^Metronome$/);
  });

  it("shows the song's tempo", async () => {
    mocked.getSong.mockResolvedValue({ ...song, bpm: 96, beatsPerBar: 3 });
    renderPage();
    await screen.findByText("[Intro]");
    expect(pill()).toHaveTextContent(/^Metronome · 96$/);
  });

  async function playAndClose() {
    fakeAudio();
    const view = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Metronome/ }));
    const sheet = screen.getByRole("dialog", { name: "Metronome" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Faster" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Start" }));
    const loop = FakeAudioContext.instances[0].loops[0];
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(sheet).not.toBeVisible();
    expect(loop.stoppedAt).toBeUndefined();
    return { ...view, loop };
  }

  it("plays after closing, stops in one tap and reopens at the chosen tempo on the next", async () => {
    mocked.getSong.mockResolvedValue({ ...song, bpm: 96, beatsPerBar: 3 });
    const { loop } = await playAndClose();
    const stop = screen.getByRole("button", { name: "Stop metronome, 97 BPM" });
    expect(stop).toHaveTextContent("Stop · 97");
    fireEvent.click(stop);
    expect(loop.stoppedAt).toBeDefined();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(pill());
    expect(screen.getByRole("slider", { name: "Tempo" })).toHaveValue("97");
    expect(screen.getByRole("button", { name: "Start" })).toBeVisible();
  });

  it.each(["Stage", "another song", "Edit"])("stops the click when opening %s", async (where) => {
    const { router, loop } = await playAndClose();
    if (where === "another song") {
      mocked.getSong.mockResolvedValue({ ...song, id: "s2", bpm: 88 });
      await act(() => router.navigate("/songs/s2"));
      expect(await screen.findByRole("button", { name: "Metronome, 88 BPM" })).toBeVisible();
    } else {
      fireEvent.click(screen.getByRole(where === "Stage" ? "button" : "link", { name: where }));
    }
    await waitFor(() => expect(loop.stoppedAt).toBeDefined());
  });

  it("leaves a failed key change on the page when opening Metronome", async () => {
    mocked.updateSong.mockRejectedValue(new Error());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Transpose up" }));
    const failure = await screen.findByText("Could not save the new key.");
    fireEvent.click(pill());
    const sheet = screen.getByRole("dialog", { name: "Metronome" });
    expect(sheet).not.toHaveTextContent("Could not save the new key.");
    expect(failure).toBeInTheDocument();
  });

  it("keeps a failed save and the retry in the sheet", async () => {
    mocked.updateSong.mockRejectedValue(new Error());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^Metronome/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Metronome" }));
    fireEvent.click(sheet.getByRole("button", { name: "Faster" }));
    fireEvent.click(sheet.getByRole("button", { name: "Save as song tempo" }));
    expect(await sheet.findByRole("alert")).toHaveTextContent("Could not save the tempo.");
    expect(sheet.getByRole("button", { name: "Save as song tempo" })).toBeEnabled();
  });

  it("still says the key is unknown after a failed tempo save", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "H", bandKey: "H" });
    mocked.updateSong.mockRejectedValue(new ApiError(500, "The server is down."));
    renderPage();
    await screen.findByText("Key unknown. Fix it in Edit.");
    fireEvent.click(pill());
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    expect(await screen.findByText("The server is down.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain("Key unknown. Fix it in Edit.");
  });

  it("shows a conflict from Save as song tempo in the page's notice, and Reload shows their version", async () => {
    const theirs = { ...song, bpm: 88, updatedAt: "z" };
    mocked.updateSong.mockRejectedValue(new ApiError(409, "Someone else changed this song.", theirs));
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(pill());
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    expect(await screen.findByText(/Someone else changed this song/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(pill()).toHaveTextContent(/^Metronome · 88$/);
    expect(peekSong("s1")).toEqual(theirs);

    // Their tempo is the one on the page now: replacing it is asked about first.
    mocked.updateSong.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Save as song tempo" }));
    await answer("Cancel");
    expect(asked()).toBeNull();
    expect(mocked.updateSong).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save as song tempo" }));
    await answer("Replace tempo");
    expect(mocked.updateSong.mock.calls).toEqual([["s1", { bpm: 121, beatsPerBar: 4 }, "z"]]);
  });

  it("replaces only the tempo that was on show when it asked: one arriving meanwhile makes the save a conflict", async () => {
    rememberSong({ ...song, bpm: null, beatsPerBar: null });
    const now = Date.now();
    onTestFinished(() => void vi.restoreAllMocks());
    vi.spyOn(Date, "now").mockReturnValue(now + CACHE_TTL_MS + 1);
    const { promise, answer: arrive } = later();
    mocked.getSong.mockReturnValue(promise);
    mocked.updateSong.mockRejectedValue(new ApiError(409, "Someone else changed this song.", { ...song, bpm: 88, updatedAt: "y" }));
    renderPage();
    fireEvent.click(pill());
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    fireEvent.click(screen.getByRole("button", { name: "Save as song tempo" }));
    await arrive({ ...song, bpm: 99, updatedAt: "z" });
    expect(pill()).toHaveTextContent(/^Metronome · 88$/);
    await answer("Replace tempo");
    expect(mocked.updateSong).toHaveBeenLastCalledWith("s1", { bpm: 121, beatsPerBar: 4 }, "y");
  });

  it("shows a tempo saved from the panel at once", async () => {
    mocked.updateSong.mockResolvedValue({ ...song, bpm: 121, beatsPerBar: 4, updatedAt: "y" });
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(pill());
    // This phone has no saved tempo and the song none, so it starts at 120.
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({ bpm: 121, beatsPerBar: 4 });
    await waitFor(() => expect(pill()).toHaveTextContent(/^Metronome · 121$/));
    expect(peekSong("s1")?.bpm).toBe(121);
  });
});

async function openListen() {
  fireEvent.click(await screen.findByRole("button", { name: "Listen" }));
}

describe("SongPage original recording", () => {
  const ID = "4uLU6hMCjMI75M1A2tKUQC";
  const player = () => screen.queryByTitle("Original recording on Spotify");
  const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

  const realUserAgent = navigator.userAgent;
  const CHROME =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const SAFARI =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
  const ANDROID =
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
  const setDevice = (touch: boolean, userAgent: string) => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => userAgent });
    fakeMedia((query) => ({ matches: query === "(pointer: coarse)" && touch }));
  };

  afterEach(() => {
    setOnline(true);
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => realUserAgent });
  });

  it("on a phone, sends the listener to the Spotify app for the full song", async () => {
    setDevice(true, ANDROID);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
    await openListen();
    await screen.findByTitle("Original recording on Spotify");
    const app = screen.getByRole("link", { name: "Play the full song in the Spotify app" });
    expect(app).toHaveAttribute("href", `https://open.spotify.com/track/${ID}`);
    expect(app).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("link", { name: "Open in Spotify" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /log in to spotify/i })).not.toBeInTheDocument();
  });

  it("on a Safari or Firefox laptop, says the player only plays a preview and links to spotify.com", async () => {
    setDevice(false, SAFARI);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
    await openListen();
    await screen.findByTitle("Original recording on Spotify");
    expect(screen.getByText(/your browser only plays a preview here/i)).toBeInTheDocument();
    const web = screen.getByRole("link", { name: "Play the full song on spotify.com" });
    expect(web).toHaveAttribute("href", `https://open.spotify.com/track/${ID}`);
    expect(web).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("link", { name: "Open in Spotify" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /log in to spotify/i })).not.toBeInTheDocument();
  });

  it("on a Chrome or Edge laptop, offers Spotify's login next to Open in Spotify, in a new tab", async () => {
    setDevice(false, CHROME);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
    await openListen();
    await screen.findByTitle("Original recording on Spotify");
    expect(screen.getByRole("link", { name: "Open in Spotify" })).toBeInTheDocument();
    const login = screen.getByRole("link", { name: "Log in to Spotify to hear the full song" });
    expect(login).toHaveAttribute(
      "href",
      `https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F${ID}`,
    );
    expect(login).toHaveAttribute("target", "_blank");
    // Nothing to reload until they've gone to log in.
    expect(screen.queryByRole("button", { name: "Logged in? Reload the player" })).not.toBeInTheDocument();
  });

  it("after the login tap, offers to reload the player once, then hides the offer", async () => {
    setDevice(false, CHROME);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
    await openListen();
    const before = await screen.findByTitle("Original recording on Spotify");
    fireEvent.click(screen.getByRole("link", { name: "Log in to Spotify to hear the full song" }));
    fireEvent.click(screen.getByRole("button", { name: "Logged in? Reload the player" }));
    const after = screen.getByTitle("Original recording on Spotify") as HTMLIFrameElement;
    // A fresh player asks Spotify again, so it now knows the listener is logged in.
    expect(after).not.toBe(before);
    expect(after.src).toBe(`https://open.spotify.com/embed/track/${ID}`);
    expect(screen.queryByRole("button", { name: "Logged in? Reload the player" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in to Spotify to hear the full song" })).toBeInTheDocument();
  });

  it("doesn't offer a reload on the next song in the gig, where the listener hasn't gone to log in", async () => {
    setDevice(false, CHROME);
    const OTHER = "7qiZfU4dY1lWllzX7mPBI3";
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s1", "sC"] });
    mocked.listSongs.mockResolvedValue(["s1", "sC"].map((id) => ({ ...song, id, content: undefined })));
    mocked.getSong.mockImplementation(async (id: string) =>
      id === "s1" ? { ...song, spotifyTrackId: ID } : { ...song, id, title: `Song ${id}`, spotifyTrackId: OTHER },
    );
    renderPage("/songs/s1?gig=g1");
    await openListen();
    await screen.findByTitle("Original recording on Spotify");
    fireEvent.click(screen.getByRole("link", { name: "Log in to Spotify to hear the full song" }));
    expect(screen.getByRole("button", { name: "Logged in? Reload the player" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sC" });
    await openListen();
    expect((screen.getByTitle("Original recording on Spotify") as HTMLIFrameElement).src).toBe(
      `https://open.spotify.com/embed/track/${OTHER}`,
    );
    expect(screen.queryByRole("button", { name: "Logged in? Reload the player" })).not.toBeInTheDocument();
  });

  it("shows nothing when the song has no Spotify link, including copies saved before links existed", async () => {
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: "" });
    renderPage();
    await screen.findByText("Test Song");
    expect(player()).toBeNull();
    expect(screen.queryByRole("link", { name: "Open in Spotify" })).not.toBeInTheDocument();
    cleanup();
    clearSongCache();
    clearLists();
    mocked.getSong.mockResolvedValue({ ...song });
    renderPage();
    await screen.findByText("Test Song");
    expect(player()).toBeNull();
  });

  it("plays the original recording in Spotify's player, with Open in Spotify linking to the song", async () => {
    setDevice(false, CHROME);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
    await openListen();
    const frame = (await screen.findByTitle("Original recording on Spotify")) as HTMLIFrameElement;
    expect(frame.src).toBe(`https://open.spotify.com/embed/track/${ID}`);
    // Without encrypted-media Spotify only ever plays a preview.
    expect(frame.getAttribute("allow")).toContain("encrypted-media");
    const open = screen.getByRole("link", { name: "Open in Spotify" });
    expect(open).toHaveAttribute("href", `https://open.spotify.com/track/${ID}`);
    expect(open).toHaveAttribute("target", "_blank");
  });

  it("sits under the band recording when the song has both", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1", spotifyTrackId: ID });
    renderPage();
    await openListen();
    const frame = await screen.findByTitle("Original recording on Spotify");
    const play = screen.getByRole("button", { name: "Play recording" });
    expect(play.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(frame.compareDocumentPosition(screen.getByText("la la")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says it needs internet while offline, and shows the player once back online", async () => {
    setOnline(false);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
    await openListen();
    expect(await screen.findByText(/needs internet/i)).toBeInTheDocument();
    expect(player()).toBeNull();
    setOnline(true);
    fireEvent(window, new Event("online"));
    expect(await screen.findByTitle("Original recording on Spotify")).toBeInTheDocument();
    expect(screen.queryByText(/needs internet/i)).not.toBeInTheDocument();
  });
});

describe("SongPage reference videos", () => {
  const live = { videoId: "dQw4w9WgXcQ", start: 0, title: "Live 1986" };
  const lesson = { videoId: "9bZkp7q19f0", start: 95, title: "" };
  const player = () => screen.queryByTitle("Reference video on YouTube") as HTMLIFrameElement | null;
  const videoBarName = /^Reference videos?(?: \(\d+\))?$/;
  const bar = () => screen.getByRole("button", { name: videoBarName });

  it("starts as a closed bar that opens YouTube's player on the first video", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live, lesson] });
    renderPage();
    await openListen();
    expect(player()).toBeNull();
    expect(bar()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(bar());
    expect(bar()).toHaveAttribute("aria-expanded", "true");
    expect(player()!.src).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0");
  });

  it("switches videos with chips named by title, numbering a video with no title", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live, lesson] });
    renderPage();
    await openListen();
    fireEvent.click(bar());
    const first = screen.getByRole("button", { name: "Live 1986" });
    const second = screen.getByRole("button", { name: "Reference video 2" });
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(second).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(second);
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(player()!.src).toBe("https://www.youtube-nocookie.com/embed/9bZkp7q19f0?playsinline=1&rel=0&start=95");
  });

  it("shows no chips for a single video", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live] });
    renderPage();
    await openListen();
    fireEvent.click(bar());
    expect(player()).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Live 1986" })).not.toBeInTheDocument();
  });

  it("always offers Watch on YouTube for the video showing, at its start time, in a new tab", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live, lesson] });
    renderPage();
    await openListen();
    fireEvent.click(bar());
    const watch = () => screen.getByRole("link", { name: "Watch on YouTube" });
    expect(watch()).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(watch()).toHaveAttribute("target", "_blank");
    fireEvent.click(screen.getByRole("button", { name: "Reference video 2" }));
    expect(watch()).toHaveAttribute("href", "https://www.youtube.com/watch?v=9bZkp7q19f0&t=95s");
  });

  it("shows nothing when the song has no videos, including copies saved before videos existed", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [] });
    renderPage();
    await screen.findByText("Test Song");
    expect(screen.queryByRole("button", { name: videoBarName })).not.toBeInTheDocument();
    cleanup();
    clearSongCache();
    clearLists();
    mocked.getSong.mockResolvedValue({ ...song });
    renderPage();
    await screen.findByText("Test Song");
    expect(screen.queryByRole("button", { name: videoBarName })).not.toBeInTheDocument();
  });

  it("says it needs internet while offline, the same as the original recording", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    try {
      mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live] });
      renderPage();
      await openListen();
      expect(await screen.findByText("Reference video: needs internet.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: videoBarName })).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    }
  });

  it("hides both players in stage mode, and brings them back after", async () => {
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: "4uLU6hMCjMI75M1A2tKUQC", referenceVideos: [live] });
    renderPage();
    await openListen();
    await screen.findByTitle("Original recording on Spotify");
    fireEvent.click(bar());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    expect(screen.queryByTitle("Original recording on Spotify")).toBeNull();
    expect(player()).toBeNull();
    expect(screen.queryByRole("button", { name: videoBarName })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    expect(screen.getByTitle("Original recording on Spotify")).toBeInTheDocument();
    await openListen();
    expect(bar()).toBeInTheDocument();
  });
});

// What stage itself does is in StageView.test.tsx and StageViewSave.test.tsx, which draw it on its own. Here is what the
// page does: which song, gig, breaks and place it hands stage, and moving between songs (or not) when stage asks.
describe("SongPage stage", () => {
  async function openStage(path = "/songs/s1") {
    renderPage(path);
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    return screen.findByTestId("stage-slide");
  }

  beforeEach(() => {
    mocked.getSong.mockResolvedValue(servedSong("s1"));
  });

  it("hands stage the song in the band key, and never shows the key itself", async () => {
    await openStage();
    expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    // G in the original key, A in the band key.
    expect(Array.from(slide().querySelectorAll(".stage-chord")).map((c) => c.textContent)).toEqual(["A"]);
    expect(screen.queryByText(/Key:/)).not.toBeInTheDocument();
  });

  it("opens a song with no lyrics or chords in stage too", async () => {
    mocked.getSong.mockResolvedValue(servedSong("s1", ""));
    await openStage();
    expect(slide()).toHaveTextContent("No lyrics or chords yet");
  });

  it("has what is chosen in stage kept under the song's own id", async () => {
    await openStage();
    press("Lyrics");
    expect(localStorage.getItem("stereo-set:stage-mode:song:s1")).toBe('"lyrics"');
  });

  it("stays in stage at either end of a song opened from the Songs list, and asks for no gig", async () => {
    await openStage();
    key("ArrowLeft");
    expect(slide()).toHaveTextContent("[Verse 1]");
    key("ArrowRight");
    key("ArrowRight");
    expect(slide()).toHaveTextContent("[Chorus]");
    expect(mocked.getGig).not.toHaveBeenCalled();
  });

  it("stays in stage at the end of the gig's last song", async () => {
    serveGig(mocked);
    await openStage("/songs/sC?gig=g1");
    // The setlist has loaded once the song before this one is being fetched.
    await waitFor(() => expect(mocked.getSong).toHaveBeenCalledWith("s1"));
    key("ArrowRight");
    key("ArrowRight");
    expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    expect(slide()).toHaveTextContent("[Chorus]");
  });

  it("from a gig, runs on from the last slide into the next song and back to the previous song's last slide", async () => {
    serveGig(mocked);
    await openStage("/songs/s1?gig=g1");
    await waitFor(() => expect(mocked.getGig).toHaveBeenCalled());
    key("ArrowRight");
    await waitFor(() => {
      key("ArrowRight");
      expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    });
    expect(slide()).toHaveTextContent("[Verse 1]");
    await waitFor(() => {
      key("ArrowLeft");
      expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    });
    expect(slide()).toHaveTextContent("[Chorus]");
  });

  describe("once the setlist on this phone is old", () => {
    afterEach(() => vi.useRealTimers());

    it("still runs on into the next song while the setlist is fetched again", async () => {
      serveGig(mocked);
      await openStage("/songs/sA?gig=g1");
      await waitFor(() => expect(mocked.listSongs).toHaveBeenCalled());
      await act(() => new Promise((r) => setTimeout(r, 0)));
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
      mocked.getGig.mockReturnValue(new Promise(() => {}));
      await waitFor(() => {
        key("ArrowRight");
        expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
      });
      await waitFor(() => {
        key("ArrowRight");
        expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
      });
    });
  });

  it("starts on the first slide again when stage is reopened after coming back from the next song", async () => {
    serveGig(mocked);
    await openStage("/songs/sC?gig=g1");
    await waitFor(() => {
      key("ArrowLeft");
      expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    });
    expect(slide()).toHaveTextContent("[Chorus]");
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    expect(slide()).toHaveTextContent("[Verse 1]");
  });

  it("goes through a break in the setlist on the way to the next song, and back onto it", async () => {
    serveGig(mocked, {
      setlist: [
        { type: "song", songId: "sA" },
        { type: "song", songId: "s1" },
        { type: "break", id: "k", label: "Set 2" },
        { type: "song", songId: "sC" },
      ],
    });
    await openStage("/songs/s1?gig=g1");
    // Two parts and the break.
    await screen.findByText("1 / 3");
    key("ArrowRight");
    key("ArrowRight");
    expect(slide()).toHaveTextContent("Set 2");
    expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    key("ArrowRight");
    await screen.findByRole("heading", { name: "Song sC" });
    await waitFor(() => {
      key("ArrowLeft");
      expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    });
    await waitFor(() => expect(slide()).toHaveTextContent("Set 2"));
  });

  it("leaves the setlist note off stage", async () => {
    serveGig(mocked, {
      setlist: [
        { type: "song", songId: "sA" },
        { type: "song", songId: "s1", note: "Klarence count-in" },
        { type: "song", songId: "sC" },
      ],
    });
    renderPage("/songs/s1?gig=g1");
    // The song page itself still shows it.
    expect(await screen.findByRole("note")).toHaveTextContent("Klarence count-in");
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    await screen.findByTestId("stage-slide");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByTestId("stage")).not.toHaveTextContent("Klarence count-in");
  });

  it("from a gig with a setlist note, Next reaches slide 2 of a long verse", async () => {
    // The slide area is shorter while the header holds more than the title, as the setlist note once made it on slide 1
    // only. Slide 1 then held fewer lines, and turning to slide 2 re-cut the song and threw it back to slide 1.
    slideAreaIs(400, () => ((document.querySelector(".stage-header")?.childElementCount ?? 1) > 1 ? 200 : 300));
    const resized = fakeResizeObserver();
    serveGig(mocked, {
      setlist: [
        { type: "song", songId: "sA" },
        { type: "song", songId: "s1", note: "Klarence count-in" },
        { type: "song", songId: "sC" },
      ],
      content: longVerse(30),
    });
    await openStage("/songs/s1?gig=g1");
    resized();
    const first = slide().textContent;
    key("ArrowRight");
    resized();
    resized();
    expect(screen.getByText(/^2 \/ \d+$/)).toBeInTheDocument();
    expect(slide().textContent).not.toBe(first);
  });

  it("keeps the mode chosen in a gig apart from the song on its own", async () => {
    serveGig(mocked);
    await openStage("/songs/s1?gig=g1");
    press("Lyrics");
    cleanup();
    await openStage("/songs/s1?gig=g1");
    expect(pressed("Lyrics")).toBe("true");
    cleanup();
    await openStage("/songs/s1");
    expect(pressed("Both")).toBe("true");
  });
});

describe("SongPage redesign", () => {
  const summary = (id: string) =>
    id === "s1" ? { ...song, content: undefined } : { ...song, id, title: `Song ${id}`, bandKey: "E", originalKey: "E", content: undefined };
  beforeEach(() => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["sA", "s1", "sC"] });
    mocked.listSongs.mockResolvedValue([summary("sA"), summary("s1"), summary("sC")]);
    mocked.getSong.mockImplementation(async (id: string) =>
      id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}`, bandKey: "E", originalKey: "E" },
    );
  });

  it("has the songs around it among its tools when opened from a gig", async () => {
    renderPage("/songs/s1?gig=g1");
    const bar = await screen.findByRole("toolbar", { name: "Song tools" });
    expect(await within(within(bar).getByRole("navigation", { name: "Setlist" })).findAllByRole("link")).toHaveLength(2);
    expect(within(bar).getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: /^Speed 1$/ })).toBeInTheDocument();
    expect(await within(bar).findByRole("link", { name: "Previous song: Song sA" })).toHaveAttribute("href", "/songs/sA?gig=g1");
    const next = within(bar).getByRole("link", { name: /Next song/ });
    await waitFor(() => expect(next).toHaveTextContent("Song sC"));
    // The next song's key comes from the songs list, as its title does.
    await waitFor(() => expect(next).toHaveTextContent("Next song · E"));
    expect(next).toHaveAccessibleName("Next song: Song sC, in E");
  });

  it("has the same tools for a song on its own", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("navigation", { name: "Setlist" })).not.toBeInTheDocument();
    const tools = screen.getByRole("toolbar", { name: "Song tools" });
    expect(within(tools).getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: /^Speed 1$/ })).toBeInTheDocument();
  });

  it("shows where the song is in the gig, and a back link to the gig or to Songs", async () => {
    renderPage("/songs/s1?gig=g1");
    expect(await screen.findByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to gig" })).toHaveAttribute("href", "/gigs/g1");
    cleanup();
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.getByRole("link", { name: "All songs" })).toHaveAttribute("href", "/songs");
    expect(screen.queryByText(/ of \d/)).not.toBeInTheDocument();
  });

  it("says beside Transpose that it is for the whole band", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    const tools = screen.getByRole("toolbar", { name: "Song tools" });
    expect(within(tools).getByText("Changes the key for the whole band.")).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: "Transpose up" })).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: "Transpose down" })).toBeInTheDocument();
  });

  it("opens the Spotify player and reference videos in a Listen sheet that stays mounted when closed", async () => {
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: "4uLU6hMCjMI75M1A2tKUQC" });
    renderPage("/songs/s1");
    const listen = await screen.findByRole("button", { name: "Listen" });
    expect(listen).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog", { name: "Listen" })).toBeNull();
    fireEvent.click(listen);
    expect(listen).toHaveAttribute("aria-expanded", "true");
    const sheet = screen.getByRole("dialog", { name: "Listen" });
    expect(within(sheet).getByRole("heading", { name: "Original recording" })).toBeVisible();
    const player = within(sheet).getByTitle("Original recording on Spotify");
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(sheet).not.toBeVisible();
    // Still there, so a playing preview keeps playing.
    expect(player).toBeInTheDocument();
    fireEvent.click(listen);
    expect(screen.getByTitle("Original recording on Spotify")).toBe(player);
  });

  it("has no Listen button for a song with neither a Spotify track nor reference videos", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("button", { name: "Listen" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Listen" })).not.toBeInTheDocument();
  });
});

describe("SongPage moving through a gig, a song every few minutes", () => {
  afterEach(() => vi.useRealTimers());

  it("doesn't fetch the songs around it again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ids = ["sA", "s1", "sC"];
    mocked.getSong.mockImplementation(async (id: string) => ({ ...song, id, title: `Song ${id}` }));
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", setlist: ids.map((songId) => ({ type: "song", songId })), songIds: ids });
    mocked.listSongs.mockResolvedValue(ids.map((id) => ({ ...song, id, title: `Song ${id}` })));
    renderPage("/songs/sA?gig=g1");
    await waitFor(() => expect(peekSong("s1")).toBeDefined());
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await waitFor(() => expect(peekSong("sC")).toBeDefined());

    vi.setSystemTime(Date.now() + 5 * 60_000);
    mocked.getSong.mockClear();
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sC" });
    await waitFor(() => expect(mocked.getSong).toHaveBeenCalled());
    await act(async () => {});
    // Only the song being opened; the one just left (s1) is still here.
    expect(mocked.getSong.mock.calls.map(([id]) => id)).toEqual(["sC"]);
  });
});

describe("SongPage Listen sheet and the keyboard", () => {
  it("takes the focus, closes on Escape and gives the focus back to Listen", async () => {
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: "a".repeat(22) });
    renderPage();
    const listen = await screen.findByRole("button", { name: "Listen" });
    listen.focus();
    fireEvent.click(listen);
    const sheet = screen.getByRole("dialog", { name: "Listen" });
    expect(sheet).toHaveFocus();
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(sheet).not.toBeVisible();
    expect(listen).toHaveFocus();
  });
});

describe("SongPage next song's key, changed by a bandmate", () => {
  afterEach(() => vi.useRealTimers());

  it("shows the new key among the tools, and has the new copy ready to open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let nextSong = { ...song, id: "sC", title: "Song sC", bandKey: "G", originalKey: "G", updatedAt: "2026-12-01T00:00:00.000Z" };
    mocked.getSong.mockImplementation(async (id: string) => (id === "sC" ? nextSong : song));
    mocked.listSongs.mockImplementation(async () => [song, nextSong]);
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["s1", "sC"] });
    const first = renderPage("/songs/s1?gig=g1");
    expect(await screen.findByText(/^Next song · G/)).toBeInTheDocument();
    await waitFor(() => expect(peekSong("sC")).toBeDefined());
    first.unmount();

    nextSong = { ...nextSong, bandKey: "A", updatedAt: "2026-12-02T00:00:00.000Z" };
    vi.setSystemTime(Date.now() + 5 * 60_000);
    renderPage("/songs/s1?gig=g1");
    expect(await screen.findByText(/^Next song · A/)).toBeInTheDocument();
    await waitFor(() => expect(peekSong("sC")?.bandKey).toBe("A"));
  });
});

describe("SongPage coming back to a song", () => {
  it("shows it on the very first render, tall enough to scroll to where it was left, and doesn't scroll itself", async () => {
    await loadSong("s1");
    let first = "";
    function Probe() {
      useLayoutEffect(() => {
        first = document.body.textContent ?? "";
      }, []);
      return null;
    }
    openAt("/songs/s1", <Probe />);
    expect(first).toContain("[Intro]");
    await act(async () => {});
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
