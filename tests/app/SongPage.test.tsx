import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: {
      getSong: vi.fn(), updateSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn(), getTrack: vi.fn(), getTrackPart: vi.fn(),
      getMetronome: vi.fn(), putMetronome: vi.fn(), getTime: vi.fn(),
    } };
});

import { api, ApiError } from "../../src/app/api";
import type { MetroSession } from "../../src/shared/metronome";
import SongPage from "../../src/app/pages/SongPage";
import { clearSongCache, peekSong } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";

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
      <Routes>
        <Route path="/songs/:id" element={<SongPage />} />
        <Route path="/songs/:id/edit" element={<div>edit page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

/** Answers a metronome call with `session` and the server's time (the same clock as this phone, here). */
const serve = (fn: ReturnType<typeof vi.fn>, session: MetroSession | null) =>
  fn.mockImplementation(async () => ({ session, now: performance.now() }));

beforeEach(() => {
  document.body.className = "";
  localStorage.clear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.getSong.mockResolvedValue({ ...song });
  serve(mocked.getMetronome, null);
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
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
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
    expect(screen.getByRole("button", { name: "Stage" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Exit stage" }));
    expect(document.body.classList.contains("stage")).toBe(false);
    expect(screen.queryByRole("button", { name: "Exit stage" })).not.toBeInTheDocument();
  });

  it("stays in stage mode while moving to the next song in the gig", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s1", "sC"] });
    mocked.listSongs.mockResolvedValue(["s1", "sC"].map((id) => ({ ...song, id, content: undefined })));
    mocked.getSong.mockImplementation(async (id: string) =>
      id === "s1" ? { ...song } : { ...song, id, title: `Song ${id}` },
    );
    renderPage("/songs/s1?gig=g1");
    fireEvent.click(await screen.findByRole("button", { name: "Stage" }));
    fireEvent.click(await screen.findByRole("link", { name: /Next song/ }));
    await screen.findByRole("heading", { name: "Song sC" });
    expect(document.body.classList.contains("stage")).toBe(true);
    expect(screen.getByRole("button", { name: "Exit stage" })).toBeVisible();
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
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
    expect(document.querySelector(".transpose-key")).toHaveTextContent("?");
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/key/i);
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("shows an error instead of crashing when transposing an unknown key", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "H", bandKey: "H" });
    renderPage();
    await screen.findByText("Key unknown \u2014 fix it in Edit");
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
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
      fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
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

    it("still shows the song if the gig cannot be loaded", async () => {
      mocked.getGig.mockRejectedValue(new ApiError(404, "Gig not found"));
      renderPage("/songs/s1?gig=g1");
      expect(await screen.findByText("[Intro]")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Next song/ })).not.toBeInTheDocument();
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

  it("shows a player for an original song", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    mocked.getTrack.mockResolvedValue(track);
    mocked.getTrackPart.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await waitFor(() => expect(document.querySelector("audio")).not.toBeNull());
    expect(mocked.getTrack).toHaveBeenCalledWith("t1");
    expect(mocked.getTrackPart).toHaveBeenCalledWith("t1", 0);
  });

  it("has no player for a regular song", async () => {
    renderPage();
    await screen.findByText("Test Song");
    expect(screen.queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
  });

  it("keeps the chord sheet when the recording can't load", async () => {
    mocked.getSong.mockResolvedValue({ ...song, trackId: "t1" });
    mocked.getTrack.mockRejectedValue(new Error("offline"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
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
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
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

  it("shows a live dot when someone is playing it", async () => {
    serve(mocked.getMetronome, { bpm: 120, beatsPerBar: 4, startAt: 1, running: true, updatedAt: "t" });
    renderPage();
    await screen.findByText("[Intro]");
    await waitFor(() => expect(pill().querySelector(".live-dot")).not.toBeNull());
    expect(pill()).toHaveAccessibleName("Metronome (playing)");
  });

  it("opens and closes the metronome panel", async () => {
    renderPage();
    await screen.findByText("[Intro]");
    expect(screen.queryByRole("region", { name: "Metronome" })).toBeNull();
    fireEvent.click(pill());
    expect(pill()).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByRole("button", { name: "Start for everyone" })).toBeInTheDocument();
    fireEvent.click(pill());
    expect(screen.queryByRole("region", { name: "Metronome" })).toBeNull();
  });

  it("still says the key is unknown after a failed tempo save", async () => {
    mocked.getSong.mockResolvedValue({ ...song, originalKey: "H", bandKey: "H" });
    serve(mocked.getMetronome, { bpm: 100, beatsPerBar: 4, startAt: 1, running: true, updatedAt: "t" });
    mocked.updateSong.mockRejectedValue(new ApiError(500, "The server is down."));
    renderPage();
    await screen.findByText("Key unknown — fix it in Edit");
    fireEvent.click(pill());
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    expect(await screen.findByText("The server is down.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Transpose" }));
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain("Key unknown — fix it in Edit");
  });

  it("shows a conflict from Save as song tempo in the page's notice, and Reload shows their version", async () => {
    serve(mocked.getMetronome, { bpm: 100, beatsPerBar: 4, startAt: 1, running: true, updatedAt: "t" });
    const theirs = { ...song, bpm: 88, updatedAt: "z" };
    mocked.updateSong.mockRejectedValue(new ApiError(409, "Someone else changed this song.", theirs));
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(pill());
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    expect(await screen.findByText(/Someone else changed this song/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(pill()).toHaveTextContent("Metronome · 88");
    expect(peekSong("s1")).toEqual(theirs);
  });

  it("shows a tempo saved from the panel at once", async () => {
    serve(mocked.getMetronome, { bpm: 100, beatsPerBar: 4, startAt: 1, running: true, updatedAt: "t" });
    mocked.updateSong.mockResolvedValue({ ...song, bpm: 100, beatsPerBar: 4, updatedAt: "y" });
    renderPage();
    await screen.findByText("[Intro]");
    fireEvent.click(pill());
    fireEvent.click(await screen.findByRole("button", { name: "Save as song tempo" }));
    await waitFor(() => expect(pill()).toHaveTextContent("Metronome · 100"));
    expect(peekSong("s1")?.bpm).toBe(100);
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
