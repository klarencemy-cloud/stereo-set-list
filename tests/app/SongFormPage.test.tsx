import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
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
import { UNSAVED_MESSAGE } from "../../src/app/components/useUnsavedChanges";
import { clearSongCache } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";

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
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText("Couldn't read that page. Paste the chords instead.")).toBeInTheDocument();
    expect(screen.getByLabelText("Chords")).toBeVisible();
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
    expect(save).toBeDisabled();
    const text = "G       C\nHello there";
    fireEvent.change(screen.getByLabelText("Chords"), { target: { value: text } });
    fireEvent.change(screen.getByLabelText("Original key"), { target: { value: "G" } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    expect(save).toBeEnabled();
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

  it("deletes the song after confirming and goes to the song list", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.deleteSong.mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Stored"));
    expect(mocked.deleteSong).toHaveBeenCalledWith("s1");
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
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("This also deletes its recording."));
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

  it("clears the band key when an original song's key is removed", async () => {
    mocked.getSong.mockResolvedValue({ ...stored, originalKey: "G", bandKey: "A", trackId: "t1" });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Original key")).toHaveValue("G"));
    fireEvent.change(screen.getByLabelText("Original key"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0][1]).toMatchObject({ originalKey: "", bandKey: "" });
  });

  it("saves a song that is not an original with no key yet", async () => {
    mocked.getSong.mockResolvedValue({ ...stored, originalKey: "", bandKey: "" });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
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

  // Forgetting cached copies after a save or delete is api.ts's job now: see tests/app/api.test.ts.

  it("does nothing when the delete is not confirmed", async () => {
    mocked.getSong.mockResolvedValue(stored);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
    expect(mocked.deleteSong).not.toHaveBeenCalled();
  });

  it("shows an error when the delete fails", async () => {
    mocked.getSong.mockResolvedValue(stored);
    mocked.deleteSong.mockRejectedValue(new ApiError(500, "Could not delete"));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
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

    it("leaves the stored content alone when Chords is not touched, even if it does not round-trip", async () => {
      const odd = "[ch]Am[/ch] intro riff";
      mocked.getSong.mockResolvedValue({ ...stored, content: odd });
      mocked.updateSong.mockResolvedValue({ ...stored });
      renderEdit();
      await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
      expect(mocked.updateSong.mock.calls[0][1]).not.toHaveProperty("content");
    });

    it("sends the edited chords as markup", async () => {
      mocked.getSong.mockResolvedValue(stored);
      mocked.updateSong.mockResolvedValue({ ...stored });
      renderEdit();
      await waitFor(() => expect(screen.getByLabelText("Chords")).toHaveValue("G"));
      fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "A" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
      expect(mocked.updateSong.mock.calls[0][1].content).toBe("[ch]A[/ch]");
    });

    it("keeps the current chords when the box is emptied", async () => {
      mocked.getSong.mockResolvedValue(stored);
      mocked.updateSong.mockResolvedValue({ ...stored });
      renderEdit();
      await waitFor(() => expect(screen.getByLabelText("Chords")).toHaveValue("G"));
      fireEvent.change(screen.getByLabelText("Chords"), { target: { value: "" } });
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
      expect(mocked.updateSong.mock.calls[0][1]).not.toHaveProperty("content");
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
      const confirm = vi.spyOn(window, "confirm");
      const router = await loadEdit();
      await act(() => router.navigate("/songs"));
      expect(confirm).not.toHaveBeenCalled();
      expect(await screen.findByText("songs list")).toBeInTheDocument();
    });

    it("asks first when changed, and stays if you cancel", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const router = await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      await act(() => router.navigate("/songs"));
      expect(confirm).toHaveBeenCalledWith(UNSAVED_MESSAGE);
      expect(screen.getByLabelText("Title")).toHaveValue("Changed");
      expect(screen.queryByText("songs list")).not.toBeInTheDocument();
    });

    it("leaves when you confirm", async () => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      const router = await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      await act(() => router.navigate("/songs"));
      expect(await screen.findByText("songs list")).toBeInTheDocument();
    });

    it("asks first on a new song once something is typed", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const router = renderForm();
      await act(() => router.navigate("/songs"));
      expect(confirm).not.toHaveBeenCalled();
      await act(() => router.navigate("/songs/new"));
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Draft" } });
      await act(() => router.navigate("/songs"));
      expect(confirm).toHaveBeenCalledWith(UNSAVED_MESSAGE);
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
      const confirm = vi.spyOn(window, "confirm");
      mocked.updateSong.mockResolvedValue({ ...stored, title: "Changed" });
      await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(await screen.findByText("song page")).toBeInTheDocument();
      expect(confirm).not.toHaveBeenCalled();
    });

    it("Delete on a changed form goes to the list with only the delete confirmation", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      mocked.deleteSong.mockResolvedValue(undefined);
      await loadEdit();
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Changed" } });
      fireEvent.click(screen.getByRole("button", { name: "Delete song" }));
      expect(await screen.findByText("songs list")).toBeInTheDocument();
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(confirm).not.toHaveBeenCalledWith(UNSAVED_MESSAGE);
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
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(screen.getByLabelText("Title")).toHaveValue("Their title");
    expect(screen.queryByRole("alert")).toBeNull();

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

  it("saves the imported chords with the band key set to the new key", async () => {
    await editAndImport(fromPlaylist);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    // Title and artist are unchanged, so they aren't sent.
    expect(mocked.updateSong.mock.calls[0][1]).toEqual({
      originalKey: "B", bandKey: "B", capo: 2, sourceUrl: UG, content: imported.content,
    });
  });

  it("keeps a band key the band already chose", async () => {
    await editAndImport({ ...fromPlaylist, originalKey: "G", bandKey: "A" });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    const patch = mocked.updateSong.mock.calls[0][1];
    expect(patch.originalKey).toBe("B");
    expect(patch).not.toHaveProperty("bandKey"); // unchanged: the server keeps A
  });

  it("keeps both keys when the UG page has no key", async () => {
    mocked.getSong.mockResolvedValue({ ...fromPlaylist, originalKey: "G", bandKey: "A" });
    mocked.importSong.mockResolvedValue({ ...imported, originalKey: "" });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Original key")).toHaveValue("G"));
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: UG } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByLabelText("Capo")).toHaveValue(2));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    const patch = mocked.updateSong.mock.calls[0][1];
    expect(patch.content).toBe(imported.content);
    expect(patch).not.toHaveProperty("originalKey");
    expect(patch).not.toHaveProperty("bandKey");
  });

  it("counts as unsaved until saved", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const router = await editAndImport(fromPlaylist);
    await act(() => router.navigate("/songs"));
    expect(confirm).toHaveBeenCalledWith(UNSAVED_MESSAGE);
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
  it("saves an empty tempo as null on a new song", async () => {
    mocked.createSong.mockResolvedValue({ id: "s2" });
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    expect(screen.getByLabelText("Tempo (BPM)")).toHaveValue(null);
    expect(screen.getByLabelText("Beats per bar")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.createSong).toHaveBeenCalledTimes(1));
    expect(mocked.createSong.mock.calls[0][0]).toMatchObject({ bpm: null, beatsPerBar: null });
  });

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

  it("shows an older song with no tempo fields as blank, and doesn't send them", async () => {
    // `stored` has no bpm or beatsPerBar at all, like a copy saved before they existed.
    mocked.getSong.mockResolvedValue({ ...stored });
    mocked.updateSong.mockResolvedValue({ ...stored, id: "s1" });
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(screen.getByLabelText("Tempo (BPM)")).toHaveValue(null);
    expect(screen.getByLabelText("Beats per bar")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Beats per bar"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0]).toEqual(["s1", { beatsPerBar: 6 }, "x"]);
  });

  it("won't save a tempo out of range", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    fireEvent.change(screen.getByLabelText("Tempo (BPM)"), { target: { value: "500" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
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

  it("clears the link when the box is emptied", async () => {
    await edit({ spotifyTrackId: ID });
    fireEvent.change(screen.getByLabelText("Spotify link"), { target: { value: "  " } });
    save();
    await waitFor(() => expect(mocked.updateSong).toHaveBeenCalledTimes(1));
    expect(mocked.updateSong.mock.calls[0]).toEqual(["s1", { spotifyTrackId: "" }, "x"]);
  });

  it("refuses an album or playlist link and keeps what was typed", async () => {
    await edit();
    const album = `https://open.spotify.com/album/${ID}`;
    fireEvent.change(screen.getByLabelText("Spotify link"), { target: { value: album } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText(/one song's link/)).toBeInTheDocument();
    expect(screen.getByLabelText("Spotify link")).toHaveValue(album);
  });

  it("says how to get a link that works when a short spotify.link link is pasted", async () => {
    await edit();
    const short = "https://spotify.link/AbC123xYz";
    fireEvent.change(screen.getByLabelText("Spotify link"), { target: { value: short } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText(/short spotify\.link links can't be read here/i)).toBeInTheDocument();
    expect(screen.queryByText(/one song's link/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Spotify link")).toHaveValue(short);
  });

  it("sends an empty link for a new song with none", async () => {
    mocked.createSong.mockResolvedValue({ id: "s2" });
    renderForm();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Hello" } });
    save();
    await waitFor(() => expect(mocked.createSong).toHaveBeenCalledTimes(1));
    expect(mocked.createSong.mock.calls[0][0].spotifyTrackId).toBe("");
  });
});

describe("SongFormPage reference videos", () => {
  const A = "dQw4w9WgXcQ";
  const B = "9bZkp7q19f0";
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
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(mocked.lookupVideo).not.toHaveBeenCalled();
    expect(titles()).toEqual(["Live"]);
    expect(screen.getByText(SAVE_HINT)).toBeInTheDocument();
    paste("");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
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
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(mocked.lookupVideo).not.toHaveBeenCalled();
  });

  it("stops offering the link box at 5 videos", async () => {
    const five = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd", "eeeeeeeeeee"].map((videoId) => ({
      videoId, start: 0, title: videoId,
    }));
    await edit({ referenceVideos: five });
    expect(screen.queryByLabelText("YouTube link")).not.toBeInTheDocument();
    expect(screen.getByText(/up to 5 videos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove video 5" }));
    expect(screen.getByLabelText("YouTube link")).toBeInTheDocument();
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

  it("says Not saved yet once something changed, and Cancel goes back", async () => {
    const router = renderForm();
    expect(screen.queryByText("Not saved yet")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/songs");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New" } });
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("link", { name: "Cancel" }));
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
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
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
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("when the song can't load, says so and tries again, never offering a blank form over the song", async () => {
    mocked.getSong.mockRejectedValueOnce(new ApiError(0, "Can't reach the server. Check your connection."));
    renderEdit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server.");
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    mocked.getSong.mockResolvedValue(stored);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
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

  it("keeps a band key the band had chosen", async () => {
    expect(await correctTo("G", { originalKey: "C", bandKey: "D" })).toEqual({ originalKey: "G" });
  });

  it("keeps the chosen band key even when a passing choice happens to match it", async () => {
    mocked.getSong.mockResolvedValue({ ...stored, originalKey: "C", bandKey: "D" });
    mocked.updateSong.mockResolvedValue(stored);
    renderEdit();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Stored"));
    const select = screen.getByLabelText("Original key");
    fireEvent.change(select, { target: { value: "D" } });
    fireEvent.change(select, { target: { value: "G" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateSong.mock.calls[0][1]).toEqual({ originalKey: "G" }));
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
    expect(save()).toBeEnabled();
    expect(save()).not.toHaveAccessibleDescription();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "  " } });
    expect(screen.getByText(NEEDS_TITLE)).toBeInTheDocument();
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

  it("on a new song, chords pasted after an import replace it, and emptying the box brings it back", async () => {
    await addFromLink();
    press("Paste chords");
    expect(screen.getByLabelText("Chords")).toHaveValue("");
    type("Chords", "G\nHello");
    expect(screen.getByTestId("preview")).toHaveTextContent("Hello");
    type("Chords", " ");
    expect(screen.getByTestId("preview")).toHaveTextContent("intro riff");
    type("Chords", "G\nHello");
    expect((await created()).content).toBe(markupFromPlainText("G\nHello"));
  });

  it("while editing, emptying the box after an import still sends the imported chords", async () => {
    await edit({});
    mocked.importSong.mockResolvedValue(page);
    type("Link", UG);
    press("Import");
    await waitFor(() => expect(screen.getByLabelText("Capo")).toHaveValue(2));
    type("Chords", "");
    expect((await patched()).content).toBe(ODD);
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

  it("sends an import that reads the same but is stored differently, though it isn't shown as unsaved", async () => {
    await edit({ content: "Am intro riff", sourceUrl: UG, originalKey: "B", bandKey: "B", capo: 2 });
    mocked.importSong.mockResolvedValue(page);
    press("Import");
    await waitFor(() => expect(screen.getByRole("button", { name: "Import" })).toBeEnabled());
    expect(screen.getByTestId("preview").querySelector(".chord")).toHaveTextContent("Am");
    expect(screen.queryByText("Not saved yet")).not.toBeInTheDocument();
    expect(await patched()).toEqual({ content: ODD });
  });

  it("shows spaces added to a title as unsaved, but has nothing to send", async () => {
    await edit({});
    type("Title", "Stored ");
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    press("Save");
    expect(await screen.findByText("song page")).toBeInTheDocument();
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("offers a stored key that isn't in the usual list", async () => {
    await edit({ originalKey: "Cb", bandKey: "Cb" });
    expect(screen.getByLabelText("Original key")).toHaveValue("Cb");
  });
});
