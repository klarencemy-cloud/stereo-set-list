import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { markupFromPlainText } from "../../src/shared/sheet";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: {
      importSong: vi.fn(), createSong: vi.fn(), updateSong: vi.fn(), getSong: vi.fn(), deleteSong: vi.fn(), lookupVideo: vi.fn(),
    },
  };
});

import { api, ApiError } from "../../src/app/api";
import SongFormPage from "../../src/app/pages/SongFormPage";
import { clearSongCache } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";
import { later } from "./later";
import { fakeMedia } from "./media";
import { answer, asked, waysToSayNo } from "./question";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

function renderRouter(initial: string) {
  const router = createMemoryRouter(
    [
      { path: "/songs/new", element: <SongFormPage /> },
      { path: "/songs/:id/edit", element: <SongFormPage /> },
      { path: "/songs/:id", element: <div>song page</div> },
      { path: "/songs", element: <div>songs list</div> },
      { path: "/tracks", element: <div>original songs list</div> },
    ],
    { initialEntries: [initial] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function renderForm() {
  return renderRouter("/songs/new");
}

function renderEdit() {
  return renderRouter("/songs/s1/edit");
}

const stored = {
  id: "s1", title: "Stored", artist: "Band", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0,
  content: "[ch]G[/ch]", updatedAt: "x",
};

beforeEach(() => {
  Object.values(mocked).forEach((f) => f.mockReset());
  vi.restoreAllMocks();
  clearSongCache();
  clearLists();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

describe("SongFormPage", () => {
  it("imports from a link and fills the form with a preview", async () => {
    mocked.importSong.mockResolvedValue({
      title: "Wonderwall",
      artist: "Oasis",
      sourceUrl: "https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-1",
      originalKey: "Em",
      capo: 2,
      content: "[ch]Em7[/ch]Today is gonna be the day",
    });
    renderForm();
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Wonderwall"));
    expect(screen.getByLabelText("Artist")).toHaveValue("Oasis");
    expect(screen.getByLabelText("Original key")).toHaveValue("Em");
    expect(screen.getByTestId("preview")).toHaveTextContent("Today is gonna be the day");
  });

  it("shows the server message, reveals the paste box and keeps the link when import fails", async () => {
    mocked.importSong.mockRejectedValue(new ApiError(422, "Couldn't read that page. Paste the chords instead."));
    mocked.createSong.mockResolvedValue({ id: "s1" });
    renderForm();
    const link = "https://tabs.ultimate-guitar.com/tab/x/y-chords-9";
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: link } });
    const importButton = screen.getByRole("button", { name: "Import" });
    importButton.focus();
    fireEvent.click(importButton);
    expect(await screen.findByText("Couldn't read that page. Paste the chords instead.")).toBeInTheDocument();
    expect(screen.getByLabelText("Chords")).toBeVisible();
    // Import went away: it isn't there for chords that are pasted.
    expect(importButton).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Paste chords" })).toHaveFocus();
    expect(screen.getByLabelText("Link")).toHaveValue(link);

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "T" } });
    fireEvent.change(screen.getByLabelText("Original key"), { target: { value: "G" } });
    fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "G\nHello" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.createSong).toHaveBeenCalled());
    expect(mocked.createSong.mock.calls[0][0].sourceUrl).toBe(link);
  });

  it("saves pasted text as markup, defaults band key, and disables Save until there is a title", async () => {
    mocked.createSong.mockResolvedValue({ id: "s2" });
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Paste chords" }));
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    const text = "G       C\nHello there";
    fireEvent.change(screen.getByLabelText("Chords"), { target: { value: text } });
    fireEvent.change(screen.getByLabelText("Original key"), { target: { value: "G" } });
    expect(save).toHaveAttribute("aria-disabled", "true");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    expect(save).not.toHaveAttribute("aria-disabled");
    fireEvent.click(save);
    await waitFor(() => expect(mocked.createSong).toHaveBeenCalledTimes(1));
    const sent = mocked.createSong.mock.calls[0][0];
    expect(sent.content).toBe(markupFromPlainText(text));
    expect(sent.bandKey).toBe("G");
    expect(sent.originalKey).toBe("G");
    expect(sent.sourceUrl).toBeNull();
  });

  it("has no Delete song button when adding", () => {
    renderForm();
    expect(screen.queryByRole("button", { name: "Delete song" })).not.toBeInTheDocument();
  });

  it("deletes the song once, after asking, and goes to the song list", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.deleteSong.mockResolvedValue(undefined);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    expect(asked()).toBe('Delete "Stored"?This cannot be undone.Delete songCancel');
    await answer("Delete song");
    expect(mocked.deleteSong.mock.calls).toEqual([["s1"]]);
    expect(await screen.findByText("songs list")).toBeInTheDocument();
  });

  it("opened from a gig, goes back to the song with the gig kept, by Cancel or Save", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.updateSong.mockResolvedValue({ ...stored, title: "Renamed" });
    const router = renderRouter("/songs/s1/edit?gig=g1");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/songs/s1?gig=g1");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("song page")).toBeInTheDocument();
    expect(router.state.location.pathname + router.state.location.search).toBe("/songs/s1?gig=g1");
  });

  it("warns that deleting an original song deletes its recording, then returns to Original Songs", async () => {
    mocked.getSong.mockResolvedValue({ ...stored, trackId: "t1" });
    mocked.deleteSong.mockResolvedValue(undefined);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    expect(asked()).toBe('Delete "Stored"?This also deletes its recording. This cannot be undone.Delete songCancel');
    await answer("Delete song");
    expect(await screen.findByText("original songs list")).toBeInTheDocument();
  });

  it("saves an original song that has no key yet without asking for one", async () => {
    mocked.getSong.mockResolvedValue({ ...stored, originalKey: "", bandKey: "", trackId: "t1" });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(screen.getByLabelText("Original key")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    // Only the changed field, plus the version the form loaded.
    expect(mocked.updateSong.mock.calls[0]).toEqual(["s1", { title: "Renamed" }, "x"]);
  });

  it("asks for a fresh copy of the song to edit", async () => {
    mocked.getSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(mocked.getSong).toHaveBeenCalledWith("s1", { fresh: true });
  });

  it("does nothing when the answer to deleting is no", async () => {
    mocked.getSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    for (const no of waysToSayNo("Cancel")) {
      fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
      await no();
      expect(asked()).toBeNull();
    }
    expect(mocked.deleteSong).not.toHaveBeenCalled();
  });

  it("keeps the focus on Delete song after yes, and can't delete twice", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.deleteSong.mockReturnValue(later<void>().promise);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    screen.getByRole("button", { name: "Delete song" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    await answer("Delete song");
    const button = screen.getByRole("button", { name: "Deleting..." });
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(asked()).toBeNull();
  });

  it("shows an error when the delete fails", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.deleteSong.mockRejectedValue(new ApiError(500, "Could not delete"));
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    await answer("Delete song");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not delete");
    expect(screen.queryByText("songs list")).not.toBeInTheDocument();
  });

  describe("editing the chords in place", () => {
    it("fills the Chords box with the current sheet as plain text, and previews it", async () => {
      mocked.getSong.mockResolvedValue(stored);
      renderEdit();
      await waitFor(() => expect(screen.getByLabelText("Chords")).toHaveValue("G"));
      expect(screen.getByTestId("preview").querySelector(".chord")).toHaveTextContent("G");
    });

    it("uses the new placeholder in edit mode", async () => {
      mocked.getSong.mockResolvedValue({ ...stored, content: "" });
      renderEdit();
      await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
      expect(screen.getByLabelText("Chords")).toHaveAttribute(
        "placeholder",
        "Fix chords here. Leave empty to keep the current chords",
      );
    });
  });

  describe("unsaved changes", () => {
    async function loadEdit() {
      mocked.getSong.mockResolvedValue(stored);
      const router = renderEdit();
      await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
      return router;
    }

    it("lets you leave without asking when nothing changed", async () => {
      const router = await loadEdit();
      await act(() => router.navigate("/songs"));
      expect(asked()).toBeNull();
      expect(await screen.findByText("songs list")).toBeInTheDocument();
    });

    it("asks first when changed, and stays if you cancel", async () => {
      const router = await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      await act(() => router.navigate("/songs"));
      await answer("Keep editing");
      expect(asked()).toBeNull();
      expect(screen.getByLabelText("Title")).toHaveValue("Changed");
      expect(screen.queryByText("songs list")).not.toBeInTheDocument();
    });

    it("leaves when the answer is yes", async () => {
      const router = await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      await act(() => router.navigate("/songs"));
      await answer("Leave without saving");
      expect(await screen.findByText("songs list")).toBeInTheDocument();
    });

    it("asks first on a new song once something is typed", async () => {
      const router = renderForm();
      await act(() => router.navigate("/songs"));
      expect(asked()).toBeNull();
      await act(() => router.navigate("/songs/new"));
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Draft" } });
      await act(() => router.navigate("/songs"));
      expect(asked()).toContain("Leave without saving?");
    });

    it("counts a changed chord box or capo as unsaved, and changing it back as clean", async () => {
      const unloadPrevented = () => {
        const e = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
      };
      await loadEdit();
      expect(unloadPrevented()).toBe(false);
      fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "A" } });
      expect(unloadPrevented()).toBe(true);
      fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "G" } });
      expect(unloadPrevented()).toBe(false);
      fireEvent.change(screen.getByLabelText("Capo"), { target: { value: "2" } });
      expect(unloadPrevented()).toBe(true);
    });

    it("Save on a changed form goes to the song without asking", async () => {
      mocked.updateSong.mockResolvedValue({ ...stored, title: "Changed" });
      await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("song page")).toBeInTheDocument();
      expect(asked()).toBeNull();
    });

    it("Delete on a changed form goes to the list with only the question about deleting", async () => {
      mocked.deleteSong.mockResolvedValue(undefined);
      await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
      await answer("Delete song");
      expect(asked()).toBeNull();
      expect(await screen.findByText("songs list")).toBeInTheDocument();
    });

    it("sets the browser's leave-page prompt on reload or close only while changed", async () => {
      await loadEdit();
      const clean = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(clean);
      expect(clean.defaultPrevented).toBe(false);
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      const dirty = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(dirty);
      expect(dirty.defaultPrevented).toBe(true);
    });
  });
});

describe("SongFormPage when a bandmate edits the song at the same time", () => {
  it("doesn't send the band key back, so a transpose made while the form was open stays", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.updateSong.mockResolvedValue({ ...stored, content: "[ch]A[/ch]" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Chords")).toHaveValue("G"));
    fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0]).toEqual(["s1", { content: "[ch]A[/ch]" }, "x"]);
  });

  it("saves nothing when nothing changed", async () => {
    mocked.getSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("song page")).toBeInTheDocument();
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("on a conflict, keeps what was typed and offers Reload, which loads their version", async () => {
    const theirs = { ...stored, title: "Their title", bandKey: "A", updatedAt: "y" };
    mocked.getSong.mockResolvedValue(stored);
    mocked.updateSong.mockRejectedValue(
      new ApiError(409, "Someone else changed this song. Reload to see their changes.", theirs),
    );
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this song");
    expect(screen.getByLabelText("Title")).toHaveValue("My title");
    expect(screen.getByRole("button", { name: "Save" })).not.toHaveAttribute("aria-disabled");

    const reload = screen.getByRole("button", { name: "Reload" });
    reload.focus();
    fireEvent.click(reload);
    expect(screen.getByLabelText("Title")).toHaveValue("Their title");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: "Edit song" })).toHaveFocus();

    // Saving again sends the version it reloaded.
    mocked.updateSong.mockResolvedValue({ ...theirs, title: "Again" });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Again" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(2));
    expect(mocked.updateSong.mock.calls[1]).toEqual(["s1", { title: "Again" }, "y"]);
  });
});

describe("SongFormPage import while editing", () => {
  const UG = "https://tabs.ultimate-guitar.com/tab/coldplay/yellow-chords-1";
  const fromPlaylist = { ...stored, title: "Yellow", artist: "Coldplay", originalKey: "", bandKey: "", capo: 0, content: "" };
  const imported = {
    title: "Yellow (Acoustic)", artist: "Cold Play", originalKey: "B", capo: 2,
    content: markupFromPlainText("B\nLook at the stars"), sourceUrl: UG,
  };

  async function editAndImport(song: object) {
    mocked.getSong.mockResolvedValue(song);
    mocked.importSong.mockResolvedValue(imported);
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    const router = renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue((song as { title: string }).title));
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: UG } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByLabelText("Original key")).toHaveValue("B"));
    return router;
  }

  it("fills the key, capo and chords but keeps the title and artist, and saves nothing yet", async () => {
    await editAndImport(fromPlaylist);
    expect(mocked.importSong).toHaveBeenCalledWith(UG);
    expect(screen.getByLabelText("Title")).toHaveValue("Yellow");
    expect(screen.getByLabelText("Artist")).toHaveValue("Coldplay");
    expect(screen.getByLabelText("Capo")).toHaveValue(2);
    expect((screen.getByLabelText("Chords") as HTMLTextAreaElement).value).toContain("Look at the stars");
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("counts as unsaved until saved", async () => {
    const router = await editAndImport(fromPlaylist);
    await act(() => router.navigate("/songs"));
    expect(asked()).toContain("Leave without saving?");
  });

  it("leaves everything as it was when the import fails", async () => {
    mocked.getSong.mockResolvedValue({ ...stored });
    mocked.importSong.mockRejectedValue(new ApiError(422, "Couldn't read that page. Paste the chords instead."));
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: UG } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText("Couldn't read that page. Paste the chords instead.")).toBeInTheDocument();
    expect(screen.getByLabelText("Original key")).toHaveValue("G");
    expect((screen.getByLabelText("Chords") as HTMLTextAreaElement).value).toContain("G");
  });
});

describe("SongFormPage tempo", () => {
  it("saves a typed tempo and beats per bar", async () => {
    mocked.createSong.mockResolvedValue({ id: "s2" });
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    fireEvent.change(screen.getByLabelText("Tempo (BPM)"), { target: { value: "96" } });
    fireEvent.change(screen.getByLabelText("Beats per bar"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.createSong).toHaveBeenCalledTimes(1));
    expect(mocked.createSong.mock.calls[0][0]).toMatchObject({ bpm: 96, beatsPerBar: 3 });
  });

  it("shows a stored tempo and sends only what changed", async () => {
    mocked.getSong.mockResolvedValue({ ...stored, bpm: 120, beatsPerBar: 4 });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Tempo (BPM)")).toHaveValue(120));
    expect(screen.getByLabelText("Beats per bar")).toHaveValue("4");
    fireEvent.change(screen.getByLabelText("Tempo (BPM)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0]).toEqual(["s1", { bpm: null }, "x"]);
  });

  it("won't save a tempo out of range", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    fireEvent.change(screen.getByLabelText("Tempo (BPM)"), { target: { value: "500" } });
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Tempo must be a whole number from 30 to 300.")).toBeInTheDocument();
  });
});

describe("SongFormPage Spotify link", () => {
  const ID = "4uLU6hMCjMI75M1A2tKUQC";
  const NEW = "0000000000000000000009";

  async function edit(over: Record<string, unknown> = {}) {
    mocked.getSong.mockResolvedValue({ ...stored, ...over });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
  }
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("shows the song's Spotify link", async () => {
    await edit({ spotifyTrackId: ID });
    expect(screen.getByLabelText("Spotify link")).toHaveValue(`https://open.spotify.com/track/${ID}`);
  });

  it("saves a pasted share link as the track it points to", async () => {
    await edit();
    expect(screen.getByLabelText("Spotify link")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Spotify link"), {
      target: { value: `https://open.spotify.com/intl-de/track/${NEW}?si=abc123` },
    });
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0]).toEqual(["s1", { spotifyTrackId: NEW }, "x"]);
  });

  it("refuses an album or playlist link and keeps what was typed", async () => {
    await edit();
    const album = `https://open.spotify.com/album/${ID}`;
    fireEvent.change(screen.getByLabelText("Spotify link"), { target: { value: album } });
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/one song's link/)).toBeInTheDocument();
    expect(screen.getByLabelText("Spotify link")).toHaveValue(album);
  });

  it("says how to get a link that works when a short spotify.link link is pasted", async () => {
    await edit();
    const short = "https://spotify.link/AbC123xYz";
    fireEvent.change(screen.getByLabelText("Spotify link"), { target: { value: short } });
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/short spotify\.link links can't be read here/i)).toBeInTheDocument();
    expect(screen.queryByText(/one song's link/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Spotify link")).toHaveValue(short);
  });
});

describe("SongFormPage chords link", () => {
  const HELP = "Paste a web link, or leave this empty.";
  const box = () => screen.getByLabelText("Link");
  const save = () => screen.getByRole("button", { name: "Save" });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const chordsTab = () => screen.getByRole("tab", { name: /^Chords/ });

  async function edit(sourceUrl: string | null) {
    mocked.getSong.mockResolvedValue({ ...stored, sourceUrl });
    mocked.updateSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
  }

  it.each([["fixed", "example.com/tab"], ["emptied", ""]])("won't save text that isn't a link, until the box is %s", async (_, better) => {
    await edit(null);
    type("Link", "hello not a link");
    expect(screen.getByRole("alert")).toHaveTextContent(HELP);
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect(box()).toHaveAccessibleDescription(HELP);
    expect(chordsTab()).toHaveAccessibleName("Chords, needs fixing");
    expect(save()).toHaveAttribute("aria-disabled", "true");

    type("Link", better);
    expect(screen.queryByText(HELP)).toBeNull();
    expect(box()).toHaveAttribute("aria-invalid", "false");
    expect(box()).not.toHaveAccessibleDescription();
    expect(chordsTab()).toHaveAccessibleName("Chords");
    expect(save()).not.toHaveAttribute("aria-disabled");
  });

  it("adds https:// when saving, not while typing", async () => {
    await edit(null);
    type("Link", "example.com/tab");
    expect(box()).toHaveValue("example.com/tab");
    fireEvent.click(save());
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledWith("s1", { sourceUrl: "https://example.com/tab" }, "x"));
  });

  it("never stops, or sends, an old odd link nobody touched", async () => {
    await edit("hello not a link");
    expect(screen.queryByText(HELP)).toBeNull();
    type("Title", "Renamed");
    fireEvent.click(save());
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledWith("s1", { title: "Renamed" }, "x"));
  });

  it("takes the link a Reload brings as untouched too", async () => {
    await edit(null);
    const theirs = { ...stored, sourceUrl: "their odd link", updatedAt: "y" };
    mocked.updateSong.mockRejectedValueOnce(new ApiError(409, "Someone else changed this song. Reload to see their changes.", theirs));
    type("Link", "example.com/mine");
    fireEvent.click(save());
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    expect(box()).toHaveValue("their odd link");
    expect(screen.queryByText(HELP)).toBeNull();
    type("Title", "Renamed");
    fireEvent.click(save());
    await waitFor(() => expect(mocked.updateSong).toHaveBeenLastCalledWith("s1", { title: "Renamed" }, "y"));
  });

  it.each([
    ["the finished link", " tabs.ultimate-guitar.com/tab/123 ", "https://tabs.ultimate-guitar.com/tab/123"],
    ["text that isn't a link as typed", " hello not a link ", "hello not a link"],
  ])("imports from %s", async (_, typed, sent) => {
    mocked.importSong.mockRejectedValue(new ApiError(422, "That link isn't an Ultimate Guitar chords page"));
    renderForm();
    type("Link", typed);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText("That link isn't an Ultimate Guitar chords page")).toBeInTheDocument();
    expect(mocked.importSong).toHaveBeenCalledWith(sent);
  });
});

describe("SongFormPage reference videos", () => {
  const A = "dQw4w9WgXcQ";
  const B = "9bZkp7q19f0";
  const FIVE = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd", "eeeeeeeeeee"].map((videoId) => ({
    videoId, start: 0, title: videoId,
  }));
  const SAVE_HINT = "To save, clear the YouTube link box, or fix the link so its video is added.";

  async function edit(over: Record<string, unknown> = {}) {
    mocked.getSong.mockResolvedValue({ ...stored, ...over });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
  }
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const paste = (link: string) => fireEvent.change(screen.getByLabelText("YouTube link"), { target: { value: link } });
  const titles = () => screen.queryAllByLabelText(/^Video title/).map((el) => (el as HTMLInputElement).value);

  it("fills in YouTube's title as soon as a link is pasted, editable, and saves it", async () => {
    mocked.lookupVideo.mockResolvedValue({ status: "ok", title: "The Cure - Just Like Heaven (Official Video)" });
    await edit();
    paste(`https://youtu.be/${A}?t=95`);
    await waitFor(() => expect(titles()).toEqual(["The Cure - Just Like Heaven (Official Video)"]));
    expect(mocked.lookupVideo).toHaveBeenCalledWith(A);
    expect(screen.getByLabelText("YouTube link")).toHaveValue("");
    fireEvent.change(screen.getByLabelText(/^Video title/), { target: { value: "Official video" } });
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0]).toEqual([
      "s1",
      { referenceVideos: [{ videoId: A, start: 95, title: "Official video" }] },
      "x",
    ]);
  });

  it("stops a video title at 200 characters, the most the server takes", async () => {
    await edit({ referenceVideos: [{ videoId: A, start: 0, title: "Live" }] });
    expect(screen.getByLabelText("Video title 1")).toHaveAttribute("maxlength", "200");
  });

  it("says a video is already added, keeps the link in the box, and won't save until it's cleared", async () => {
    await edit({ referenceVideos: [{ videoId: A, start: 0, title: "Live" }] });
    paste(`https://www.youtube.com/watch?v=${A}&t=30s`);
    expect(screen.getByText("That video has already been added.")).toBeInTheDocument();
    expect(screen.getByLabelText("YouTube link")).toHaveValue(`https://www.youtube.com/watch?v=${A}&t=30s`);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(mocked.lookupVideo).not.toHaveBeenCalled();
    expect(titles()).toEqual(["Live"]);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAccessibleDescription(SAVE_HINT);
    paste("");
    expect(screen.getByRole("button", { name: "Save" })).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByText(SAVE_HINT)).not.toBeInTheDocument();
  });

  it("warns that a video can't play in the page, and still adds and saves it", async () => {
    mocked.lookupVideo.mockResolvedValue({ status: "blocked" });
    await edit();
    paste(`https://youtu.be/${A}`);
    expect(await screen.findByText(/can't play inside the page/)).toBeInTheDocument();
    expect(titles()).toEqual([""]);
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({ referenceVideos: [{ videoId: A, start: 0, title: "" }] });
  });

  it("waits for typing to stop before adding a typed link, so its start time isn't cut off", async () => {
    mocked.lookupVideo.mockResolvedValue({ status: "ok", title: "Typed" });
    await edit();
    const link = `https://youtu.be/${A}?t=95`;
    for (let i = 1; i <= link.length; i++) paste(link.slice(0, i));
    expect(mocked.lookupVideo).not.toHaveBeenCalled();
    expect(screen.queryByText(/one video's link/)).not.toBeInTheDocument();
    await waitFor(() => expect(titles()).toEqual(["Typed"]), { timeout: 3000 });
    expect(mocked.lookupVideo).toHaveBeenCalledTimes(1);
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({ referenceVideos: [{ videoId: A, start: 95, title: "Typed" }] });
  });

  it("adds the video with an empty title to type when YouTube can't be asked", async () => {
    mocked.lookupVideo.mockRejectedValue(new Error("offline"));
    await edit();
    paste(`https://youtu.be/${A}`);
    await waitFor(() => expect(titles()).toEqual([""]));
    expect(screen.queryByText(/can't play inside the page/)).not.toBeInTheDocument();
  });

  it("warns when YouTube says it has no such video, but still adds and saves it", async () => {
    // YouTube can answer "not found" wrongly (to a server it doesn't trust, say): that must never block the video.
    mocked.lookupVideo.mockResolvedValue({ status: "missing" });
    await edit();
    paste(`https://youtu.be/${A}?t=30`);
    expect(await screen.findByText(/YouTube couldn't find this video/)).toBeInTheDocument();
    expect(titles()).toEqual([""]);
    expect(screen.getByLabelText("YouTube link")).toHaveValue("");
    expect(screen.queryByText(/can't play inside the page/)).not.toBeInTheDocument();
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({ referenceVideos: [{ videoId: A, start: 30, title: "" }] });
  });

  it("refuses a playlist or channel link without asking YouTube", async () => {
    await edit();
    paste("https://www.youtube.com/playlist?list=PL123");
    expect(screen.getByText(/one video's link/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(mocked.lookupVideo).not.toHaveBeenCalled();
  });

  it("stops offering the link box at 5 videos", async () => {
    await edit({ referenceVideos: FIVE });
    expect(screen.queryByLabelText("YouTube link")).not.toBeInTheDocument();
    expect(screen.getByText(/up to 5 videos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove video 5" }));
    expect(screen.getByLabelText("YouTube link")).toBeInTheDocument();
  });

  it.each([
    { there: 3, removes: 1, goesTo: () => screen.getByRole("button", { name: "Remove video 1" }), what: "the next video" },
    { there: 3, removes: 3, goesTo: () => screen.getByRole("button", { name: "Remove video 2" }), what: "the one before, after the last" },
    { there: 5, removes: 5, goesTo: () => screen.getByRole("button", { name: "Remove video 4" }), what: "the one before, when the link box comes back" },
    { there: 1, removes: 1, goesTo: () => screen.getByLabelText("YouTube link"), what: "the link box, after the only one" },
  ])("moves the keyboard from Remove to $what", async ({ there, removes, goesTo }) => {
    await edit({ referenceVideos: FIVE.slice(0, there) });
    const remove = screen.getByRole("button", { name: `Remove video ${removes}` });
    remove.focus();
    fireEvent.click(remove);
    expect(titles()).toHaveLength(there - 1);
    expect(goesTo()).toHaveFocus();
  });

  it("doesn't open a touch screen's keyboard when the only video is removed", async () => {
    fakeMedia((query) => ({ matches: query === "(pointer: coarse)" }));
    await edit({ referenceVideos: FIVE.slice(0, 1) });
    const remove = screen.getByRole("button", { name: "Remove video 1" });
    remove.focus();
    fireEvent.click(remove);
    expect(screen.getByLabelText("YouTube link")).not.toHaveFocus();
  });

  it("moves the keyboard to the fifth video's title, which takes the link box away", async () => {
    mocked.lookupVideo.mockResolvedValue({ status: "ok", title: "Live" });
    await edit({ referenceVideos: FIVE.slice(0, 4) });
    screen.getByLabelText("YouTube link").focus();
    paste(`https://youtu.be/${A}`);
    await waitFor(() => expect(screen.getByLabelText("Video title 5")).toHaveFocus());
    expect(screen.queryByLabelText("YouTube link")).not.toBeInTheDocument();
  });

  it("tells a screen reader that YouTube is being asked", async () => {
    mocked.lookupVideo.mockReturnValue(new Promise(() => {}));
    await edit();
    const says = within(screen.getByRole("group", { name: "Reference videos" })).getByRole("status");
    expect(says).toBeEmptyDOMElement();
    paste(`https://youtu.be/${A}`);
    await waitFor(() => expect(says).toHaveTextContent("Asking YouTube about the video..."));
  });

  it("removes a video and saves the rest in their order", async () => {
    await edit({
      referenceVideos: [
        { videoId: A, start: 0, title: "First" },
        { videoId: B, start: 0, title: "Second" },
      ],
    });
    expect(titles()).toEqual(["First", "Second"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove video 1" }));
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({ referenceVideos: [{ videoId: B, start: 0, title: "Second" }] });
  });

  it("sends nothing about videos when they weren't changed, including on a song saved before they existed", async () => {
    await edit();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({ title: "Renamed" });
  });
});

describe("SongFormPage redesign", () => {
  const tab = (name: RegExp | string) => screen.getByRole("tab", { name });
  const panelOf = (t: HTMLElement) => document.getElementById(t.getAttribute("aria-controls")!)!;

  it("splits the form into Details, Chords and Links tabs that only change which fields show", async () => {
    renderForm();
    expect(screen.getByRole("tablist", { name: "Song sections" })).toBeInTheDocument();
    const details = tab("Details");
    expect(details).toHaveAttribute("aria-selected", "true");
    expect(panelOf(details)).toHaveClass("active");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Kept" } });
    fireEvent.click(tab("Links"));
    expect(tab("Links")).toHaveAttribute("aria-selected", "true");
    expect(panelOf(tab("Links"))).toHaveClass("active");
    expect(panelOf(details)).not.toHaveClass("active");
    expect(panelOf(tab("Links"))).toContainElement(screen.getByLabelText("Spotify link"));
    // Hidden tabs stay mounted: what was typed is still there.
    expect(screen.getByLabelText("Title")).toHaveValue("Kept");
    fireEvent.click(tab("Chords"));
    expect(panelOf(tab("Chords"))).toContainElement(screen.getByLabelText("Link"));
  });

  it("marks a tab that holds something to fix", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Tempo (BPM)"), { target: { value: "5" } });
    expect(tab(/^Details, needs fixing$/)).toBeInTheDocument();
    expect(tab(/^Links$/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Spotify link"), { target: { value: "nonsense" } });
    expect(tab(/^Links, needs fixing$/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "nonsense" } });
    expect(tab(/^Chords, needs fixing$/)).toBeInTheDocument();
  });

  it("opens a tab at the top of the form when it was scrolled down", () => {
    renderForm();
    fireEvent.click(tab("Links"));
    expect(window.scrollTo).not.toHaveBeenCalled();
    vi.spyOn(window, "scrollY", "get").mockReturnValue(300);
    fireEvent.click(tab("Chords"));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("has a Write / Preview switch for pasted chords, and bigger or smaller editor text", async () => {
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Paste chords" }));
    fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "[Verse]\nla" } });
    const write = screen.getByRole("button", { name: "Write" });
    const preview = screen.getByRole("button", { name: "Preview" });
    expect(write).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".chords-preview")).not.toHaveClass("active");
    fireEvent.click(preview);
    expect(preview).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".chords-preview")).toHaveClass("active");
    expect(document.querySelector(".chords-write")).not.toHaveClass("active");
    const box = screen.getByLabelText("Chords") as HTMLTextAreaElement;
    const before = parseFloat(box.style.fontSize);
    // Under 16px, an iPhone zooms the page in when the box is tapped.
    expect(before).toBeGreaterThanOrEqual(16);
    fireEvent.click(screen.getByRole("button", { name: "Bigger editor text" }));
    expect(parseFloat(box.style.fontSize)).toBeGreaterThan(before);
    fireEvent.click(screen.getByRole("button", { name: "Smaller editor text" }));
    expect(parseFloat(box.style.fontSize)).toBe(before);
  });

  it.each([
    ["Smaller", "10px"],
    ["Bigger", "26px"],
  ])("keeps the keyboard on %s editor text where it stops, at %s", (step, size) => {
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Paste chords" }));
    const button = screen.getByRole("button", { name: `${step} editor text` });
    button.focus();
    expect(button).not.toHaveAttribute("aria-disabled");
    for (let press = 0; press < 9; press++) fireEvent.click(button);
    expect(screen.getByLabelText("Chords")).toHaveStyle({ fontSize: size });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
  });

  it("has a preview the keyboard can reach once there are chords, and says so until then", () => {
    renderForm();
    expect(screen.getByText("The preview shows here once there are chords.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Paste chords" }));
    fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "G  C" } });
    expect(screen.getByRole("region", { name: "Preview" })).toHaveAttribute("tabindex", "0");
    expect(screen.queryByText("The preview shows here once there are chords.")).not.toBeInTheDocument();
  });

  it("says Not saved yet once something changed, and Cancel goes back", async () => {
    const router = renderForm();
    expect(screen.queryByText("Not saved yet")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/songs");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New" } });
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Cancel" }));
    await answer("Leave without saving");
    await waitFor(() => expect(router.state.location.pathname).toBe("/songs"));
  });

  it("Cancel on an edit goes back to the song", async () => {
    mocked.getSong.mockResolvedValue({ ...stored });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/songs/s1");
  });
});

describe("SongFormPage before the song has loaded", () => {
  it("shows no form to type in (or save) while the song loads", async () => {
    let arrive = (_: unknown) => {};
    mocked.getSong.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    renderEdit();
    expect(await screen.findByTestId("skeleton")).toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/songs/s1");
    await act(async () => arrive(stored));
    expect(screen.getByLabelText("Title")).toHaveValue("Stored");
  });

  it("turns Save off while another song loads, so the first song's text can't be saved over it", async () => {
    mocked.getSong.mockResolvedValueOnce(stored).mockReturnValue(new Promise(() => {}));
    const router = renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    await act(async () => void router.navigate("/songs/s2/edit"));
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
  });

  it("when the song can't load, says so and tries again, never offering a blank form over the song", async () => {
    mocked.getSong.mockRejectedValueOnce(new ApiError(0, "Can't reach the server. Check your connection."));
    renderEdit();
    expect(await screen.findByRole("alert")).toHaveTextContent("You need a connection to change a song.");
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    mocked.getSong.mockResolvedValue(stored);
    const again = screen.getByRole("button", { name: "Try again" });
    again.focus();
    fireEvent.click(again);
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The button went away with what it was for.
    expect(screen.getByRole("heading", { name: "Edit song" })).toHaveFocus();
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });
});

describe("SongFormPage correcting the original key", () => {
  async function correctTo(key: string, song: object) {
    mocked.getSong.mockResolvedValue({ ...stored, ...song });
    mocked.updateSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.change(screen.getByLabelText("Original key"), { target: { value: key } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    return mocked.updateSong.mock.calls[0][1];
  }

  it("moves the band key along when nobody had transposed the song, so its chords stay as written", async () => {
    expect(await correctTo("G", { originalKey: "C", bandKey: "C" })).toEqual({ originalKey: "G", bandKey: "G" });
  });
});

describe("SongFormPage says what stops Save", () => {
  const save = () => screen.getByRole("button", { name: "Save" });
  const NEEDS_TITLE = "To save, give the song a title.";

  it("says a title is needed, by the button and to screen readers, until there is one", () => {
    renderForm();
    expect(screen.getByText(NEEDS_TITLE)).toBeInTheDocument();
    expect(save()).toHaveAccessibleDescription(NEEDS_TITLE);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New one" } });
    expect(screen.queryByText(NEEDS_TITLE)).toBeNull();
    expect(save()).not.toHaveAttribute("aria-disabled");
    expect(save()).not.toHaveAccessibleDescription();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "  " } });
    expect(screen.getByText(NEEDS_TITLE)).toBeInTheDocument();
  });

  it("shows why saving failed, at the top of the form, wherever Save was pressed", async () => {
    mocked.createSong.mockRejectedValue(new ApiError(500, "The server is down."));
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New one" } });
    fireEvent.click(save());
    expect(await screen.findByText("The server is down.")).toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it.each([
    ["Tempo (BPM)", "999", /^Tempo must be a whole number/],
    ["Spotify link", "https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy", /^Paste one song's link from Spotify/],
    ["YouTube link", "https://www.youtube.com/playlist?list=PL123", /^Paste one video's link from YouTube/],
  ])("announces a wrong %s and ties the message to its box", async (label, value, message) => {
    renderForm();
    const box = screen.getByLabelText(label);
    expect(box).not.toHaveAccessibleDescription();
    fireEvent.change(box, { target: { value } });
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(box).toBeInvalid();
    expect(box).toHaveAccessibleDescription(message);
  });
});

describe("SongFormPage chords from an import", () => {
  const UG = "https://tabs.ultimate-guitar.com/tab/coldplay/yellow-chords-1";
  // Text and back again would lose this chord: "Am intro riff" on its own reads as words.
  const ODD = "[ch]Am[/ch] intro riff";
  const page = { title: "Yellow", artist: "Coldplay", originalKey: "B", capo: 2, content: ODD, sourceUrl: UG };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  async function addFromLink() {
    mocked.importSong.mockResolvedValue(page);
    mocked.createSong.mockResolvedValue({ id: "s2" });
    renderForm();
    type("Link", ` ${UG} `);
    press("Import");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Yellow"));
  }
  async function created() {
    press("Save");
    await waitFor(() => expect(mocked.createSong).toHaveBeenCalledTimes(1));
    return mocked.createSong.mock.calls[0][0];
  }
  async function edit(song: object) {
    mocked.getSong.mockResolvedValue({ ...stored, ...song });
    mocked.updateSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
  }
  async function patched() {
    press("Save");
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    return mocked.updateSong.mock.calls[0][1];
  }

  it("saves an imported new song exactly as it came, in its original key", async () => {
    await addFromLink();
    expect(await created()).toEqual({
      title: "Yellow", artist: "Coldplay", sourceUrl: UG, originalKey: "B", bandKey: "B", capo: 2, content: ODD,
      bpm: null, beatsPerBar: null, spotifyTrackId: "", referenceVideos: [],
    });
  });

  it("keeps what is typed while the import is still loading, and doesn't take a key picked then as the band's own", async () => {
    let arrive = (_: unknown) => {};
    await edit({ originalKey: "", bandKey: "" });
    mocked.importSong.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    type("Link", UG);
    press("Import");
    type("Title", "Typed meanwhile");
    type("Original key", "G");
    await act(async () => arrive(page));
    expect(await patched()).toEqual({
      title: "Typed meanwhile", sourceUrl: UG, originalKey: "B", bandKey: "B", capo: 2, content: ODD,
    });
  });

  it("keeps an import that arrives just before a key is picked, even if it isn't on screen yet", async () => {
    let arrive = (_: unknown) => {};
    await edit({});
    mocked.importSong.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    type("Link", UG);
    press("Import");
    await act(async () => {
      arrive(page);
      await new Promise((resolve) => setTimeout(resolve));
      // Nothing is drawn until act ends, so the page still shows the form from before the import.
      expect(screen.getByLabelText("Capo")).toHaveValue(0);
      type("Original key", "D");
    });
    expect(screen.getByLabelText("Original key")).toHaveValue("D");
    expect(screen.getByLabelText("Capo")).toHaveValue(2);
    expect(await patched()).toMatchObject({ originalKey: "D", capo: 2, content: ODD });
  });

  it("leaves without asking when only spaces were added, which count as unsaved but aren't sent", async () => {
    await edit({});
    type("Title", "Stored ");
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    press("Save");
    expect(await screen.findByText("song page")).toBeInTheDocument();
    expect(asked()).toBeNull();
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("offers a stored key that isn't in the usual list", async () => {
    await edit({ originalKey: "Cb", bandKey: "Cb" });
    expect(screen.getByLabelText("Original key")).toHaveValue("Cb");
  });
});

describe("SongFormPage when an answer comes late, or not at all", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const theirs = { ...stored, title: "Their title", updatedAt: "y" };
  const conflict = (over = {}) => new ApiError(409, "Someone else changed this song. Reload to see their changes.", { ...theirs, ...over });

  async function edit(over = {}) {
    mocked.getSong.mockImplementation(async (id: string) => ({ ...stored, ...over, id, title: id === "s1" ? "Stored" : "Second" }));
    const router = renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    return router;
  }

  async function confirmDelete() {
    press("Delete song");
    await answer("Delete song");
  }

  it("leaves the page the band member went to alone when a save is done late", async () => {
    const saved = later();
    mocked.updateSong.mockReturnValue(saved.promise);
    const router = await edit();
    type("Title", "Mine");
    press("Save");
    await act(() => router.navigate("/tracks"));
    await answer("Leave without saving");
    await saved.answer(stored);
    expect(router.state.location.pathname).toBe("/tracks");
  });

  it("goes on to the page the band member pressed, when a save is done while it asks", async () => {
    const saved = later();
    mocked.updateSong.mockReturnValue(saved.promise);
    const router = await edit();
    type("Title", "Mine");
    press("Save");
    await act(() => router.navigate("/tracks"));
    expect(asked()).not.toBeNull();
    await saved.answer({ ...stored, title: "Mine" });
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/tracks");
  });

  it("goes to the list, not to the page pressed, when a delete is done while it asks", async () => {
    const deleted = later();
    mocked.deleteSong.mockReturnValue(deleted.promise);
    const router = await edit();
    type("Title", "Mine");
    await confirmDelete();
    await act(() => router.navigate("/songs/s1"));
    expect(asked()).not.toBeNull();
    await deleted.answer(undefined);
    expect(asked()).toBeNull();
    expect(router.state.location.pathname).toBe("/songs");
  });

  it("leaves it alone when a new song is added late", async () => {
    const made = later();
    mocked.createSong.mockReturnValue(made.promise);
    const router = renderForm();
    type("Title", "Mine");
    press("Save");
    await act(() => router.navigate("/tracks"));
    await answer("Leave without saving");
    await made.answer(stored);
    expect(router.state.location.pathname).toBe("/tracks");
  });

  it("leaves it alone when a delete is done late", async () => {
    const deleted = later();
    mocked.deleteSong.mockReturnValue(deleted.promise);
    const router = await edit();
    await confirmDelete();
    await act(() => router.navigate("/tracks"));
    await deleted.answer(undefined);
    expect(router.state.location.pathname).toBe("/tracks");
  });

  it.each([
    { pressed: "Import", fails: mocked.importSong, left: false },
    { pressed: "Import", fails: mocked.importSong, left: true },
    { pressed: "Save", fails: mocked.updateSong, left: false },
    { pressed: "Save", fails: mocked.updateSong, left: true },
  ])("moves the page to where it says that $pressed failed, unless it was left meanwhile (left: $left)", async ({ pressed, fails, left }) => {
    const sent = later();
    fails.mockReturnValue(sent.promise);
    const router = await edit();
    type("Link", "https://example.com");
    press(pressed);
    if (left) {
      await act(() => router.navigate("/tracks"));
      await answer("Leave without saving");
    }
    await sent.fail(new ApiError(500, "It failed"));
    expect(vi.mocked(window.scrollTo).mock.calls).toEqual(left ? [] : [[0, 0]]);
  });

  it("can't be saved while it is being deleted", async () => {
    const deleted = later();
    mocked.deleteSong.mockReturnValue(deleted.promise);
    await edit();
    await confirmDelete();
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    await deleted.fail(new ApiError(500, "Could not delete"));
    expect(screen.getByRole("button", { name: "Save" })).not.toHaveAttribute("aria-disabled");
  });

  it("doesn't call a song deleted that was never added", async () => {
    renderForm();
    press("Paste chords");
    type("Title", "New one");
    mocked.createSong.mockRejectedValue(new ApiError(404, "Not found"));
    press("Save");
    expect(await screen.findByRole("alert")).not.toHaveTextContent("deleted");
  });

  it.each([
    ["without signal", new ApiError(0, "Can't reach the server. Check your connection."), "You need a connection to save a song."],
    ["when the answer can't be read", new SyntaxError("Unexpected token '<'"), "Something went wrong. Try again."],
    ["when it was deleted meanwhile", new ApiError(404, "song not found"), "This song was deleted."],
  ])("says why a save failed %s, and keeps what was typed", async (_when, error, words) => {
    mocked.updateSong.mockRejectedValue(error);
    await edit();
    type("Title", "Mine");
    press("Save");
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect(screen.getByLabelText("Title")).toHaveValue("Mine");
  });

  it.each([
    ["without signal", new ApiError(0, "Can't reach the server. Check your connection."), "You need a connection to delete a song."],
    ["when the answer can't be read", new SyntaxError("Unexpected token '<'"), "Something went wrong. Try again."],
    ["when it was deleted meanwhile", new ApiError(404, "song not found"), "This song was deleted."],
  ])("says why a delete failed %s", async (_when, error, words) => {
    mocked.deleteSong.mockRejectedValue(error);
    await edit();
    await confirmDelete();
    expect((await screen.findByRole("alert")).textContent).toBe(words);
  });

  it.each([
    ["without signal", new ApiError(0, "Can't reach the server. Check your connection."), "You need a connection to import chords."],
    ["when the answer can't be read", new SyntaxError("Unexpected token '<'"), "Something went wrong. Try again."],
  ])("says why an import failed %s", async (_when, error, words) => {
    mocked.importSong.mockRejectedValue(error);
    await edit();
    type("Link", "https://example.com");
    press("Import");
    expect((await screen.findByRole("alert")).textContent).toBe(words);
  });

  it("keeps a conflict and its Reload apart from an import and a delete that fail after it", async () => {
    mocked.updateSong.mockRejectedValue(conflict());
    mocked.importSong.mockRejectedValue(new ApiError(422, "Couldn't read that page."));
    mocked.deleteSong.mockRejectedValue(new ApiError(500, "Could not delete"));
    await edit();
    type("Title", "Mine");
    press("Save");
    await screen.findByText(/Someone else changed this song/);
    type("Link", "https://example.com");
    press("Import");
    expect((await screen.findByText("Couldn't read that page.")).querySelector("button")).toBeNull();
    await confirmDelete();
    expect((await screen.findByText("Could not delete")).querySelector("button")).toBeNull();
    expect(screen.getByText(/Someone else changed this song/)).toBeInTheDocument();
    press("Reload");
    expect(screen.getByLabelText("Title")).toHaveValue("Their title");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  const videos = (...ids: string[]) => ({ referenceVideos: ids.map((videoId) => ({ videoId, start: 0, title: videoId })) });
  it.each([
    { theirs: "fewer videos", stored: videos("aaaaaaaaaaa") },
    { theirs: "more videos", stored: videos("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc") },
    { theirs: "as many as there is room for", stored: videos("aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd", "eeeeeeeeeee") },
    { theirs: "no videos", stored: videos() },
  ])("goes on from the heading after Reload when their version has $theirs", async ({ stored: theirs }) => {
    mocked.updateSong.mockRejectedValue(conflict(theirs));
    await edit(videos("aaaaaaaaaaa", "bbbbbbbbbbb"));
    type("Title", "Mine");
    press("Save");
    const reload = await screen.findByRole("button", { name: "Reload" });
    reload.focus();
    fireEvent.click(reload);
    expect(screen.queryAllByLabelText(/^Video title/)).toHaveLength(theirs.referenceVideos.length);
    expect(screen.getByRole("heading", { name: "Edit song" })).toHaveFocus();
  });

  it("holds Reload back while an import is on its way, and Save not", async () => {
    const found = later();
    mocked.updateSong.mockRejectedValue(conflict());
    mocked.importSong.mockReturnValue(found.promise);
    await edit();
    type("Title", "Mine");
    press("Save");
    await screen.findByRole("button", { name: "Reload" });
    type("Link", "https://example.com");
    press("Import");
    expect(screen.getByRole("button", { name: "Reload" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Save" })).not.toHaveAttribute("aria-disabled");
    await found.answer({ title: "", artist: "", originalKey: "", capo: 0, content: "", sourceUrl: "https://example.com" });
    expect(screen.getByRole("button", { name: "Reload" })).not.toHaveAttribute("aria-disabled");
  });

  it("holds Reload back while a delete is on its way", async () => {
    const deleted = later();
    mocked.updateSong.mockRejectedValue(conflict());
    mocked.deleteSong.mockReturnValue(deleted.promise);
    await edit();
    type("Title", "Mine");
    press("Save");
    await screen.findByRole("button", { name: "Reload" });
    await confirmDelete();
    expect(screen.getByRole("button", { name: "Reload" })).toHaveAttribute("aria-disabled", "true");
    await deleted.fail(new ApiError(500, "Could not delete"));
    expect(screen.getByRole("button", { name: "Reload" })).not.toHaveAttribute("aria-disabled");
  });

  it("keeps one song's answers off another song's form", async () => {
    const saved = later();
    mocked.updateSong.mockReturnValue(saved.promise);
    const router = await edit();
    type("Title", "Mine");
    press("Save");
    await act(() => router.navigate("/songs/s2/edit"));
    await answer("Leave without saving");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Second"));
    expect(screen.getByRole("button", { name: "Save" })).not.toHaveAttribute("aria-disabled");
    await saved.fail(conflict());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Title")).toHaveValue("Second");
  });
});

describe("SongFormPage saving again after it failed", () => {
  it("leaves why where it is until the answer, so Save doesn't move, and says it anew", async () => {
    mocked.createSong.mockRejectedValueOnce(new ApiError(500, "The server is down."));
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const first = await screen.findByRole("alert");
    const { promise, fail } = later();
    mocked.createSong.mockReturnValue(promise as never);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toBe(first);
    await fail(new ApiError(500, "The server is down."));
    expect(screen.getByRole("alert")).toHaveTextContent("The server is down.");
    expect(screen.getByRole("alert")).not.toBe(first);
  });
});
