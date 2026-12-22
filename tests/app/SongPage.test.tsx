import { useLayoutEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: {
      getSong: vi.fn(), updateSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn(), getTrack: vi.fn(), getTrackPart: vi.fn(),
    } };
});

// Picturing a screen and writing the PDF need a real browser: each page's "picture" here is the text drawn on it,
// each piece between bars ("| A | Hello |").
vi.mock("../../src/app/stagePdfFile", () => ({
  pictureOf: vi.fn(async (el: HTMLElement) => {
    const leaves = Array.from(el.querySelectorAll("*")).filter((e) => e.children.length === 0);
    return `| ${leaves.map((e) => e.textContent).join(" | ")} |`;
  }),
  savePdf: vi.fn(async () => {}),
  loadPdfTools: vi.fn(async () => []),
}));

import { api, ApiError } from "../../src/app/api";
import { savePdf } from "../../src/app/stagePdfFile";
import { NowPlayingProvider, useNowPlaying } from "../../src/app/components/NowPlaying";
import SongPage from "../../src/app/pages/SongPage";
import { clearSongCache, loadSong, peekSong } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";
import { CACHE_TTL_MS } from "../../src/app/cache";
import { fakeDarkMode } from "./darkMode";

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

function renderPage(path = "/songs/s1") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NowPlayingProvider>
        <Routes>
          <Route path="/songs/:id" element={<SongPage />} />
          <Route path="/songs/:id/edit" element={<div>edit page</div>} />
        </Routes>
      </NowPlayingProvider>
    </MemoryRouter>,
  );
}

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
    expect((await screen.findByText("No capo")).parentElement).toHaveTextContent("Key: A");
    const chords = Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    expect(chords).toEqual(["A", "D"]);
    expect(screen.getByText("No capo")).toBeInTheDocument();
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
    expect((await screen.findByText("No capo")).parentElement).toHaveTextContent("Key: A#");
    expect(chords()).toEqual(["A#", "D#"]);
    // In the main row: no need to open Transpose.
    const pill = screen.getByRole("button", { name: "Show flats" });
    expect(pill).toHaveTextContent("♯");
    fireEvent.click(pill);
    expect(chords()).toEqual(["Bb", "Eb"]);
    expect(document.querySelector(".transpose-key")).toHaveTextContent("Bb");
    expect(screen.getByText("No capo").parentElement).toHaveTextContent("Key: Bb");
    expect(screen.getByRole("button", { name: "Show sharps" })).toHaveTextContent("♭");
    expect(mocked.updateSong).not.toHaveBeenCalled();
    // Remembered on this phone for the next visit.
    view.unmount();
    clearSongCache();
    clearLists();
    renderPage();
    await screen.findByText("No capo");
    expect(chords()).toEqual(["Bb", "Eb"]);
  });

  it("shows a song in its original key as written until the spelling button is pressed", async () => {
    mocked.getSong.mockResolvedValue({ ...song, bandKey: "G", content: "[ch]G[/ch] [ch]Bb[/ch] [ch]Gb[/ch]" });
    const chords = () => Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    renderPage();
    await screen.findByText("No capo");
    expect(chords()).toEqual(["G", "Bb", "Gb"]);
    fireEvent.click(screen.getByRole("button", { name: "Show flats" }));
    expect(chords()).toEqual(["G", "Bb", "Gb"]);
    fireEvent.click(screen.getByRole("button", { name: "Show sharps" }));
    expect(chords()).toEqual(["G", "A#", "F#"]);
    expect(screen.getByRole("button", { name: "Show flats" })).toHaveTextContent("♯");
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
    const btn = await screen.findByRole("button", { name: /Speed: 1$/ });
    fireEvent.click(btn);
    expect(screen.getByRole("button", { name: "Speed: 1.5" })).toBeInTheDocument();
  });

  it("starts at the speed saved for this song on this device", async () => {
    localStorage.setItem("stereo-set:scroll-speed:s1", "2");
    renderPage();
    expect(await screen.findByRole("button", { name: "Speed: 2" })).toBeInTheDocument();
  });

  it("remembers a changed speed for the next visit", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Speed: 1" }));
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
    expect(await screen.findByRole("button", { name: "Speed: 3" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sC" });
    expect(screen.getByRole("button", { name: "Speed: 0.5" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sD" });
    expect(screen.getByRole("button", { name: "Speed: 1" })).toBeInTheDocument();
  });

  it("has a Stage toggle that adds the stage class, with an Exit stage button", async () => {
    renderPage();
    const stage = await screen.findByRole("button", { name: "Stage" });
    expect(stage).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Exit stage" })).not.toBeInTheDocument();
    fireEvent.click(stage);
    expect(document.body.classList.contains("stage")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    expect(document.body.classList.contains("stage")).toBe(false);
    expect(screen.queryByRole("button", { name: "Exit stage" })).not.toBeInTheDocument();
  });

  it("opens straight in stage mode when a gig's Stage mode button sent it, once", async () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/songs/s1", state: { openStage: true } }]}>
        <NowPlayingProvider>
          <Routes>
            <Route path="/songs/:id" element={<SongPage />} />
          </Routes>
        </NowPlayingProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("stage")).toHaveTextContent("Test Song"));
    expect(document.body.classList.contains("stage")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    // Left stage stays left: the request was forgotten once used.
    expect(await screen.findByRole("button", { name: "Stage" })).toHaveAttribute("aria-pressed", "false");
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
    expect(await screen.findByText("Key unknown \u2014 fix it in Edit")).toBeInTheDocument();
    const chords = Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent);
    expect(chords).toEqual(["G", "C"]);
  });

  it("shows a ? for the key, and the note, when the song has no key yet", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "", bandKey: "", trackId: "t1" });
    renderPage();
    expect((await screen.findByText("No capo")).parentElement).toHaveTextContent("Key: ?");
    expect(screen.getByText("Key unknown — fix it in Edit")).toBeInTheDocument();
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
    await screen.findByText("Key unknown \u2014 fix it in Edit");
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

    it("shows no note when the gig has none", async () => {
      renderPage("/songs/s1?gig=g1");
      await screen.findByRole("link", { name: /Next song/ });
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
    });

    it("prefetches the next and previous songs in the setlist", async () => {
      renderPage("/songs/s1?gig=g1");
      await screen.findByRole("link", { name: /Next song/ });
      await waitFor(() => expect(mocked.getSong).toHaveBeenCalledWith("sC"));
      expect(mocked.getSong).toHaveBeenCalledWith("sA");
    });

    it("opens the next song without a loading screen", async () => {
      renderPage("/songs/s1?gig=g1");
      const next = await screen.findByRole("link", { name: /Next song/ });
      await waitFor(() => expect(peekSong("sC")).toBeDefined());
      fireEvent.click(next);
      expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    });

    it("loads the setlist once while moving through the gig", async () => {
      renderPage("/songs/s1?gig=g1");
      fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
      await screen.findByRole("heading", { name: "Song sC" });
      expect(await screen.findByRole("link", { name: /Previous song/ })).toHaveAttribute("href", "/songs/s1?gig=g1");
      expect(mocked.getGig).toHaveBeenCalledTimes(1);
      expect(mocked.listSongs).toHaveBeenCalledTimes(1);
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
      expect(await screen.findByText("No capo")).toBeInTheDocument();
      expect(screen.getByText("No capo").parentElement).toHaveTextContent("Key: A#");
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

    describe("moving on once the setlist on this phone is old", () => {
      afterEach(() => vi.useRealTimers());
      // Opens sA, then lets the setlist on this phone go stale, as it does after a song or two at a gig.
      async function openFirstThenWait() {
        renderPage("/songs/sA?gig=g1");
        const next = await screen.findByRole("link", { name: /Next song/ });
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(Date.now() + CACHE_TTL_MS + 1);
        return next;
      }

      it("keeps the next song in the bar while the setlist is fetched again", async () => {
        const next = await openFirstThenWait();
        mocked.getGig.mockReturnValue(new Promise(() => {}));
        fireEvent.click(next);
        await screen.findByRole("heading", { name: "Test Song" });
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Next song/ })).toHaveAttribute("href", "/songs/sC?gig=g1");
      });

      it("keeps the next song in the bar when the setlist can't be fetched again", async () => {
        const next = await openFirstThenWait();
        mocked.getGig.mockRejectedValue(new ApiError(0, "Network error"));
        fireEvent.click(next);
        await screen.findByRole("heading", { name: "Test Song" });
        await waitFor(() => expect(mocked.getGig).toHaveBeenCalledTimes(2));
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Next song/ })).toHaveAttribute("href", "/songs/sC?gig=g1");
      });
    });

    describe("opened from a gig with no setlist on this phone yet", () => {
      const bar = () => screen.queryByRole("navigation", { name: "Setlist" });

      it("doesn't call the song the start or end of the set before the setlist arrives", async () => {
        mocked.getGig.mockReturnValue(new Promise(() => {}));
        renderPage("/songs/s1?gig=g1");
        await screen.findByRole("heading", { name: "Test Song" });
        expect(bar()).toBeInTheDocument();
        expect(screen.queryByText("Start of set")).not.toBeInTheDocument();
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
      });

      it("drops the bar when the setlist can't be loaded, leaving autoscroll on the toolbar", async () => {
        mocked.getGig.mockRejectedValue(new ApiError(0, "Network error"));
        renderPage("/songs/s1?gig=g1");
        await screen.findByRole("heading", { name: "Test Song" });
        await waitFor(() => expect(bar()).not.toBeInTheDocument());
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Autoscroll" })).toHaveTextContent("Autoscroll");
      });

      it("drops the bar for a song that isn't in the setlist", async () => {
        mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["sA", "sC"] });
        renderPage("/songs/s1?gig=g1");
        await waitFor(() => expect(mocked.listSongs).toHaveBeenCalled());
        await waitFor(() => expect(bar()).not.toBeInTheDocument());
        expect(screen.queryByText("End of set")).not.toBeInTheDocument();
      });
    });

    it("still shows the song if the gig cannot be loaded", async () => {
      mocked.getGig.mockRejectedValue(new ApiError(404, "Gig not found"));
      renderPage("/songs/s1?gig=g1");
      expect(await screen.findByText("[Intro]")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Next song/ })).not.toBeInTheDocument();
    });
  });

  describe("stage when a song in the gig can't load", () => {
    // s1, then sB (which fails or never arrives), then sC.
    beforeEach(() => {
      mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s1", "sB", "sC"] });
      mocked.listSongs.mockResolvedValue(
        ["s1", "sB", "sC"].map((id) => ({ ...song, id, title: id === "s1" ? song.title : `Song ${id}`, content: undefined })),
      );
    });
    afterEach(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    });

    /** Opens s1 from the gig in stage, then presses Next until the song after it is showing. */
    async function stageToSongB() {
      renderPage("/songs/s1?gig=g1");
      fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
      // The setlist has loaded once the song after this one is being fetched.
      await waitFor(() => expect(mocked.getSong).toHaveBeenCalledWith("sB"));
      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(await screen.findByRole("heading", { name: "Song sB" })).toBeInTheDocument();
    }

    it("shows the setlist's title and why, and the clicker still moves on and back", async () => {
      mocked.getSong.mockImplementation(async (id: string) => {
        if (id === "sB") throw new ApiError(500, "Server error");
        return id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` };
      });
      await stageToSongB();
      expect(screen.getByText("Song 2 of 3")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("Server error");
      expect(document.body.classList.contains("stage")).toBe(true);

      fireEvent.keyDown(window, { key: "PageDown" });
      expect(await screen.findByTestId("stage-slide")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();

      // Back from the first slide of sC lands on sB again (and asks for it again), then back to s1.
      mocked.getSong.mockClear();
      fireEvent.keyDown(window, { key: "PageUp" });
      expect(await screen.findByText("Song 2 of 3")).toBeInTheDocument();
      await waitFor(() => expect(mocked.getSong).toHaveBeenCalledWith("sB"));
      fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(await screen.findByRole("heading", { name: "Test Song" })).toBeInTheDocument();
      expect(screen.getByTestId("stage-slide")).toBeInTheDocument();
    });

    it("shows the breaks after a song that didn't load before moving on, and back again", async () => {
      mocked.getGig.mockResolvedValue({
        id: "g1",
        name: "Show",
        date: "2026-12-20",
        songIds: ["s1", "sB", "sC"],
        setlist: [
          { type: "song", songId: "s1" },
          { type: "song", songId: "sB" },
          { type: "break", id: "k", label: "Set 2" },
          { type: "song", songId: "sC" },
        ],
      });
      mocked.getSong.mockImplementation(async (id: string) => {
        if (id === "sB") throw new ApiError(500, "Server error");
        return id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` };
      });
      await stageToSongB();
      await screen.findByRole("alert");

      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(await screen.findByText("Set 2")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Song sB" })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(await screen.findByRole("heading", { name: "Song sC" })).toBeInTheDocument();

      // Back from sC lands on the break (the last screen of sB), then on sB's own screen.
      fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(await screen.findByText("Set 2")).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(await screen.findByRole("alert")).toHaveTextContent("Server error");
    });

    it("uses the colours picked for stage", async () => {
      localStorage.setItem(
        "stereo-set:stage-colours",
        JSON.stringify({ background: "white", white: { lyrics: "#00a2e8", chords: "#ff9500" }, black: { lyrics: null, chords: null } }),
      );
      try {
        mocked.getSong.mockImplementation(async (id: string) => {
          if (id === "sB") throw new ApiError(500, "Server error");
          return id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` };
        });
        await stageToSongB();
        await screen.findByRole("alert");
        const stage = screen.getByTestId("stage");
        expect(stage.style.getPropertyValue("--stage-lyrics")).toBe("#00a2e8");
        expect(stage.style.getPropertyValue("--stage-chords")).toBe("#ff9500");
      } finally {
        localStorage.removeItem("stereo-set:stage-colours");
      }
    });

    it("says the song isn't available offline", async () => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      mocked.getSong.mockImplementation(async (id: string) => {
        if (id === "sB") throw new TypeError("Failed to fetch");
        return id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` };
      });
      await stageToSongB();
      expect(await screen.findByRole("alert")).toHaveTextContent("Not available offline");
    });

    it("moves on with the clicker while the song is still loading", async () => {
      mocked.getSong.mockImplementation((id: string) =>
        id === "sB" ? new Promise(() => {}) : Promise.resolve(id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` }),
      );
      await stageToSongB();
      expect(screen.getByText("Loading...")).toBeInTheDocument();
      fireEvent.keyDown(window, { key: " " });
      expect(await screen.findByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    });

    it("a tap on the right third moves on, on the left third goes back, and Escape leaves stage", async () => {
      mocked.getSong.mockImplementation(async (id: string) => {
        if (id === "sB") throw new ApiError(500, "Server error");
        return id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` };
      });
      await stageToSongB();
      await screen.findByRole("alert");
      fireEvent.click(screen.getByTestId("stage"), { clientX: window.innerWidth - 10 });
      expect(await screen.findByRole("heading", { name: "Song sC" })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "ArrowLeft" });
      await screen.findByRole("alert");
      fireEvent.click(screen.getByTestId("stage"), { clientX: 10 });
      expect(await screen.findByRole("heading", { name: "Test Song" })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "ArrowRight" });
      await screen.findByRole("alert");
      fireEvent.keyDown(window, { key: "Escape" });
      expect(document.body.classList.contains("stage")).toBe(false);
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
    const playButton = await screen.findByRole("button", { name: "Play" });
    expect(document.querySelector("audio")).toBeNull();
    fireEvent.click(playButton);
    // It plays here, in the same card as Now playing, but not as the floating Now playing.
    const player = await screen.findByRole("region", { name: "Recording" });
    expect(player).toHaveClass("audio-card");
    expect(player.querySelector("audio")).toHaveAttribute("src", "/api/tracks/t1/audio");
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
    render(
      <MemoryRouter initialEntries={["/songs/s1"]}>
        <NowPlayingProvider>
          <StartElsewhere />
          <Routes>
            <Route path="/songs/:id" element={<SongPage />} />
          </Routes>
        </NowPlayingProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "start other" }));
    expect(await screen.findByRole("region", { name: "Now playing" })).toHaveTextContent("Other Demo");
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await screen.findByRole("region", { name: "Recording" });
    expect(screen.queryByRole("region", { name: "Now playing" })).not.toBeInTheDocument();
    expect(document.querySelectorAll("audio")).toHaveLength(1);
  });

  it("going on stage stops the song", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await screen.findByRole("region", { name: "Recording" });
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    expect(screen.queryByRole("region", { name: "Recording" })).not.toBeInTheDocument();
    expect(document.querySelector("audio")).toBeNull();
  });

  it("has no player for a regular song", async () => {
    renderPage();
    await screen.findByText("Test Song");
    expect(screen.queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
  });

  it("keeps the chord sheet when the recording can't load", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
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
    expect(await screen.findByText("No lyrics or chords yet — tap Edit to add them.")).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: "Chords: on" }));
    expect(document.querySelectorAll(".chord")).toHaveLength(0);
    expect(sheetText()).toEqual(["[Verse 1]", "la la", "lo lo", "", "[Instrumental]"]);
    expect(screen.getByRole("button", { name: "Chords: off" })).toHaveAttribute("aria-pressed", "true");
  });

  it("brings the chords back in the current band key", async () => {
    mocked.updateSong.mockResolvedValue({ ...song, bandKey: "Bb" });
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Chords: on" }));
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Chords: off" }));
    await waitFor(() =>
      expect(Array.from(document.querySelectorAll(".chord")).map((c) => c.textContent)).toEqual(["A#", "D#"]),
    );
  });

  it("remembers the choice on this device for every song", async () => {
    const first = renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(screen.getByRole("button", { name: "Chords: on" }));
    first.unmount();
    clearSongCache();
    clearLists();
    mocked.getSong.mockResolvedValue({ ...song, id: "s2" });
    renderPage("/songs/s2");
    expect(await screen.findByRole("button", { name: "Chords: off" })).toBeInTheDocument();
    expect(document.querySelectorAll(".chord")).toHaveLength(0);
  });

  it("still shows the empty-song hint with chords off", async () => {
    localStorage.setItem("stereo-set:show-chords", "off");
    mocked.getSong.mockResolvedValue({ ...song, content: "" });
    renderPage();
    expect(await screen.findByText("No lyrics or chords yet — tap Edit to add them.")).toBeInTheDocument();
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
    fireEvent.click(within(editor()).getByRole("button", { name: "Keep editing" }));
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
    expect(pill()).toHaveTextContent("Metronome · 96");
  });

  it("shows a live dot while it plays on this phone", async () => {
    /** Just enough of an AudioContext for the metronome to start. */
    class QuietAudioContext {
      currentTime = 0;
      sampleRate = 48000;
      destination = {};
      resume = async () => {};
      suspend = async () => {};
      close = async () => {};
      createBuffer(_c: number, length: number) {
        const data = new Float32Array(length);
        return { length, getChannelData: () => data };
      }
      createBufferSource() {
        return { connect: (n: unknown) => n, start: () => {}, stop: () => {} };
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = QuietAudioContext;
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(pill());
    expect(pill().querySelector(".live-dot")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(pill().querySelector(".live-dot")).not.toBeNull());
    expect(pill()).toHaveAccessibleName("Metronome (playing)");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(pill().querySelector(".live-dot")).toBeNull());
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  });

  it("opens and closes the metronome panel", async () => {
    renderPage();
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("region", { name: "Metronome" })).toBeNull();
    fireEvent.click(pill());
    expect(pill()).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByRole("button", { name: "Start" })).toBeInTheDocument();
    fireEvent.click(pill());
    expect(screen.queryByRole("region", { name: "Metronome" })).toBeNull();
  });

  it("still says the key is unknown after a failed tempo save", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "H", bandKey: "H" });
    mocked.updateSong.mockRejectedValue(new ApiError(500, "The server is down."));
    renderPage();
    await screen.findByText("Key unknown — fix it in Edit");
    fireEvent.click(pill());
    fireEvent.click(screen.getByRole("button", { name: "Faster" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    expect(await screen.findByText("The server is down.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain("Key unknown — fix it in Edit");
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
    expect(pill()).toHaveTextContent("Metronome · 88");
    expect(peekSong("s1")).toEqual(theirs);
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
    await waitFor(() => expect(pill()).toHaveTextContent("Metronome · 121"));
    expect(peekSong("s1")?.bpm).toBe(121);
  });
});

describe("SongPage original recording", () => {
  const ID = "4uLU6hMCjMI75M1A2tKUQC";
  const player = () => screen.queryByTitle("Original recording on Spotify");
  const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

  const realUserAgent = navigator.userAgent;
  const realMatchMedia = window.matchMedia;
  const CHROME =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const SAFARI =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
  const ANDROID =
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
  const setDevice = (touch: boolean, userAgent: string) => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => userAgent });
    window.matchMedia = ((query: string) =>
      ({ matches: query === "(pointer: coarse)" && touch, media: query }) as MediaQueryList) as typeof window.matchMedia;
  };

  afterEach(() => {
    setOnline(true);
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => realUserAgent });
    window.matchMedia = realMatchMedia;
  });

  it("on a phone, sends the listener to the Spotify app for the full song", async () => {
    setDevice(true, ANDROID);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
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
    await screen.findByTitle("Original recording on Spotify");
    fireEvent.click(screen.getByRole("link", { name: "Log in to Spotify to hear the full song" }));
    expect(screen.getByRole("button", { name: "Logged in? Reload the player" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sC" });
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
    const frame = await screen.findByTitle("Original recording on Spotify");
    const play = screen.getByRole("button", { name: "Play" });
    expect(play.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(frame.compareDocumentPosition(screen.getByText("la la")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says it needs internet while offline, and shows the player once back online", async () => {
    setOnline(false);
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: ID });
    renderPage();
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
  const bar = () => screen.getByRole("button", { name: /^[▶▾] Reference video/ });

  it("starts as a closed bar that opens YouTube's player on the first video", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live, lesson] });
    renderPage();
    await screen.findByText("Test Song");
    expect(player()).toBeNull();
    expect(bar()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(bar());
    expect(bar()).toHaveAttribute("aria-expanded", "true");
    expect(player()!.src).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0");
  });

  it("switches videos with chips named by title, numbering a video with no title", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live, lesson] });
    renderPage();
    await screen.findByText("Test Song");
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
    await screen.findByText("Test Song");
    fireEvent.click(bar());
    expect(player()).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Live 1986" })).not.toBeInTheDocument();
  });

  it("always offers Watch on YouTube for the video showing, at its start time, in a new tab", async () => {
    mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live, lesson] });
    renderPage();
    await screen.findByText("Test Song");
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
    expect(screen.queryByRole("button", { name: /^[▶▾] Reference video/ })).not.toBeInTheDocument();
    cleanup();
    clearSongCache();
    clearLists();
    mocked.getSong.mockResolvedValue({ ...song });
    renderPage();
    await screen.findByText("Test Song");
    expect(screen.queryByRole("button", { name: /^[▶▾] Reference video/ })).not.toBeInTheDocument();
  });

  it("says it needs internet while offline, the same as the original recording", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    try {
      mocked.getSong.mockResolvedValue({ ...song, referenceVideos: [live] });
      renderPage();
      expect(await screen.findByText("Reference video: needs internet.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^[▶▾] Reference video/ })).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    }
  });

  it("hides both players in stage mode, and brings them back after", async () => {
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: "4uLU6hMCjMI75M1A2tKUQC", referenceVideos: [live] });
    renderPage();
    await screen.findByTitle("Original recording on Spotify");
    fireEvent.click(bar());
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    expect(screen.queryByTitle("Original recording on Spotify")).toBeNull();
    expect(player()).toBeNull();
    expect(screen.queryByRole("button", { name: /^[▶▾] Reference video/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    expect(screen.getByTitle("Original recording on Spotify")).toBeInTheDocument();
    expect(bar()).toBeInTheDocument();
  });
});

describe("SongPage coming back to it", () => {
  afterEach(() => vi.useRealTimers());

  it("after 60 seconds, shows the song at once and then the copy the server has now", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = renderPage();
    await screen.findByText("No capo");
    first.unmount();

    vi.setSystemTime(Date.now() + 60_001);
    mocked.getSong.mockResolvedValue({ ...song, title: "Renamed Song", updatedAt: "y" });
    renderPage();
    expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Renamed Song" })).toBeInTheDocument();
    expect(mocked.getSong).toHaveBeenCalledTimes(2);
  });

  it("keeps showing the song, without an error, when the refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = renderPage();
    await screen.findByText("No capo");
    first.unmount();

    vi.setSystemTime(Date.now() + 60_001);
    mocked.getSong.mockRejectedValue(new ApiError(0, "offline"));
    renderPage();
    await waitFor(() => expect(mocked.getSong).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    expect(screen.queryByText("offline")).not.toBeInTheDocument();
  });
});

describe("SongPage stage", () => {
  const twoParts = "[Verse 1]\n[ch]G[/ch]\nHello\n\n[Chorus]\n[ch]C[/ch]\nSing it";
  const summary = (id: string) => ({ ...song, id, content: undefined });
  const key = (k: string) => fireEvent.keyDown(window, { key: k });
  const slide = () => screen.getByTestId("stage-slide");

  async function openStage(path = "/songs/s1") {
    renderPage(path);
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    return screen.findByTestId("stage-slide");
  }

  /** A gig of sA, s1 then sC, each song with two parts; `setlist` overrides the plain order. */
  function gig(setlist?: unknown[]) {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["sA", "s1", "sC"], setlist });
    mocked.listSongs.mockResolvedValue([summary("sA"), summary("s1"), summary("sC")]);
    mocked.getSong.mockImplementation(async (id: string) => ({
      ...song,
      id,
      title: id === "s1" ? "Test Song" : `Song ${id}`,
      content: twoParts,
    }));
  }

  beforeEach(() => {
    mocked.getSong.mockResolvedValue({ ...song, content: twoParts });
  });

  it("shows the song one part at a time, with the title, in the band key", async () => {
    await openStage();
    expect(slide()).toHaveTextContent("[Verse 1]");
    expect(slide()).toHaveTextContent("Hello");
    expect(slide()).not.toHaveTextContent("Sing it");
    expect(screen.getByRole("heading", { name: "Test Song" })).toBeInTheDocument();
    // G in the original key, A in the band key; the key itself is never shown.
    expect(Array.from(slide().querySelectorAll(".stage-chord")).map((c) => c.textContent)).toEqual(["A"]);
    expect(screen.queryByText(/Key:/)).not.toBeInTheDocument();
  });

  it("moves between slides with the arrow keys, Space and Page Down/Up, staying put at either end", async () => {
    await openStage();
    key("ArrowRight");
    expect(slide()).toHaveTextContent("[Chorus]");
    expect(slide()).toHaveTextContent("D");
    key("ArrowRight");
    expect(slide()).toHaveTextContent("[Chorus]");
    key("ArrowLeft");
    expect(slide()).toHaveTextContent("[Verse 1]");
    key("ArrowLeft");
    expect(slide()).toHaveTextContent("[Verse 1]");
    key(" ");
    expect(slide()).toHaveTextContent("[Chorus]");
    key("PageUp");
    expect(slide()).toHaveTextContent("[Verse 1]");
    key("PageDown");
    expect(slide()).toHaveTextContent("[Chorus]");
  });

  it("goes forward with a tap on the right third and back on the left third", async () => {
    await openStage();
    const stage = screen.getByTestId("stage");
    fireEvent.click(stage, { clientX: window.innerWidth - 10 });
    expect(slide()).toHaveTextContent("[Chorus]");
    fireEvent.click(stage, { clientX: 10 });
    expect(slide()).toHaveTextContent("[Verse 1]");
  });

  it("goes forward with a swipe left and back with a swipe right", async () => {
    await openStage();
    const stage = screen.getByTestId("stage");
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 180, clientY: 105 }] });
    expect(slide()).toHaveTextContent("[Chorus]");
    fireEvent.touchStart(stage, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 220, clientY: 100 }] });
    expect(slide()).toHaveTextContent("[Verse 1]");
  });

  it("leaves stage with Escape", async () => {
    await openStage();
    key("Escape");
    expect(screen.queryByTestId("stage")).not.toBeInTheDocument();
    expect(document.body.classList.contains("stage")).toBe(false);
    expect(screen.getByRole("button", { name: "Stage" })).toBeInTheDocument();
  });

  it("from a gig, runs on from the last slide into the next song and back to the previous song's last slide", async () => {
    gig();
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
      gig();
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
    gig();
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

  it("stays on the last slide of the gig's last song", async () => {
    gig();
    await openStage("/songs/sC?gig=g1");
    await waitFor(() => expect(mocked.getGig).toHaveBeenCalled());
    key("ArrowRight");
    key("ArrowRight");
    key("ArrowRight");
    expect(screen.getByRole("heading", { name: "Song sC" })).toBeInTheDocument();
    expect(slide()).toHaveTextContent("[Chorus]");
  });

  it("shows a break in the setlist as a slide of its own between the songs", async () => {
    gig([
      { type: "song", songId: "sA" },
      { type: "song", songId: "s1" },
      { type: "break", id: "k", label: "Set 2" },
      { type: "song", songId: "sC" },
    ]);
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
    gig([
      { type: "song", songId: "sA" },
      { type: "song", songId: "s1", note: "Klarence count-in" },
      { type: "song", songId: "sC" },
    ]);
    renderPage("/songs/s1?gig=g1");
    // The song page itself still shows it.
    expect(await screen.findByRole("note")).toHaveTextContent("Klarence count-in");
    fireEvent.click(screen.getByRole("button", { name: "Stage" }));
    await screen.findByTestId("stage-slide");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByTestId("stage")).not.toHaveTextContent("Klarence count-in");
  });

  it("from a gig with a setlist note, Next reaches slide 2 of a long verse", async () => {
    // jsdom lays nothing out: the slide area is shorter while the header holds more than the title, as the setlist
    // note once made it on slide 1 only. Slide 1 then held fewer lines, and turning to slide 2 re-cut the song and
    // threw it back to slide 1.
    const header = () => document.querySelector(".stage-header");
    const spies = [
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("stage-body") ? 400 : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
        if (!this.classList.contains("stage-body")) return 0;
        return (header()?.childElementCount ?? 1) > 1 ? 200 : 300;
      }),
    ];
    const observers: { cb: ResizeObserverCallback; ro: ResizeObserver }[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observers.push({ cb, ro: this as unknown as ResizeObserver });
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const resized = () => act(() => observers.forEach(({ cb, ro }) => cb([], ro)));
    try {
      const verse = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join("\n");
      gig([
        { type: "song", songId: "sA" },
        { type: "song", songId: "s1", note: "Klarence count-in" },
        { type: "song", songId: "sC" },
      ]);
      mocked.getSong.mockImplementation(async (id: string) => ({
        ...song,
        id,
        title: id === "s1" ? "Test Song" : `Song ${id}`,
        content: `[Verse 1]\n${verse}`,
      }));
      await openStage("/songs/s1?gig=g1");
      resized();
      const first = slide().textContent;
      key("ArrowRight");
      resized();
      resized();
      expect(screen.getByText(/^2 \/ \d+$/)).toBeInTheDocument();
      expect(slide().textContent).not.toBe(first);
    } finally {
      spies.forEach((s) => s.mockRestore());
      vi.unstubAllGlobals();
    }
  });

  it("opened from the Songs list, stops at the end of the song", async () => {
    await openStage();
    key("ArrowRight");
    key("ArrowRight");
    expect(slide()).toHaveTextContent("[Chorus]");
    expect(mocked.getGig).not.toHaveBeenCalled();
  });

  describe("stage notes", () => {
    const notesButton = () => screen.getByRole("button", { name: "Notes" });
    const noteBox = () => screen.getByRole("textbox", { name: "Note" });
    const notesShown = () => Array.from(slide().querySelectorAll(".stage-note")).map((n) => n.textContent?.trim());
    const tapLine = (words: string) => fireEvent.click(within(slide()).getByText(words));

    async function writeNote(words: string, text: string) {
      tapLine(words);
      fireEvent.change(noteBox(), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
    }

    it("with Notes on, a tap on a line writes a note at its end, kept for the song on this device", async () => {
      await openStage();
      fireEvent.click(notesButton());
      expect(notesButton()).toHaveAttribute("aria-pressed", "true");
      await writeNote("Hello", "softer");
      expect(notesShown()).toEqual(["softer"]);
      expect(screen.queryByRole("textbox", { name: "Note" })).not.toBeInTheDocument();
      cleanup();
      await openStage();
      expect(notesShown()).toEqual(["softer"]);
    });

    it("turns Notes off once a note is done, so the next tap turns the slide", async () => {
      await openStage();
      fireEvent.click(notesButton());
      await writeNote("Hello", "softer");
      expect(notesButton()).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(screen.getByTestId("stage"), { clientX: window.innerWidth - 10 });
      expect(slide()).toHaveTextContent("[Chorus]");
    });

    it("finishes a note with Enter the same way", async () => {
      await openStage();
      fireEvent.click(notesButton());
      tapLine("Hello");
      fireEvent.change(noteBox(), { target: { value: "softer" } });
      fireEvent.keyDown(noteBox(), { key: "Enter" });
      expect(notesShown()).toEqual(["softer"]);
      expect(notesButton()).toHaveAttribute("aria-pressed", "false");
    });

    it("doesn't turn the slide on a tap while Notes is on; the clicker still does", async () => {
      await openStage();
      fireEvent.click(notesButton());
      fireEvent.click(screen.getByTestId("stage"), { clientX: window.innerWidth - 10 });
      expect(slide()).toHaveTextContent("[Verse 1]");
      key("ArrowRight");
      expect(slide()).toHaveTextContent("[Chorus]");
      fireEvent.click(notesButton());
      fireEvent.click(screen.getByTestId("stage"), { clientX: 10 });
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("opens a line's note on a tap on the line or the note, and Delete takes it off", async () => {
      await openStage();
      fireEvent.click(notesButton());
      await writeNote("Hello", "softer");
      fireEvent.click(notesButton());
      tapLine("Hello");
      expect(noteBox()).toHaveValue("softer");
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      fireEvent.click(notesButton());
      fireEvent.click(within(slide()).getByText("softer"));
      expect(noteBox()).toHaveValue("softer");
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(notesShown()).toEqual([]);
      expect(notesButton()).toHaveAttribute("aria-pressed", "false");
    });

    it("in Lyrics, a tap on a lyric showing its chord line's note starts the lyric's own note", async () => {
      await openStage();
      fireEvent.click(notesButton());
      await writeNote("A", "build"); // the chord line: G in the band key A
      fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
      expect(notesShown()).toEqual(["build"]);
      fireEvent.click(notesButton());
      tapLine("Hello");
      expect(noteBox()).toHaveValue("");
      fireEvent.change(noteBox(), { target: { value: "softer" } });
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(notesShown()).toEqual(["build", "softer"]);
      // The chord line's note still opens with a tap on the note itself.
      fireEvent.click(notesButton());
      fireEvent.click(within(slide()).getByText("build"));
      expect(noteBox()).toHaveValue("build");
    });

    it("moves the lines clear of the controls while Notes is on, so the bottom ones can be tapped too", async () => {
      const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, width: 400 }) as DOMRect;
      let controlsTop = 650;
      const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("stage-view")) return rect(0, 800);
        if (this.classList.contains("stage-controls")) return rect(controlsTop, 792);
        return rect(0, 0);
      });
      try {
        await openStage();
        const body = document.querySelector<HTMLElement>(".stage-body")!;
        expect(body.style.marginBottom).toBe("");
        fireEvent.click(notesButton());
        expect(body.style.marginBottom).toBe("150px");
        fireEvent.click(notesButton());
        expect(body.style.marginBottom).toBe("");
        // On a very low screen the lines keep some room, whatever the controls take.
        controlsTop = 100;
        fireEvent.click(notesButton());
        expect(body.style.marginBottom).toBe("480px");
      } finally {
        spy.mockRestore();
      }
    });

    it("comes back to the same slide after Notes is turned on and off, though the song is cut again each time", async () => {
      // The slide area is lower while Notes is on: the lines make room for the controls.
      const writing = () => document.querySelector(".stage-writing-notes") !== null;
      const size = (name: "clientWidth" | "clientHeight", px: () => number) =>
        vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
          return this.classList.contains("stage-body") ? px() : 0;
        });
      const spies = [size("clientWidth", () => 400), size("clientHeight", () => (writing() ? 210 : 330))];
      const resize = new Set<() => void>();
      vi.stubGlobal("ResizeObserver", class {
        constructor(cb: () => void) {
          resize.add(cb);
        }
        observe() {}
        disconnect() {}
      });
      const toggle = () => {
        fireEvent.click(notesButton());
        act(() => resize.forEach((cb) => cb()));
      };
      try {
        const verse = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join("\n");
        mocked.getSong.mockResolvedValue({ ...song, content: `[Verse 1]\n${verse}` });
        await openStage();
        act(() => resize.forEach((cb) => cb()));
        for (let turn = 0; turn < 3; turn++) {
          const before = slide().textContent;
          toggle();
          expect(slide().textContent).not.toBe(before);
          toggle();
          expect(slide().textContent).toBe(before);
          key("ArrowRight");
          expect(slide().textContent).not.toBe(before);
        }
      } finally {
        spies.forEach((s) => s.mockRestore());
        vi.unstubAllGlobals();
      }
    });

    it("throws a note away when it's left empty", async () => {
      await openStage();
      fireEvent.click(notesButton());
      tapLine("Hello");
      tapLine("[Verse 1]");
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(notesShown()).toEqual([]);
      expect(localStorage.getItem("stereo-set:stage-notes:s1")).toBe("[]");
    });
  });

  describe("toolbar", () => {
    const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    const chordsShown = () => slide().querySelectorAll(".stage-chord").length;

    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it("shows lyrics only or chords only, starting at both", async () => {
      await openStage();
      expect(pressed("Both")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
      expect(chordsShown()).toBe(0);
      expect(slide()).toHaveTextContent("Hello");
      fireEvent.click(screen.getByRole("button", { name: "Chords" }));
      expect(chordsShown()).toBe(1);
      expect(slide()).not.toHaveTextContent("Hello");
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("remembers the mode for the song in this gig only, apart from the song on its own", async () => {
      gig();
      await openStage("/songs/s1?gig=g1");
      fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
      cleanup();
      await openStage("/songs/s1?gig=g1");
      expect(pressed("Lyrics")).toBe("true");
      cleanup();
      await openStage("/songs/s1");
      expect(pressed("Both")).toBe("true");
    });

    it("puts the slide in two columns, taking in the next part, remembered for the song", async () => {
      await openStage();
      expect(pressed("1 column")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "2 columns" }));
      expect(slide().querySelectorAll(".stage-column")).toHaveLength(2);
      expect(slide()).toHaveTextContent("Sing it");
      expect(screen.getByText("1 / 1")).toBeInTheDocument();
      cleanup();
      await openStage();
      expect(pressed("2 columns")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "1 column" }));
      expect(screen.getByText("1 / 2")).toBeInTheDocument();
    });

    describe("colours", () => {
      const realMatchMedia = window.matchMedia;
      afterEach(() => {
        window.matchMedia = realMatchMedia;
      });
      const stage = () => screen.getByTestId("stage");
      const lyricsColour = () => stage().style.getPropertyValue("--stage-lyrics");
      const chordsColour = () => stage().style.getPropertyValue("--stage-chords");
      const onBlack = () => stage().classList.contains("stage-on-black");
      const openColours = () => fireEvent.click(screen.getByRole("button", { name: "Colours" }));
      const swatch = (group: "Lyrics colour" | "Chords colour", name: string) =>
        fireEvent.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name }));
      const background = (name: "Auto" | "White" | "Black") =>
        fireEvent.click(within(screen.getByRole("group", { name: "Background" })).getByRole("button", { name }));

      it("changes the lyric and chord colours with one tap, for every song on this device, and Automatic undoes it", async () => {
        fakeDarkMode(false);
        await openStage();
        openColours();
        swatch("Lyrics colour", "Yellow");
        swatch("Chords colour", "Blue");
        expect(lyricsColour()).toBe("#fff200");
        expect(chordsColour()).toBe("#00a2e8");
        cleanup();
        await openStage();
        expect(lyricsColour()).toBe("#fff200");
        openColours();
        fireEvent.click(screen.getByRole("button", { name: "Automatic" }));
        expect(lyricsColour()).toBe("");
        expect(chordsColour()).toBe("");
      });

      it("on Auto follows the phone going dark while open, and a colour picked by day doesn't follow it", async () => {
        const phone = fakeDarkMode(false);
        await openStage();
        expect(onBlack()).toBe(false);
        openColours();
        expect(screen.getByRole("button", { name: "Auto" })).toHaveAttribute("aria-pressed", "true");
        swatch("Lyrics colour", "Black");
        expect(lyricsColour()).toBe("#000000");
        act(() => phone.set(true));
        expect(onBlack()).toBe(true);
        expect(lyricsColour()).toBe("");
        act(() => phone.set(false));
        expect(onBlack()).toBe(false);
        expect(lyricsColour()).toBe("#000000");
      });

      it("keeps the colours for white and for black apart, and Automatic clears only the background showing", async () => {
        const phone = fakeDarkMode(false);
        await openStage();
        openColours();
        swatch("Lyrics colour", "Blue");
        act(() => phone.set(true));
        swatch("Lyrics colour", "Yellow");
        expect(lyricsColour()).toBe("#fff200");
        expect(within(screen.getByRole("group", { name: "Lyrics colour" })).getByRole("button", { name: "Yellow" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        fireEvent.click(screen.getByRole("button", { name: "Automatic" }));
        expect(lyricsColour()).toBe("");
        act(() => phone.set(false));
        expect(lyricsColour()).toBe("#00a2e8");
      });

      it("never flips a White or Black background with the phone, remembered on this device", async () => {
        const phone = fakeDarkMode(false);
        await openStage();
        openColours();
        background("Black");
        expect(onBlack()).toBe(true);
        swatch("Lyrics colour", "Yellow");
        act(() => phone.set(true));
        act(() => phone.set(false));
        expect(onBlack()).toBe(true);
        expect(lyricsColour()).toBe("#fff200");
        cleanup();
        await openStage();
        expect(onBlack()).toBe(true);
        openColours();
        background("White");
        act(() => phone.set(true));
        expect(onBlack()).toBe(false);
        expect(lyricsColour()).toBe("");
      });

      it("opens with automatic colours when this device kept colours from before they were per background", async () => {
        fakeDarkMode(true);
        localStorage.setItem("stereo-set:stage-colours", JSON.stringify({ lyrics: "#000000", chords: "#00a2e8" }));
        await openStage();
        expect(onBlack()).toBe(true);
        expect(lyricsColour()).toBe("");
        expect(chordsColour()).toBe("");
      });
    });

    it("closes an open panel with a press outside it, without turning the slide", async () => {
      await openStage();
      const stage = screen.getByTestId("stage");
      fireEvent.click(screen.getByRole("button", { name: "Colours" }));
      fireEvent.pointerDown(within(screen.getByRole("group", { name: "Lyrics colour" })).getByRole("button", { name: "Yellow" }));
      expect(screen.getByRole("group", { name: "Lyrics colour" })).toBeInTheDocument();
      fireEvent.pointerDown(stage, { clientX: window.innerWidth - 10 });
      fireEvent.click(stage, { clientX: window.innerWidth - 10 });
      expect(screen.queryByRole("group", { name: "Lyrics colour" })).not.toBeInTheDocument();
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("fits the text to the screen until A+ or A− picks a size, and Fit goes back to fitting", async () => {
      await openStage();
      const fit = () => screen.getByRole("button", { name: "Fit text to the screen" });
      const size = () => parseFloat(slide().style.fontSize);
      expect(fit()).toHaveAttribute("aria-pressed", "true");
      const fitted = size();
      fireEvent.click(screen.getByRole("button", { name: "Bigger text" }));
      expect(fit()).toHaveAttribute("aria-pressed", "false");
      expect(size()).toBeGreaterThan(fitted);
      fireEvent.click(fit());
      expect(fit()).toHaveAttribute("aria-pressed", "true");
      expect(size()).toBe(fitted);
    });

    it("stays on the lines showing when a bigger size cuts the song into more slides", async () => {
      // jsdom lays nothing out: give the slide area a size, so the size changes how many lines a slide holds.
      const size = (name: "clientWidth" | "clientHeight", px: number) =>
        vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
          return this.classList.contains("stage-body") ? px : 0;
        });
      const spies = [size("clientWidth", 400), size("clientHeight", 300)];
      try {
        mocked.getSong.mockResolvedValue({ ...song, content: "[Verse 1]\nA\nB\nC\nD\n[Chorus]\nE\nF" });
        await openStage();
        expect(screen.getByText("1 / 2")).toBeInTheDocument();
        key("ArrowRight");
        expect(slide()).toHaveTextContent("E");
        const bigger = screen.getByRole("button", { name: "Bigger text" });
        while (!bigger.hasAttribute("disabled")) fireEvent.click(bigger);
        // Now each slide holds the label and one line: the chorus's first line is the fifth slide of six.
        expect(screen.getByText("5 / 6")).toBeInTheDocument();
        expect(slide()).toHaveTextContent("[Chorus]");
        expect(slide()).toHaveTextContent("E");
      } finally {
        spies.forEach((s) => s.mockRestore());
      }
    });

    describe("switching mode mid-song", () => {
      // Five parts of six chord+lyric pairs: "Verse 2" has the lyrics "Verse 2 l1".."Verse 2 l6" under chords "Ec1".."Ec6".
      const PARTS = ["Verse 1", "Chorus", "Verse 2", "Bridge", "Outro"];
      const content = PARTS.map((p, i) => {
        const pairs = [1, 2, 3, 4, 5, 6].map((n) => `[ch]${"GDECA"[i]}c${n}[/ch]\n${p} l${n}`);
        return `[${p}]\n${pairs.join("\n")}`;
      }).join("\n");
      const counter = () => screen.getByText(/^\d+ \/ \d+$/).textContent;
      let spies: ReturnType<typeof vi.spyOn>[] = [];
      beforeEach(() => {
        // jsdom lays nothing out: give the slide area a size, so a slide holds a part of the song, not all of it.
        const size = (name: "clientWidth" | "clientHeight", px: number) =>
          vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
            return this.classList.contains("stage-body") ? px : 0;
          });
        spies = [size("clientWidth", 400), size("clientHeight", 300)];
        mocked.getSong.mockResolvedValue({ ...song, content });
      });
      afterEach(() => spies.forEach((s) => s.mockRestore()));

      const go = (n: number) => {
        for (let i = 1; i < n; i++) key("ArrowRight");
      };

      it("stays on the part showing when Lyrics hides the chord line the slide starts with", async () => {
        await openStage();
        go(5);
        expect(counter()).toBe("5 / 10");
        expect(slide()).toHaveTextContent("[Verse 2]");
        fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
        expect(counter()).toBe("3 / 5");
        expect(slide()).toHaveTextContent("Verse 2 l1");
      });

      it("stays on the part showing from the second slide of a part, Both to Lyrics", async () => {
        await openStage();
        go(6);
        expect(slide()).toHaveTextContent("Verse 2 l6");
        fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
        expect(counter()).toBe("3 / 5");
        expect(slide()).toHaveTextContent("Verse 2 l6");
      });

      it("stays on the part showing, Both to Chords", async () => {
        await openStage();
        go(6);
        fireEvent.click(screen.getByRole("button", { name: "Chords" }));
        expect(counter()).toBe("3 / 5");
        expect(slide()).toHaveTextContent("[Verse 2]");
        // The test song shows transposed, so the chord is told by its number, not its name.
        expect(slide()).toHaveTextContent(/c6$/);
      });

      it("stays on the part showing, Lyrics to Both", async () => {
        await openStage();
        fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
        go(3);
        expect(slide()).toHaveTextContent("Verse 2 l1");
        fireEvent.click(screen.getByRole("button", { name: "Both" }));
        expect(counter()).toBe("5 / 10");
        expect(slide()).toHaveTextContent("Verse 2 l1");
      });
    });

    it("makes the text bigger and smaller, remembered on this device", async () => {
      await openStage();
      const size = () => parseFloat(slide().style.fontSize);
      const start = size();
      fireEvent.click(screen.getByRole("button", { name: "Bigger text" }));
      expect(size()).toBeGreaterThan(start);
      cleanup();
      await openStage();
      expect(size()).toBeGreaterThan(start);
      fireEvent.click(screen.getByRole("button", { name: "Smaller text" }));
      fireEvent.click(screen.getByRole("button", { name: "Smaller text" }));
      expect(size()).toBeLessThan(start);
    });

    /** A pointer moving over the stage: a mouse, or the move a touch screen reports with a tap. */
    const pointerMove = (el: HTMLElement, pointerType: "mouse" | "touch") => {
      const ev = new MouseEvent("pointermove", { bubbles: true });
      Object.defineProperty(ev, "pointerType", { value: pointerType });
      fireEvent(el, ev);
    };

    it("hides the controls after 3 seconds still, and shows them on a mouse move or a tap in the middle", async () => {
      await openStage();
      vi.useFakeTimers();
      const stage = screen.getByTestId("stage");
      pointerMove(stage, "mouse");
      expect(stage).not.toHaveClass("stage-idle");
      act(() => vi.advanceTimersByTime(3000));
      expect(stage).toHaveClass("stage-idle");
      pointerMove(stage, "mouse");
      expect(stage).not.toHaveClass("stage-idle");
      act(() => vi.advanceTimersByTime(3000));
      fireEvent.click(stage, { clientX: window.innerWidth / 2 });
      expect(stage).not.toHaveClass("stage-idle");
      expect(slide()).toHaveTextContent("[Verse 1]");
    });

    it("keeps the controls up while they are being used, so the next tap isn't taken for a slide turn", async () => {
      await openStage();
      vi.useFakeTimers();
      const stage = screen.getByTestId("stage");
      fireEvent.click(stage, { clientX: window.innerWidth / 2 });
      for (let i = 0; i < 3; i++) {
        act(() => vi.advanceTimersByTime(2000));
        fireEvent.click(screen.getByRole("button", { name: i % 2 ? "Smaller text" : "Bigger text" }));
        expect(stage).not.toHaveClass("stage-idle");
      }
      act(() => vi.advanceTimersByTime(3000));
      expect(stage).toHaveClass("stage-idle");
    });

    it("gives the controls their 3 seconds again after a panel closes", async () => {
      await openStage();
      vi.useFakeTimers();
      const stage = screen.getByTestId("stage");
      fireEvent.click(screen.getByRole("button", { name: "Colours" }));
      act(() => vi.advanceTimersByTime(10_000));
      expect(stage).not.toHaveClass("stage-idle");
      // Closed by a press on the slide, which is no tap on the controls.
      fireEvent(stage, new MouseEvent("pointerdown", { bubbles: true }));
      expect(stage).not.toHaveClass("stage-idle");
      act(() => vi.advanceTimersByTime(3000));
      expect(stage).toHaveClass("stage-idle");
    });

    it("shows the controls when the keyboard reaches one, so focus is never on something invisible", async () => {
      await openStage();
      vi.useFakeTimers();
      const stage = screen.getByTestId("stage");
      pointerMove(stage, "mouse");
      act(() => vi.advanceTimersByTime(3000));
      expect(stage).toHaveClass("stage-idle");
      act(() => screen.getByRole("button", { name: "Colours" }).focus());
      expect(stage).not.toHaveClass("stage-idle");
    });

    it("keeps the controls hidden when a tap on a side changes the slide", async () => {
      await openStage();
      vi.useFakeTimers();
      const stage = screen.getByTestId("stage");
      pointerMove(stage, "mouse");
      act(() => vi.advanceTimersByTime(3000));
      pointerMove(stage, "touch");
      fireEvent.click(stage, { clientX: window.innerWidth - 10 });
      expect(slide()).toHaveTextContent("[Chorus]");
      expect(stage).toHaveClass("stage-idle");
    });
  });

  it("says when a song has no lyrics or chords yet", async () => {
    mocked.getSong.mockResolvedValue({ ...song, content: "" });
    await openStage();
    expect(slide()).toHaveTextContent("No lyrics or chords yet");
  });
  describe("download", () => {
    const saved = () => vi.mocked(savePdf).mock.calls;
    const download = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const panel = () => screen.getByRole("region", { name: "Save" });

    /** The gig, with each song's title in the songs list matching the song's own. */
    function gigWithTitles(setlist?: unknown[]) {
      gig(setlist);
      mocked.listSongs.mockResolvedValue(
        ["sA", "s1", "sC"].map((id) => ({ ...summary(id), title: id === "s1" ? "Test Song" : `Song ${id}` })),
      );
    }

    /** A device that can save for offline (jsdom has no service worker, so by default it can't). */
    function canSaveOffline() {
      Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    }

    beforeEach(() => {
      vi.mocked(savePdf).mockClear();
    });

    afterEach(() => {
      delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    });

    it("offers Save for offline and Save stage PDF from a gig", async () => {
      canSaveOffline();
      gigWithTitles();
      await openStage("/songs/s1?gig=g1");
      download();
      expect(within(panel()).getByRole("button", { name: "Save for offline" })).toBeInTheDocument();
      expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
    });

    it("offers only Save stage PDF from a gig on a device that can't save for offline, as the gig page does", async () => {
      gigWithTitles();
      await openStage("/songs/s1?gig=g1");
      download();
      expect(within(panel()).queryByRole("button", { name: "Save for offline" })).not.toBeInTheDocument();
      expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
    });

    it("leaves nothing drawn over the site when stage is left while asking about a song with no lyrics or chords", async () => {
      gigWithTitles();
      const fine = mocked.getSong.getMockImplementation()!;
      mocked.getSong.mockImplementation(async (id: string) => (id === "sC" ? { ...(await fine(id)), content: "" } : fine(id)));
      await openStage("/songs/s1?gig=g1");
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      await within(panel()).findByText(/Make the PDF anyway/);
      key("Escape");
      expect(screen.queryByTestId("stage")).not.toBeInTheDocument();
      await waitFor(() => expect(document.querySelectorAll(".stage-view")).toHaveLength(0));
      expect(saved()).toHaveLength(0);
    });

    it("offers only Save stage PDF for a song on its own", async () => {
      await openStage();
      download();
      expect(within(panel()).queryByRole("button", { name: "Save for offline" })).not.toBeInTheDocument();
      expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
    });

    it("makes the whole setlist's PDF from a gig: a page per slide, breaks included, named after the gig", async () => {
      gigWithTitles([
        { type: "song", songId: "sA" },
        { type: "break", id: "k", label: "Set 2" },
        { type: "song", songId: "s1" },
        { type: "song", songId: "sC" },
      ]);
      await openStage("/songs/s1?gig=g1");
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      expect(await within(panel()).findByText("PDF saved.")).toBeInTheDocument();
      expect(saved()).toHaveLength(1);
      const [pages, , fileName] = saved()[0];
      expect(pages).toHaveLength(7);
      expect(pages[0]).toContain("Song sA");
      expect(pages[0]).toContain("1 / 3");
      expect(pages[0]).toContain("[Verse 1]");
      expect(pages[2]).toContain("Set 2");
      expect(pages[3]).toContain("Test Song");
      expect(pages[6]).toContain("Song sC");
      expect(pages[6]).toContain("Sing it");
      expect(fileName).toMatch(/^Show - stage - \d{4}-\d{2}-\d{2}\.pdf$/);
    });

    it("makes the PDF with this device's stage choices, such as Lyrics only for the gig", async () => {
      gigWithTitles();
      await openStage("/songs/s1?gig=g1");
      fireEvent.click(screen.getByRole("button", { name: "Lyrics" }));
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      await within(panel()).findByText("PDF saved.");
      const pages = saved()[0][0] as string[];
      expect(pages[2]).toContain("| Hello |");
      expect(pages[2]).not.toContain("| A |");
      // Another song in the gig keeps its own choice (Both).
      expect(pages[0]).toContain("| A |");
    });

    it("makes the PDF of a song on its own, named after it", async () => {
      await openStage();
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      await within(panel()).findByText("PDF saved.");
      expect(saved()[0][0]).toHaveLength(2);
      expect(saved()[0][2]).toMatch(/^Test Song - stage - /);
    });

    it("makes no PDF when a song won't load, names it, and tries again", async () => {
      gigWithTitles();
      const fine = mocked.getSong.getMockImplementation()!;
      let calls = 0;
      mocked.getSong.mockImplementation(async (id: string) => {
        // Stage's own song loads; the PDF's copy of sC fails the first time.
        if (id === "sC" && ++calls === 2) throw new ApiError(500, "down");
        return fine(id);
      });
      await openStage("/songs/s1?gig=g1");
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      expect(await within(panel()).findByRole("alert")).toHaveTextContent(
        "No PDF yet: 1 song couldn't load (Song sC). Try again with better signal.",
      );
      expect(saved()).toHaveLength(0);
      fireEvent.click(within(panel()).getByRole("button", { name: "Try again" }));
      expect(await within(panel()).findByText("PDF saved.")).toBeInTheDocument();
      expect(saved()).toHaveLength(1);
    });

    it("asks before a PDF with a song with no lyrics or chords, and makes nothing on Cancel", async () => {
      gigWithTitles();
      const fine = mocked.getSong.getMockImplementation()!;
      mocked.getSong.mockImplementation(async (id: string) => (id === "sC" ? { ...(await fine(id)), content: "" } : fine(id)));
      await openStage("/songs/s1?gig=g1");
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      expect(await within(panel()).findByText("Song sC has no lyrics or chords yet. Make the PDF anyway?")).toBeInTheDocument();
      fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(within(panel()).queryByText(/Make the PDF anyway/)).not.toBeInTheDocument());
      expect(saved()).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      fireEvent.click(await within(panel()).findByRole("button", { name: "Make PDF" }));
      expect(await within(panel()).findByText("PDF saved.")).toBeInTheDocument();
      expect((saved()[0][0] as string[]).at(-1)).toContain("No lyrics or chords yet");
    });

    it("keeps making the PDF when another panel opens, and shows the result on coming back", async () => {
      gigWithTitles();
      const fine = mocked.getSong.getMockImplementation()!;
      let release: () => void = () => {};
      await openStage("/songs/s1?gig=g1");
      mocked.getSong.mockImplementation(async (id: string) => {
        if (id === "s1") await new Promise<void>((r) => (release = r));
        return fine(id);
      });
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      await within(panel()).findByText("Loading songs\u2026 1 / 3");
      fireEvent.click(screen.getByRole("button", { name: "Colours" }));
      await act(async () => release());
      await waitFor(() => expect(saved()).toHaveLength(1));
      download();
      expect(within(panel()).getByText("PDF saved.")).toBeInTheDocument();
    });

    it("shows how far it has got, with a Cancel that stops it", async () => {
      gigWithTitles();
      const fine = mocked.getSong.getMockImplementation()!;
      let release: () => void = () => {};
      await openStage("/songs/s1?gig=g1");
      mocked.getSong.mockImplementation(async (id: string) => {
        if (id === "s1") await new Promise<void>((r) => (release = r));
        return fine(id);
      });
      download();
      fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
      expect(await within(panel()).findByText("Loading songs\u2026 1 / 3")).toBeInTheDocument();
      fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));
      await act(async () => release());
      expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
      expect(within(panel()).queryByText(/PDF saved/)).not.toBeInTheDocument();
      expect(saved()).toHaveLength(0);
    });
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

  it("puts Previous, Autoscroll, Speed and the next song's title in a floating bar when opened from a gig", async () => {
    renderPage("/songs/s1?gig=g1");
    const bar = await screen.findByRole("navigation", { name: "Setlist" });
    expect(within(bar).getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: /^Speed: 1$/ })).toBeInTheDocument();
    expect(within(bar).getByRole("link", { name: /Previous song/ })).toHaveAttribute("href", "/songs/sA?gig=g1");
    const next = within(bar).getByRole("link", { name: /Next song/ });
    await waitFor(() => expect(next).toHaveTextContent("Song sC"));
    // The next song's key comes from the songs list, as its title does.
    await waitFor(() => expect(next).toHaveTextContent("Next song · E"));
    expect(document.querySelector(".song-page")).toHaveClass("has-song-bar");
  });

  it("keeps Autoscroll and Speed in the tool row when there is no floating bar", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("navigation", { name: "Setlist" })).not.toBeInTheDocument();
    const tools = screen.getByRole("toolbar", { name: "Song tools" });
    expect(within(tools).getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: /^Speed: 1$/ })).toBeInTheDocument();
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

  it("transposes straight from the tool row, with no panel to open", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("button", { name: "Transpose" })).not.toBeInTheDocument();
    const tools = screen.getByRole("toolbar", { name: "Song tools" });
    expect(within(tools).getByRole("button", { name: "Transpose up" })).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: "Transpose down" })).toBeInTheDocument();
  });

  it("opens the Spotify player and reference videos in a Listen sheet that stays mounted when closed", async () => {
    mocked.getSong.mockResolvedValue({ ...song, spotifyTrackId: "4uLU6hMCjMI75M1A2tKUQC" });
    renderPage("/songs/s1");
    const listen = await screen.findByRole("button", { name: "Listen" });
    const sheet = screen.getByRole("region", { name: "Listen" });
    expect(listen).toHaveAttribute("aria-expanded", "false");
    expect(sheet).not.toHaveClass("open");
    fireEvent.click(listen);
    expect(listen).toHaveAttribute("aria-expanded", "true");
    expect(sheet).toHaveClass("open");
    const player = within(sheet).getByTitle("Original recording on Spotify");
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(sheet).not.toHaveClass("open");
    // Still there, so a playing preview keeps playing.
    expect(player).toBeInTheDocument();
  });

  it("has no Listen button for a song with neither a Spotify track nor reference videos", async () => {
    renderPage("/songs/s1");
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("button", { name: "Listen" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Listen" })).not.toBeInTheDocument();
  });

  it("shows the key and capo as chips", async () => {
    renderPage("/songs/s1");
    const info = (await screen.findByText("No capo")).parentElement!;
    expect(info.querySelector(".key-chip")).toHaveTextContent("Key: A");
  });
});

describe("SongPage when an old copy answers after a transpose", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps the new key, so the next tap isn't a false conflict", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const old = { ...song, bandKey: "A", updatedAt: "2026-12-01T00:00:00.000Z" };
    mocked.getSong.mockResolvedValue(old);
    const first = renderPage();
    await screen.findByText("No capo");
    first.unmount();

    // Back after a while: the old copy shows while a slow refresh runs, and the key is changed meanwhile.
    vi.setSystemTime(Date.now() + 60_001);
    let answer = (_: unknown) => {};
    mocked.getSong.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    mocked.updateSong.mockImplementation(async (_id: string, patch: object) => ({ ...old, ...patch, updatedAt: "2026-12-02T00:00:00.000Z" }));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Transpose up" })).toBeEnabled());
    await act(async () => answer(old));
    expect(screen.getByText("No capo").parentElement).toHaveTextContent("Key: A#");
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenLastCalledWith("s1", { bandKey: "B" }, "2026-12-02T00:00:00.000Z"));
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
    const sheet = screen.getByRole("region", { name: "Listen" });
    expect(sheet).toHaveFocus();
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(sheet).not.toHaveClass("open");
    expect(listen).toHaveFocus();
  });
});

describe("SongPage next song's key, changed by a bandmate", () => {
  afterEach(() => vi.useRealTimers());

  it("shows the new key in the bar, and has the new copy ready to open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let nextSong = { ...song, id: "sC", title: "Song sC", bandKey: "G", originalKey: "G", updatedAt: "2026-12-01T00:00:00.000Z" };
    mocked.getSong.mockImplementation(async (id: string) => (id === "sC" ? nextSong : song));
    mocked.listSongs.mockImplementation(async () => [song, nextSong]);
    mocked.getGig.mockResolvedValue({ id: "g1", name: "G", date: "2026-12-20", songIds: ["s1", "sC"] });
    const first = renderPage("/songs/s1?gig=g1");
    expect(await screen.findByText("Next song · G")).toBeInTheDocument();
    await waitFor(() => expect(peekSong("sC")).toBeDefined());
    first.unmount();

    nextSong = { ...nextSong, bandKey: "A", updatedAt: "2026-12-02T00:00:00.000Z" };
    vi.setSystemTime(Date.now() + 5 * 60_000);
    renderPage("/songs/s1?gig=g1");
    expect(await screen.findByText("Next song · A")).toBeInTheDocument();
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
    render(
      <MemoryRouter initialEntries={["/songs/s1"]}>
        <Routes>
          <Route path="/songs/:id" element={<NowPlayingProvider><SongPage /></NowPlayingProvider>} />
        </Routes>
        <Probe />
      </MemoryRouter>,
    );
    expect(first).toContain("[Intro]");
    await act(async () => {});
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
