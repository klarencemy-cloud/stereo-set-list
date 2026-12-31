import { useLayoutEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { act, cleanup, render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: {
      listGigs: vi.fn(),
      getGig: vi.fn(),
      updateGig: vi.fn(),
      deleteGig: vi.fn(),
      listSongs: vi.fn(),
      getSong: vi.fn(),
      importSongs: vi.fn(),
      readPlaylist: vi.fn(),
      uploadCover: vi.fn(),
    },
  };
});

// The phone's shrinking needs a real canvas, which the test browser doesn't have.
vi.mock("../../src/app/cover", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/cover")>("../../src/app/cover");
  return { ...actual, shrinkPhoto: vi.fn(async () => new Blob(["small"], { type: "image/jpeg" })) };
});

vi.mock("../../src/app/offline", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/offline")>("../../src/app/offline");
  return { ...actual, canSaveOffline: vi.fn(() => false), saveGigForOffline: vi.fn() };
});

import { UUID } from "../../netlify/functions/lib/checks";
import { api, ApiError } from "../../src/app/api";
import { shrinkPhoto } from "../../src/app/cover";
import { NO_STORAGE, NOT_READY, canSaveOffline, saveGigForOffline } from "../../src/app/offline";
import { FROM_CALENDAR } from "../../src/app/calendarPlace";
import GigPage from "../../src/app/pages/GigPage";
import { clearLists, loadList, peekList } from "../../src/app/listCache";
import { loadGigAndSongs, clearSongCache, rememberGig } from "../../src/app/songCache";
import { COULD_NOT_READ_PHOTO, type Gig } from "../../src/shared/types";
import { PHONE_LAYOUT } from "../../src/app/media";
import { later } from "./later";
import { fakeSwitch } from "./media";
import { answer, asked, pressEscape, waysToSayNo } from "./question";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const mk = (id: string, title: string, bandKey: string) => ({
  id, title, artist: "A", sourceUrl: null, originalKey: bandKey, bandKey, capo: 0, content: "", updatedAt: "x",
});
const sl = (...ids: string[]) => ids.map((songId) => ({ type: "song" as const, songId }));
const songs = [mk("s1", "Alpha", "A"), mk("s2", "Beta", "C"), mk("s3", "Gamma", "E")];
const gig = {
  id: "g1", name: "Winter Show", date: "2026-12-20", setlist: sl("s1", "s2"), songIds: ["s1", "s2"], updatedAt: "v1",
};

const conflict = (current: object) =>
  new ApiError(409, "Someone else changed this gig. Reload to see their changes.", current);
/** The gig as a bandmate saved it: other songs, one of them (s9) not on this phone yet. */
const theirGig = { ...gig, setlist: sl("s3", "s9"), songIds: ["s3", "s9"], updatedAt: "v2" };

/** What a setlist row reads as, without its note and its "No chords yet". */
function rowReads(row: Element) {
  const copy = row.cloneNode(true) as Element;
  for (const aside of copy.querySelectorAll(".badge, .setlist-note")) aside.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * A setlist row by its number, title and key ("1. Alpha — Key: A"). They are separate elements, so this matches
 * the whole row's text.
 */
const setlistRow = (text: string) => (own: string, el: Element | null) =>
  own.trim() === text || (!!el?.matches(".setlist-row, .setlist-line") && rowReads(el) === text);

const saveSetlist = () => fireEvent.click(screen.getByRole("button", { name: "Save setlist" }));

/** An edit-mode row (a song or a break), found through its drag handle. */
const rowOf = (dragLabel: string) => screen.getByRole("button", { name: dragLabel }).closest("li") as HTMLElement;

/** The page in a data router, as the app has: its warning before leaving with unsaved changes needs one. */
function renderGig(state?: unknown) {
  const router = createMemoryRouter(
    [
      { path: "/gigs/:id", element: <GigPage /> },
      { path: "/songs/:id", element: <div>song page</div> },
      { path: "/", element: <div>home</div> },
      { path: "/calendar", element: <div>the calendar</div> },
    ],
    { initialEntries: [{ pathname: "/gigs/g1", state }] },
  );
  return render(<RouterProvider router={router} />);
}

/** Winter Show (g1), from which the test can go on to Spring Show (g2). */
function renderTwoGigs() {
  mocked.getGig.mockImplementation(async (id: string) => ({ ...gig, id, name: id === "g1" ? "Winter Show" : "Spring Show" }));
  const router = createMemoryRouter([{ path: "/gigs/:id", element: <GigPage /> }], { initialEntries: ["/gigs/g1"] });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.getGig.mockResolvedValue({ ...gig });
  mocked.listSongs.mockResolvedValue(songs.map((s) => ({ ...s })));
  mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch }));
});

describe("GigPage playlist import", () => {
  const newSong = { ...mk("s9", "Yellow", ""), artist: "Coldplay" };

  async function openAndLoad(tracks: { title: string; artist: string }[]) {
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks, truncated: false });
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    await screen.findByText("Friday");
  }

  it("marks tracks already in the setlist and adds the rest to the end, in order", async () => {
    mocked.importSongs.mockResolvedValue([songs[2], newSong]);
    await openAndLoad([
      { title: "Alpha", artist: "A" },
      { title: "Gamma", artist: "A" },
      { title: "Yellow", artist: "Coldplay" },
    ]);
    const alpha = within(screen.getByRole("region", { name: "Import Playlist" })).getByText("Alpha").closest("label")!;
    expect(within(alpha).getByText("in setlist")).toBeInTheDocument();
    expect(within(alpha).getByRole("checkbox")).toBeDisabled();
    fireEvent.click(await screen.findByRole("button", { name: "Add 2 songs" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(1));
    expect(mocked.importSongs).toHaveBeenCalledWith([{ title: "Gamma", artist: "A" }, { title: "Yellow", artist: "Coldplay" }], expect.stringMatching(UUID));
    expect(mocked.updateGig.mock.calls[0][1]).toEqual({ setlist: sl("s1", "s2", "s3", "s9") });
    expect(await screen.findByText(setlistRow("4. Yellow — Key: ?"))).toBeInTheDocument();
    expect(screen.queryByLabelText("Spotify playlist")).not.toBeInTheDocument();
  });

  it("can't add when nothing is ticked", async () => {
    await openAndLoad([{ title: "Alpha", artist: "A" }]);
    expect(screen.getByRole("button", { name: "Add songs" })).toBeDisabled();
  });

  it("keeps the panel and its ticks when the setlist can't be saved", async () => {
    mocked.importSongs.mockResolvedValue([newSong]);
    mocked.updateGig.mockRejectedValue(new ApiError(400, "a setlist can hold at most 100 songs"));
    await openAndLoad([{ title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(await screen.findByText("a setlist can hold at most 100 songs")).toBeInTheDocument();
    expect(within(screen.getByText("Yellow").closest("label")!).getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("button", { name: "Add 1 song" })).toBeEnabled();
  });

  it("counts the songs taken out in Edit setlist, not saved yet, when more are added", async () => {
    const others = Array.from({ length: 99 }, (_, i) => mk(`o${i}`, `Other ${i}`, "C"));
    mocked.listSongs.mockResolvedValue([...songs, ...others]);
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s1", ...others.map((s) => s.id)) });
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /^Gamma/ }));
    expect(screen.getByText("This setlist is full, so no more songs fit.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 1 song" })).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(screen.getByRole("button", { name: "Remove Other 0" }));
    expect(screen.queryByText(/no more songs fit/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add 1 song" })).not.toHaveAttribute("aria-disabled");
  });

  it("adds nothing while the ticked songs don't fit in the setlist, and says how many do", async () => {
    // Alpha and Beta are in the setlist, with 96 other songs: room for two more.
    const others = Array.from({ length: 96 }, (_, i) => mk(`o${i}`, `Other ${i}`, "C"));
    mocked.listSongs.mockResolvedValue([...songs, ...others]);
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s1", "s2", ...others.map((s) => s.id)) });
    mocked.importSongs.mockResolvedValue([songs[2], newSong]);
    await openAndLoad([
      { title: "Alpha", artist: "A" },
      { title: "Gamma", artist: "A" },
      { title: "Yellow", artist: "Coldplay" },
      { title: "Clocks", artist: "Coldplay" },
    ]);
    const box = (text: string) => within(screen.getByText(text).closest("label")!).getByRole("checkbox");
    fireEvent.click(screen.getByRole("button", { name: "Add 3 songs" }));
    expect(mocked.importSongs).not.toHaveBeenCalled();
    expect(mocked.updateGig).not.toHaveBeenCalled();
    expect(screen.getByText("Only 2 more songs fit in this setlist. Untick 1 to go on.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 3 songs" })).toBeDisabled();
    for (const text of ["Gamma", "Yellow", "Clocks"]) expect(box(text)).toBeChecked();

    fireEvent.click(box("Clocks"));
    expect(screen.queryByText(/to go on/)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Add 2 songs" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(1));
    expect(mocked.importSongs.mock.calls[0][0]).toEqual([{ title: "Gamma", artist: "A" }, { title: "Yellow", artist: "Coldplay" }]);
  });

  it("keeps the panel when the songs can't be imported", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(0, "Can't reach the server. Check your connection."));
    await openAndLoad([{ title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(await screen.findByText("Can't reach the server. Check your connection.")).toBeInTheDocument();
    expect(mocked.updateGig).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Spotify playlist")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tells the server which tries are of the same import, and starts anew once the panel is opened again", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(500, "Import is down"));
    const tracks = [{ title: "Yellow", artist: "Coldplay" }];
    await openAndLoad(tracks);
    const send = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Add 1 song" })).toBeEnabled());
      return mocked.importSongs.mock.lastCall![1];
    };
    const first = await send();
    expect(await send()).toBe(first);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    await screen.findByText("Friday");
    expect(await send()).not.toBe(first);
  });

  it("keeps the setlist from being edited while songs are being added, until the import fails", async () => {
    let fail = () => {};
    mocked.importSongs.mockReturnValue(new Promise((_, reject) => (fail = () => reject(new ApiError(500, "Import is down")))));
    await openAndLoad([{ title: "Gamma", artist: "A" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(screen.getByRole("button", { name: "Edit setlist" })).toHaveAttribute("aria-disabled", "true");
    await act(async () => fail());
    expect(screen.getByRole("button", { name: "Edit setlist" })).not.toHaveAttribute("aria-disabled");
  });

  it("Cancel in the setlist editor clears the message of an import that failed, too", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(500, "Import is down"));
    await openAndLoad([{ title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    await screen.findByText("Import is down");
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel setlist changes" }));
    expect(screen.queryByText("Import is down")).toBeNull();
  });

  it("says only why the last try to add the songs failed", async () => {
    mocked.importSongs.mockResolvedValueOnce([newSong]).mockRejectedValueOnce(new ApiError(500, "Import is down"));
    mocked.updateGig.mockRejectedValueOnce(new ApiError(500, "The server is down."));
    await openAndLoad([{ title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    await screen.findByText("The server is down.");
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    await screen.findByText("Import is down");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("says why the songs weren't added only until something else is saved, and keeps their ticks", async () => {
    mocked.importSongs.mockResolvedValue([newSong]);
    mocked.updateGig.mockRejectedValueOnce(new ApiError(500, "The server is down."));
    await openAndLoad([{ title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    await screen.findByText("The server is down.");
    mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch, updatedAt: "v2" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("heading", { name: "Winter Ball" });
    expect(screen.queryByText("The server is down.")).toBeNull();
    expect(within(screen.getByText("Yellow").closest("label")!).getByRole("checkbox")).toBeChecked();
  });

  it("after a conflict, keeps the panel and its ticks with Reload on offer, and Cancel shows their version", async () => {
    mocked.importSongs.mockResolvedValue([newSong]);
    mocked.updateGig.mockRejectedValue(conflict(theirGig));
    await openAndLoad([{ title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(await screen.findByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(within(screen.getByText("Yellow").closest("label")!).getByRole("checkbox")).toBeChecked();
    expect(screen.getByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("GigPage no-chords tag", () => {
  it("marks setlist songs that have no chords yet", async () => {
    mocked.listSongs.mockResolvedValue([
      { ...songs[0], hasChords: false },
      { ...songs[1], hasChords: true },
      { ...songs[2], hasChords: true },
    ]);
    renderGig();
    const row = (await screen.findByText(setlistRow("1. Alpha — Key: A"))).closest("a")!;
    expect(within(row).getByText("No chords yet")).toBeInTheDocument();
    expect(screen.getAllByText("No chords yet")).toHaveLength(1);
  });

  it("is read after the title, then the note, and the key last, as at the end of the row", async () => {
    mocked.listSongs.mockResolvedValue([{ ...songs[0], hasChords: false }]);
    mocked.getGig.mockResolvedValue({ ...gig, setlist: [{ type: "song", songId: "s1", note: "Slow start" }] });
    renderGig();
    const row = (await screen.findByText(setlistRow("1. Alpha — Key: A"))).closest("a")!;
    expect(row.textContent!.replace(/\s+/g, " ")).toBe("1. Alpha No chords yet Slow start — Key: A");
  });
});

describe("GigPage offline saving", () => {
  const canSave = canSaveOffline as unknown as ReturnType<typeof vi.fn>;
  const save = saveGigForOffline as unknown as ReturnType<typeof vi.fn>;
  beforeEach(() => {
    canSave.mockReturnValue(true);
    save.mockReset();
  });
  afterEach(() => canSave.mockReturnValue(false));

  it("hides the button when the browser can't save offline", async () => {
    canSave.mockReturnValue(false);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(screen.queryByRole("button", { name: "Save for offline" })).not.toBeInTheDocument();
  });

  it("is hidden while editing the setlist", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.queryByRole("button", { name: "Save for offline" })).not.toBeInTheDocument();
  });

  it("saves the gig and reports how many songs were saved", async () => {
    let resolve!: (v: unknown) => void;
    save.mockReturnValue(new Promise((r) => (resolve = r)));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Save for offline" }));
    expect(save).toHaveBeenCalledWith("g1");
    // Off, but it keeps the focus.
    expect(screen.getByRole("button", { name: "Saving…" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Saving…" }));
    expect(save).toHaveBeenCalledTimes(1);
    resolve({ saved: 3, total: 3 });
    await waitFor(() => expect(screen.getByText("Saved 3 songs for offline.").closest('[role="status"]')).not.toBeNull());
    expect(screen.getByRole("button", { name: "Save for offline" })).not.toHaveAttribute("aria-disabled");
  });

  it("says when some songs could not be saved", async () => {
    save.mockResolvedValue({ saved: 2, total: 3 });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Save for offline" }));
    await waitFor(() => expect(screen.getByText("Saved 2 of 3 songs. Try again with better signal.").closest('[role="status"]')).not.toBeNull());
    expect(document.querySelector(".note")).not.toHaveClass("good");
  });

  it("shows the not-ready message", async () => {
    save.mockRejectedValue(new Error(NOT_READY));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Save for offline" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_READY);
  });

  it("shows a general error for other failures", async () => {
    save.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Save for offline" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save for offline.");
  });

  it("keeps saying that the storage is full while More opens and closes, and after editing the setlist", async () => {
    save.mockRejectedValue(new Error(NO_STORAGE));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Save for offline" }));
    const full = "Could not save for offline. Not enough storage.";
    expect((await screen.findByRole("alert")).textContent).toBe(full);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(within(document.getElementById("gig-actions")!).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alert").textContent).toBe(full);
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel setlist changes" }));
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(screen.getByRole("alert").textContent).toBe(full);
  });
});

describe("GigPage print setlist", () => {
  const editor = () => screen.getByRole("dialog", { name: "Print editor" });
  const floorSheet = () => within(editor()).getByRole("textbox", { name: "Floor sheet" });
  const floorLines = () => Array.from(floorSheet().children).map((el) => el.textContent);

  async function openFloorSheet() {
    await screen.findByText("1.");
    fireEvent.click(screen.getByRole("button", { name: "Print setlist" }));
    return editor();
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.title = "";
  });

  it("opens the print editor with the titles in capitals and setlist order, without printing yet", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s2", "s1") });
    renderGig();
    await openFloorSheet();
    expect(floorLines()).toEqual(["BETA", "ALPHA"]);
    expect(print).not.toHaveBeenCalled();
  });

  it("leaves deleted songs and set breaks off the floor sheet", async () => {
    mocked.getGig.mockResolvedValue({
      ...gig,
      setlist: [...sl("s1", "gone"), { type: "break", id: "b1", label: "Set 2" }, ...sl("s3")],
    });
    renderGig();
    await openFloorSheet();
    expect(floorLines()).toEqual(["ALPHA", "GAMMA"]);
  });

  it("prints from the editor, naming the PDF after the gig, and stays open", async () => {
    let titleWhilePrinting = "";
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      titleWhilePrinting = document.title;
    });
    renderGig();
    await openFloorSheet();
    fireEvent.click(within(editor()).getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(titleWhilePrinting).toBe("Winter Show – Floor sheet");
    fireEvent(window, new Event("afterprint"));
    expect(document.title).toBe("Winter Show · Stereo Set");
    expect(editor()).toBeInTheDocument();
  });

  it("Download PDF opens the print window and says to pick Save as PDF", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderGig();
    await openFloorSheet();
    fireEvent.click(within(editor()).getByRole("button", { name: "Download PDF" }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(within(editor()).getByRole("status")).toHaveTextContent("Save as PDF");
  });

  it("closes straight away when nothing changed", async () => {
    renderGig();
    await openFloorSheet();
    fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Print editor" })).not.toBeInTheDocument();
  });

  it("asks before throwing away changes, and Keep editing keeps them", async () => {
    renderGig();
    await openFloorSheet();
    floorSheet().firstElementChild!.textContent = "OPENER";
    fireEvent.input(floorSheet());
    const close = () => fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    for (const no of waysToSayNo("Keep editing")) {
      close();
      expect(asked()).toBe("Throw away your changes?Nothing here is saved.Keep editingThrow away");
      await no();
      expect(asked()).toBeNull();
      expect(floorLines()).toEqual(["OPENER", "BETA"]);
    }
    await pressEscape();
    await answer("Throw away");
    expect(screen.queryByRole("dialog", { name: "Print editor" })).not.toBeInTheDocument();
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("Reset puts the floor sheet back the way it opened", async () => {
    renderGig();
    await openFloorSheet();
    floorSheet().firstElementChild!.textContent = "OPENER";
    fireEvent.input(floorSheet());
    fireEvent.click(within(editor()).getByRole("button", { name: "Reset" }));
    expect(floorLines()).toEqual(["ALPHA", "BETA"]);
    // Back as it opened: Close no longer asks.
    fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Print editor" })).not.toBeInTheDocument();
  });

  it("styles the selected words with the floor sheet's tools", async () => {
    const exec = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    renderGig();
    await openFloorSheet();
    const tools = within(editor()).getByRole("toolbar", { name: "Floor sheet tools" });
    expect(within(tools).getByRole("combobox", { name: "Font" })).toBeInTheDocument();
    expect(within(tools).getByRole("combobox", { name: "Size" })).toBeInTheDocument();
    const aligns = ["Align left", "Align centre", "Align right"];
    for (const name of ["Bold", "Italic", "Underline", ...aligns, "Select all", "Reset"]) {
      expect(within(tools).getByRole("button", { name })).toBeInTheDocument();
    }
    // Alignment shows a symbol, not a word; the name is in its tooltip.
    for (const name of aligns) {
      const button = within(tools).getByRole("button", { name });
      expect(button).toHaveAttribute("title", name);
      expect(button.textContent).toBe("");
      expect(button.querySelector("svg")).not.toBeNull();
    }
    // Nothing selected yet: nothing to style, and Close doesn't ask.
    fireEvent.click(within(tools).getByRole("button", { name: "Bold" }));
    expect(exec).not.toHaveBeenCalledWith("bold", false, undefined);
    const range = document.createRange();
    range.selectNodeContents(floorSheet().firstElementChild!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent(document, new Event("selectionchange"));
    fireEvent.click(within(tools).getByRole("button", { name: "Bold" }));
    fireEvent.click(within(tools).getByRole("button", { name: "Align centre" }));
    expect(exec).toHaveBeenCalledWith("bold", false, undefined);
    expect(exec).toHaveBeenCalledWith("justifyCenter", false, undefined);
    fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    expect(asked()).toContain("Throw away");
  });

  it("steps the selected words' size with A− and A+, beside a list of sizes", async () => {
    const exec = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    renderGig();
    await openFloorSheet();
    const tools = within(editor()).getByRole("toolbar", { name: "Floor sheet tools" });
    const size = within(tools).getByRole("combobox", { name: "Size" }) as HTMLSelectElement;
    const bigger = within(tools).getByRole("button", { name: "Bigger text" });
    const smaller = within(tools).getByRole("button", { name: "Smaller text" });
    // Nothing selected: nothing to size.
    fireEvent.click(bigger);
    expect(exec).not.toHaveBeenCalledWith("fontName", false, expect.anything());
    const range = document.createRange();
    range.selectNodeContents(floorSheet().firstElementChild!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent(document, new Event("selectionchange"));
    // The floor sheet starts at 34 pt; A+ goes to the next size in the list.
    expect(size.value).toBe("34");
    fireEvent.click(bigger);
    expect(exec).toHaveBeenCalledWith("fontName", false, expect.anything());
    expect(size.value).toBe("40");
    fireEvent.click(smaller);
    fireEvent.click(smaller);
    expect(size.value).toBe("28");
    fireEvent.change(size, { target: { value: "72" } });
    expect(size.value).toBe("72");
  });

  it("does not count styling with nothing selected as a change", async () => {
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => true), configurable: true });
    renderGig();
    await openFloorSheet();
    fireEvent.click(within(editor()).getByRole("button", { name: "Bold" }));
    fireEvent.click(within(editor()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Print editor" })).not.toBeInTheDocument();
  });

  it("still prints the floor sheet from the browser's own Print, with the editor closed", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s2", "s1") });
    const { container } = renderGig();
    await screen.findByText(setlistRow("1. Beta — Key: C"));
    const fallback = Array.from(container.querySelectorAll(".print-setlist li")).map((li) => li.textContent);
    expect(fallback).toEqual(["BETA", "ALPHA"]);
    fireEvent.click(screen.getByRole("button", { name: "Print setlist" }));
    // While the editor is open, only its pages print.
    expect(container.querySelector(".print-setlist")).toBeNull();
  });

  it("is hidden while editing the setlist", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.queryByRole("button", { name: "Print setlist" })).not.toBeInTheDocument();
  });

  it("is hidden when the setlist is empty", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: [] });
    renderGig();
    await screen.findByText("No songs in the setlist yet.");
    expect(screen.queryByRole("button", { name: "Print setlist" })).not.toBeInTheDocument();
  });
});

describe("GigPage print lyrics", () => {
  const full: Record<string, ReturnType<typeof mk>> = {
    s1: { ...mk("s1", "Alpha", "A"), content: "[Verse]\n[ch]A[/ch]\nalpha words" },
    s2: { ...mk("s2", "Beta", "C"), content: "" },
    s3: { ...mk("s3", "Gamma", "E"), content: "gamma words" },
  };

  beforeEach(() => {
    mocked.getSong.mockImplementation(async (id: string) => ({ ...full[id] }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.title = "";
  });

  const editor = () => screen.getByRole("dialog", { name: "Print editor" });
  const sheets = () => within(editor()).getAllByRole("textbox", { name: /^Lyric sheet: / });
  const sheetTitles = () => sheets().map((s) => s.querySelector(".print-song-title")!.textContent);

  async function openLyrics(version: "Lyrics + chords" | "Lyrics only") {
    await screen.findByText("1.");
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    fireEvent.click(screen.getByRole("button", { name: version }));
    return screen.findByRole("dialog", { name: "Print editor" });
  }

  it("opens every song in setlist order in the editor, skipping breaks and notes, without printing yet", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    mocked.getGig.mockResolvedValue({
      ...gig,
      setlist: [
        { type: "song", songId: "s3" },
        { type: "break", id: "b1", label: "Set 2" },
        { type: "song", songId: "s1", note: "slow" },
        { type: "song", songId: "s2" },
      ],
    });
    renderGig();
    const ed = await openLyrics("Lyrics only");
    expect(sheetTitles()).toEqual(["Gamma", "Alpha", "Beta"]);
    expect(ed).not.toHaveTextContent("Set 2");
    expect(ed).not.toHaveTextContent("slow");
    expect(ed.querySelectorAll(".chord")).toHaveLength(0);
    expect(ed).toHaveTextContent("No lyrics yet");
    expect(print).not.toHaveBeenCalled();
    // The choice closes once the editor opened.
    expect(screen.queryByRole("button", { name: "Lyrics only" })).not.toBeInTheDocument();
  });

  const choice = () => screen.queryByRole("dialog", { name: "Print lyrics" });

  it.each([
    ["its X", () => fireEvent.click(within(choice()!).getByRole("button", { name: "Close" }))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["a press beside it", () => fireEvent.click(document.querySelector(".sheet-backdrop")!)],
  ])("asks which kind in a sheet that %s closes, and goes back to Print lyrics", async (_, close) => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const button = screen.getByRole("button", { name: "Print lyrics" });
    button.focus();
    fireEvent.click(button);
    expect(choice()).toHaveFocus();
    expect(within(choice()!).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Close", "Lyrics + chords", "Lyrics only"]);
    close();
    expect(choice()).toBeNull();
    expect(button).toHaveFocus();
    expect(mocked.getSong).not.toHaveBeenCalled();
  });

  it("says it is preparing, and opens nothing if the sheet was closed meanwhile", async () => {
    const { promise, answer: arrive } = later<object>();
    mocked.getSong.mockReturnValue(promise);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    expect(within(choice()!).queryByText("Preparing…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lyrics only" }));
    expect(within(choice()!).getByRole("status")).toHaveTextContent("Preparing…");
    expect(screen.getByRole("button", { name: "Lyrics + chords" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Lyrics only" })).toBeDisabled();
    fireEvent.click(within(choice()!).getByRole("button", { name: "Close" }));
    await arrive({ ...full.s1 });
    expect(screen.queryByRole("dialog", { name: "Print editor" })).toBeNull();
    // The next one starts afresh.
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    expect(screen.getByRole("button", { name: "Lyrics only" })).toBeEnabled();
  });

  it("gives lyric sheets only a size, a font and Reset", async () => {
    renderGig();
    const ed = await openLyrics("Lyrics + chords");
    expect(ed.querySelectorAll(".chord")).toHaveLength(1);
    const tools = within(ed).getByRole("toolbar", { name: "Lyric sheet tools" });
    expect(within(tools).getByRole("button", { name: "Smaller lyrics" })).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: "Bigger lyrics" })).toBeInTheDocument();
    expect(within(tools).getByRole("combobox", { name: "Lyrics size" })).toHaveValue("14");
    expect(within(tools).getByRole("combobox", { name: "Lyrics font" })).toBeInTheDocument();
    expect(within(tools).getByRole("button", { name: "Reset" })).toBeInTheDocument();
    expect(within(ed).queryByRole("button", { name: "Bold" })).not.toBeInTheDocument();
    expect(within(ed).queryByRole("button", { name: "Align centre" })).not.toBeInTheDocument();
  });

  it("changes the size and font of only the song you're working on", async () => {
    renderGig();
    const ed = await openLyrics("Lyrics + chords");
    const [alpha, beta] = sheets();
    const body = (s: HTMLElement) => s;
    expect(body(alpha).style.fontSize).toBe("14pt");
    fireEvent.focus(beta);
    fireEvent.click(within(ed).getByRole("button", { name: "Bigger lyrics" }));
    expect(body(beta).style.fontSize).toBe("16pt");
    expect(body(alpha).style.fontSize).toBe("14pt");
    const font = within(ed).getByRole("combobox", { name: "Lyrics font" }) as HTMLSelectElement;
    fireEvent.change(font, { target: { value: font.options[1].value } });
    expect(body(beta).style.fontFamily).not.toBe(body(alpha).style.fontFamily);
  });

  it("offers only fixed-width fonts with chords, and any font for lyrics only", async () => {
    renderGig();
    let ed = await openLyrics("Lyrics + chords");
    const fonts = () =>
      Array.from((within(editor()).getByRole("combobox", { name: "Lyrics font" }) as HTMLSelectElement).options).map(
        (o) => o.textContent,
      );
    expect(fonts()).not.toContain("Arial");
    fireEvent.click(within(ed).getByRole("button", { name: "Close" }));
    ed = await openLyrics("Lyrics only");
    expect(fonts()).toContain("Arial");
  });

  it("names the PDF after the gig", async () => {
    let titleWhilePrinting = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      titleWhilePrinting = document.title;
    });
    renderGig();
    const ed = await openLyrics("Lyrics only");
    fireEvent.click(within(ed).getByRole("button", { name: "Print" }));
    expect(titleWhilePrinting).toBe("Winter Show – Lyric sheets");
  });

  it("shows an error and keeps the choice open when a song can't load", async () => {
    mocked.getSong.mockRejectedValue(new ApiError(500, "down"));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    fireEvent.click(screen.getByRole("button", { name: "Lyrics only" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the lyrics to print");
    expect(screen.queryByRole("dialog", { name: "Print editor" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lyrics only" })).toBeInTheDocument();
  });

  it("is hidden while editing the setlist", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.queryByRole("button", { name: "Print lyrics" })).not.toBeInTheDocument();
  });

  it("is hidden when the setlist is empty", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: [] });
    renderGig();
    await screen.findByText("No songs in the setlist yet.");
    expect(screen.queryByRole("button", { name: "Print lyrics" })).not.toBeInTheDocument();
  });
});

describe("GigPage", () => {
  it("makes Edit setlist the main button while the setlist has no songs", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: [] });
    renderGig();
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toHaveClass("primary");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    expect(screen.getByRole("button", { name: "Edit setlist" })).not.toHaveClass("primary");
  });

  it.each(["Edit details", "Import Playlist"])("makes Stage mode the main button, but not while %s is open", async (action) => {
    renderGig();
    const stage = await screen.findByRole("link", { name: "Stage mode" });
    expect(stage).toHaveClass("primary");
    fireEvent.click(screen.getByRole("button", { name: action }));
    expect(stage).not.toHaveClass("primary");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(stage).toHaveClass("primary");
  });

  it("has a title, unseen, also when it couldn't load", async () => {
    mocked.getGig.mockRejectedValue(new ApiError(500, "The server is down."));
    renderGig();
    await screen.findByText("The server is down.");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Gig$/);
  });

  it("shows name, formatted date and numbered setlist rows linking to songs", async () => {
    renderGig();
    expect(await screen.findByRole("heading", { name: "Winter Show" })).toBeInTheDocument();
    expect(screen.getByText("Sun, 20 Dec 2026")).toBeInTheDocument();
    const first = await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(screen.getByText(setlistRow("2. Beta — Key: C"))).toBeInTheDocument();
    expect(first.closest("a")).toHaveAttribute("href", "/songs/s1?gig=g1");
  });

  it("skips setlist ids whose song no longer exists", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: sl("s1", "gone", "s2") });
    renderGig();
    expect(await screen.findByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    expect(screen.getByText(setlistRow("2. Beta — Key: C"))).toBeInTheDocument();
  });

  it("reorders by dragging only: no Move up or Move down buttons", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: [...sl("s1", "s2"), { type: "break", id: "k1", label: "Set 2" }] });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.queryByRole("button", { name: "Move up" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move down" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag Alpha" })).toBeInTheDocument();
  });

  it("Remove drops the row", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    expect(mocked.updateGig).not.toHaveBeenCalled();
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { setlist: sl("s2") }, "v1"));
  });

  it("puts Add songs on a phone under the Edit setlist heading and above the rows", async () => {
    fakeSwitch(PHONE_LAYOUT, true);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const heading = screen.getByRole("heading", { name: "Edit setlist" });
    const addSongs = screen.getByRole("button", { name: "Add songs" });
    const firstRow = screen.getByRole("button", { name: "Drag Alpha" });
    expect(heading.compareDocumentPosition(addSongs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(addSongs.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("adds several ticked songs at once, in the order ticked", async () => {
    mocked.listSongs.mockResolvedValue([...songs.map((x) => ({ ...x })), mk("s4", "Delta", "D")]);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Delta — Key: D" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: E" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add 2 songs" }));
    expect(await screen.findByText(setlistRow("3. Delta — Key: D"))).toBeInTheDocument();
    expect(screen.getByText(setlistRow("4. Gamma — Key: E"))).toBeInTheDocument();
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { setlist: sl("s1", "s2", "s4", "s3") }, "v1"));
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toBeInTheDocument();
    expect(screen.getByText(setlistRow("3. Delta — Key: D")).closest("a")).toHaveAttribute("href", "/songs/s4?gig=g1");
  });

  it("keeps the edited setlist when Save fails, so Save can be pressed again", async () => {
    mocked.updateGig.mockRejectedValueOnce(new ApiError(400, "too many"));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: E" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    saveSetlist();
    expect(await screen.findByRole("alert")).toHaveTextContent("too many");
    expect(screen.getByRole("button", { name: "Drag Gamma" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save setlist" })).not.toHaveAttribute("aria-disabled"));
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(2));
    expect(mocked.updateGig.mock.calls[1][1]).toEqual({ setlist: sl("s1", "s2", "s3") });
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toBeInTheDocument();
  });

  it("Cancel throws the changes away, asking first, and saves nothing", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const cancel = () => fireEvent.click(screen.getByRole("button", { name: "Cancel setlist changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    // Nothing changed: no question.
    cancel();
    expect(asked()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    for (const no of waysToSayNo("Keep editing")) {
      cancel();
      expect(asked()).toBe("Throw away your changes to the setlist?Keep editingThrow away");
      await no();
      expect(asked()).toBeNull();
      expect(screen.queryByRole("button", { name: "Drag Alpha" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Drag Beta" })).toBeInTheDocument();
    }
    cancel();
    screen.getByRole("button", { name: "Cancel setlist changes" }).focus();
    await answer("Throw away");
    expect(await screen.findByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    expect(asked()).toBeNull();
    // Cancel is gone, so the focus goes to what it was above.
    expect(screen.getAllByRole("heading", { name: "Setlist" })[0]).toHaveFocus();
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("moves the focus to what opened, and back when it is saved", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    screen.getByRole("button", { name: "Edit setlist" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.getByRole("heading", { name: "Edit setlist" })).toHaveFocus();
    screen.getByRole("button", { name: "Save setlist" }).focus();
    saveSetlist();
    expect((await screen.findAllByRole("heading", { name: "Setlist" }))[0]).toHaveFocus();
  });

  it("Save with nothing changed just closes the editor", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    saveSetlist();
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toBeInTheDocument();
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("deletes the gig once, after asking, and goes home", async () => {
    mocked.deleteGig.mockResolvedValue(undefined);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    expect(asked()).toBe('Delete "Winter Show"?This cannot be undone.Delete gigCancel');
    await answer("Delete gig");
    expect(mocked.deleteGig.mock.calls).toEqual([["g1"]]);
    expect(await screen.findByText("home")).toBeInTheDocument();
  });

  it("does not delete the gig when the answer is no", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    for (const no of waysToSayNo("Cancel")) {
      fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
      await no();
      expect(asked()).toBeNull();
    }
    expect(mocked.deleteGig).not.toHaveBeenCalled();
  });

  it("drops the question when another gig opens, so its answer can't land on that one", async () => {
    const router = renderTwoGigs();
    await screen.findByRole("heading", { name: "Winter Show" });
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    expect(asked()).toContain("Winter Show");
    await act(() => router.navigate("/gigs/g2"));
    await screen.findByRole("heading", { name: "Spring Show" });
    expect(asked()).toBeNull();
    // Nor does it wait for the way back.
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", { name: "Winter Show" });
    expect(asked()).toBeNull();
  });

  it("can't start a second delete while the first is on its way, and can again once it failed", async () => {
    const { promise, fail } = later<void>();
    mocked.deleteGig.mockReturnValue(promise);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    const button = screen.getByRole("button", { name: "Deleting..." });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(asked()).toBeNull();
    await fail(new ApiError(500, "The server is down."));
    expect(screen.getByText("The server is down.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    expect(asked()).not.toBeNull();
  });

  it("keeps the focus on Delete gig after yes", async () => {
    mocked.deleteGig.mockReturnValue(later<void>().promise);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    screen.getByRole("button", { name: "Delete gig" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    expect(screen.getByRole("button", { name: "Deleting..." })).toHaveFocus();
  });

  it("can't delete a gig again on coming back to it while its delete is on its way", async () => {
    mocked.deleteGig.mockImplementation(() => later<void>().promise);
    const router = renderTwoGigs();
    const deleteIt = async (name: string) => {
      await screen.findByRole("heading", { name });
      fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
      await answer("Delete gig");
    };
    await deleteIt("Winter Show");
    await act(() => router.navigate("/gigs/g2"));
    await deleteIt("Spring Show");
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", { name: "Winter Show" });
    expect(screen.getByRole("button", { name: "Deleting..." })).toHaveAttribute("aria-disabled", "true");
  });

  it("does nothing on the second tap of a double tap on Delete gig", async () => {
    mocked.deleteGig.mockResolvedValue(undefined);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    const yes = within(screen.getByRole("dialog")).getByRole("button", { name: "Delete gig" });
    now.mockReturnValue(1200);
    fireEvent.click(yes, { detail: 2 });
    expect(mocked.deleteGig).not.toHaveBeenCalled();
    expect(asked()).not.toBeNull();
    now.mockReturnValue(2000);
    await act(async () => void fireEvent.click(yes, { detail: 1 }));
    now.mockRestore();
    expect(mocked.deleteGig).toHaveBeenCalledTimes(1);
  });

  it("edits the gig name and date", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Show");
    expect(screen.getByLabelText("Date")).toHaveValue("2026-12-20");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Spring Show " } });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2027-03-05" } });
    fireEvent.click(screen.getByRole("button", { name: "Start time: Not set" }));
    fireEvent.change(screen.getByLabelText(/^Location/), { target: { value: "Riverside Hall" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(mocked.updateGig).toHaveBeenCalledWith("g1", { name: "Spring Show", date: "2027-03-05", start: "19:00", location: "Riverside Hall" }, "v1"),
    );
    expect(await screen.findByText("Riverside Hall")).toBeInTheDocument();
    expect(screen.getByText("19:00")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Spring Show" })).toBeInTheDocument();
    expect(screen.getByText("Fri, 5 Mar 2027")).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("rejects an empty name when editing details", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a name and a date.");
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("leads back to the calendar when it was opened from there", async () => {
    renderGig(FROM_CALENDAR);
    expect(await screen.findByRole("link", { name: "Calendar" })).toHaveAttribute("href", "/calendar");
    expect(screen.queryByRole("link", { name: "All gigs" })).toBeNull();
    mocked.deleteGig.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    expect(await screen.findByText("the calendar")).toBeInTheDocument();
  });

  it("Cancel throws the changes to the details away, and asks nothing when there are none", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Other" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await answer("Throw away");
    expect(screen.getByRole("heading", { name: "Winter Show" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Show");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(asked()).toBeNull();
    expect(screen.getByRole("heading", { name: "Winter Show" })).toBeInTheDocument();
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("shows an error when saving details fails", async () => {
    mocked.updateGig.mockRejectedValue(new ApiError(400, "bad date"));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Other" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("bad date");
    expect(screen.getByLabelText("Name")).toHaveValue("Other");
  });

  it("shows an error when the gig is missing", async () => {
    mocked.getGig.mockRejectedValue(new ApiError(404, "Gig not found"));
    renderGig();
    expect(await screen.findByRole("alert")).toHaveTextContent("Gig not found");
  });
});

describe("GigPage setlist items", () => {
  const withBreak = [
    { type: "song", songId: "s1", note: "Klarence count-in" },
    { type: "break", id: "k1", label: "Set 2" },
    { type: "song", songId: "s2" },
  ];
  beforeEach(() => {
    mocked.listSongs.mockResolvedValue([mk("s1", "Alpha", "A"), mk("s2", "Beta", "C"), mk("s3", "Gamma", "E")]);
  });

  it("shows breaks and notes", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    renderGig();
    expect(await screen.findByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    expect(screen.getByText("Klarence count-in")).toBeInTheDocument();
    expect(screen.getByText("Set 2")).toBeInTheDocument();
    expect(screen.getByText(setlistRow("2. Beta — Key: C"))).toBeInTheDocument();
  });

  it("shows a ? for a key that isn't known, in view, edit and the add picker", async () => {
    mocked.listSongs.mockResolvedValue([mk("s1", "Alpha", "A"), mk("s2", "Beta", ""), mk("s3", "Gamma", "")]);
    renderGig();
    expect(await screen.findByText(setlistRow("2. Beta — Key: ?"))).toBeInTheDocument();
    expect(screen.getByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(within(rowOf("Drag Beta")).getByText(setlistRow("2. Beta — Key: ?"))).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: ?" })).toBeInTheDocument();
  });

  it("still lists the songs of a legacy gig that only has songIds", async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Winter Show", date: "2026-12-20", songIds: ["s1", "s2"] });
    renderGig();
    expect(await screen.findByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    expect(screen.getByText(setlistRow("2. Beta — Key: C"))).toBeInTheDocument();
  });

  it("saves a changed note on blur and removes the key when cleared", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const note = screen.getByLabelText("Note for Alpha");
    fireEvent.change(note, { target: { value: " Segue " } });
    fireEvent.blur(note);
    await waitFor(() => expect(screen.getByLabelText("Note for Alpha")).toHaveValue("Segue"));
    saveSetlist();
    await waitFor(() =>
      expect(mocked.updateGig).toHaveBeenCalledWith("g1", {
        setlist: [{ type: "song", songId: "s1", note: "Segue" }, { type: "song", songId: "s2" }],
      }, "v1"),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Edit setlist" }));
    fireEvent.change(screen.getByLabelText("Note for Alpha"), { target: { value: "" } });
    fireEvent.blur(screen.getByLabelText("Note for Alpha"));
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(2));
    expect(mocked.updateGig.mock.calls[1][1]).toStrictEqual({ setlist: sl("s1", "s2") });
  });

  it("keeps the typed note in the box when saving it fails", async () => {
    mocked.updateGig.mockRejectedValue(new ApiError(500, "nope"));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const note = screen.getByLabelText("Note for Alpha");
    fireEvent.change(note, { target: { value: "capo 2" } });
    fireEvent.blur(note);
    saveSetlist();
    expect(await screen.findByRole("alert")).toHaveTextContent("nope");
    await waitFor(() => expect(screen.getByLabelText("Note for Alpha")).toBeEnabled());
    expect(screen.getByLabelText("Note for Alpha")).toHaveValue("capo 2");
  });

  it("keeps a typed break label in the box when saving it fails", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    mocked.updateGig.mockRejectedValue(new ApiError(500, "nope"));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const label = screen.getByLabelText("Label for Set 2");
    fireEvent.change(label, { target: { value: "Second half" } });
    fireEvent.blur(label);
    saveSetlist();
    expect(await screen.findByRole("alert")).toHaveTextContent("nope");
    // The renamed break keeps its new name (and its handle is named after it) until Save works.
    await waitFor(() => expect(screen.getByLabelText("Label for Second half")).toBeEnabled());
    expect(screen.getByLabelText("Label for Second half")).toHaveValue("Second half");
  });

  it("puts the old break label back when the box is left empty", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const label = screen.getByLabelText("Label for Set 2");
    fireEvent.change(label, { target: { value: "   " } });
    fireEvent.blur(label);
    expect(screen.getByLabelText("Label for Set 2")).toHaveValue("Set 2");
    saveSetlist();
    // Nothing changed, so Save setlist just closes the editor.
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toBeInTheDocument();
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("stops a break label at 100 characters and a note at 200, the most the server takes", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.getByLabelText("Label for Set 2")).toHaveAttribute("maxlength", "100");
    expect(screen.getByLabelText("Note for Alpha")).toHaveAttribute("maxlength", "200");
  });

  it("does not save when a note is blurred unchanged", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.blur(screen.getByLabelText("Note for Alpha"));
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("adds a set break at the end, labelled by how many sets there are", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Add set break" }));
    expect(await screen.findByLabelText("Label for Set 2")).toBeInTheDocument();
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(1));
    const { setlist } = mocked.updateGig.mock.calls[0][1];
    expect(setlist).toHaveLength(3);
    expect(setlist[2]).toEqual({ type: "break", label: "Set 2", id: expect.any(String) });
  });

  it("renames a break on blur, and a break has its own Remove button", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const label = screen.getByLabelText("Label for Set 2");
    fireEvent.change(label, { target: { value: "Second half" } });
    fireEvent.blur(label);
    // The handle is named after the break, which has just been renamed.
    const row = await waitFor(() => rowOf("Drag Second half"));
    expect(within(row).getByRole("button", { name: "Remove Second half" })).toBeInTheDocument();
    saveSetlist();
    await waitFor(() =>
      expect(mocked.updateGig).toHaveBeenCalledWith("g1", {
        setlist: [withBreak[0], { type: "break", id: "k1", label: "Second half" }, withBreak[2]],
      }, "v1"),
    );
  });

  it("removes a break", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Set 2")).getByRole("button", { name: "Remove Set 2" }));
    saveSetlist();
    await waitFor(() =>
      expect(mocked.updateGig).toHaveBeenCalledWith("g1", { setlist: [withBreak[0], withBreak[2]] }, "v1"),
    );
  });

  it("shows a drag handle for each song and break in edit mode only", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: withBreak });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(screen.queryByRole("button", { name: /^Drag / })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.getByRole("button", { name: "Drag Alpha" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag Set 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag Beta" })).toBeInTheDocument();
  });

});

describe("GigPage when a bandmate edits the gig at the same time", () => {
  it("a setlist save that clashes keeps the edit in the editor, explains, and Reload shows theirs", async () => {
    const theirs = { ...gig, setlist: sl("s3"), songIds: ["s3"], updatedAt: "v2" };
    mocked.updateGig.mockRejectedValue(conflict(theirs));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    saveSetlist();
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this gig");
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    expect(rowOf("Drag Beta")).toBeInTheDocument();
    const theirSongs = songs.map((s) => ({ ...s }));
    mocked.listSongs.mockResolvedValue(theirSongs);
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Drag Gamma" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    // Their setlist may hold songs this page hadn't loaded: the song list is fetched again,
    // and the app keeps that newer list for the other pages.
    await waitFor(() => expect(mocked.listSongs).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(peekList("songs")).toBe(theirSongs));

    mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...theirs, ...patch, updatedAt: "v3" }));
    fireEvent.click(within(rowOf("Drag Gamma")).getByRole("button", { name: "Remove Gamma" }));
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { setlist: [] }, "v2"));
  });

  it("forgets the tick on a song that the reloaded setlist holds", async () => {
    const theirs = { ...gig, updatedAt: "v2", setlist: sl("s1", "s2", "s3") };
    mocked.updateGig.mockRejectedValue(conflict(theirs));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Gamma — Key: E" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    saveSetlist();
    fireEvent.click(await screen.findByRole("button", { name: "Save without adding" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    fireEvent.click(within(rowOf("Drag Gamma")).getByRole("button", { name: "Remove Gamma" }));
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: E" })).not.toBeChecked();
  });

  /** Opens the gig, changes its name in the details form, and saves into a conflict with `theirs`. */
  async function conflictFromDetails(theirs: object) {
    mocked.updateGig.mockRejectedValue(conflict(theirs));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: "Reload" });
  }

  it("Cancel in the details form after a conflict shows their version, with no message", async () => {
    await conflictFromDetails(theirGig);
    mocked.listSongs.mockResolvedValue([...songs, mk("s9", "Brand New", "D")]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await answer("Throw away");
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByText(setlistRow("1. Alpha — Key: A"))).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // Their setlist may hold a song this phone doesn't know yet.
    expect(await screen.findByText(setlistRow("2. Brand New — Key: D"))).toBeInTheDocument();
  });

  it("Cancel shows their version too when a second try had no signal", async () => {
    await conflictFromDetails(theirGig);
    mocked.updateGig.mockRejectedValue(new ApiError(0, "Can't reach the server. Check your connection."));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/Can't reach the server/);
    mocked.listSongs.mockResolvedValue([...songs, mk("s9", "Brand New", "D")]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await answer("Throw away");
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await screen.findByText(setlistRow("2. Brand New — Key: D"))).toBeInTheDocument();
  });

  /** Opens the gig, takes Alpha out in the setlist editor, and saves into `failure`. */
  async function failFromSetlist(failure: ApiError) {
    mocked.updateGig.mockRejectedValue(failure);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    saveSetlist();
    await screen.findByRole("alert");
  }
  const cancelSetlist = () => fireEvent.click(screen.getByRole("button", { name: "Cancel setlist changes" }));

  it("Cancel in the setlist editor after a conflict asks first, then shows their version, with no message", async () => {
    await failFromSetlist(conflict(theirGig));
    cancelSetlist();
    await answer("Keep editing");
    expect(rowOf("Drag Beta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();

    cancelSetlist();
    await answer("Throw away");
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Cancel in the setlist editor clears the message of a save that just failed, too", async () => {
    await failFromSetlist(new ApiError(500, "The server is down."));
    cancelSetlist();
    await answer("Throw away");
    expect(screen.getByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with the setlist and the details both open, shows their version once both are closed", async () => {
    await failFromSetlist(conflict(theirGig));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    // The setlist being edited still conflicts with theirs.
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(rowOf("Drag Beta")).toBeInTheDocument();

    cancelSetlist();
    await answer("Throw away");
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks for the songs again when the setlist closes last, if it couldn't when the details closed", async () => {
    await conflictFromDetails(theirGig);
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    const noSignal = new ApiError(0, "Can't reach the server. Check your connection.");
    mocked.updateGig.mockRejectedValue(noSignal);
    mocked.listSongs.mockRejectedValue(noSignal);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/Can't reach the server/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await answer("Throw away");
    await act(async () => {});

    mocked.listSongs.mockResolvedValue([...songs, mk("s9", "Brand New", "D")]);
    cancelSetlist();
    expect(await screen.findByText(setlistRow("2. Brand New — Key: D"))).toBeInTheDocument();
  });

  it("Save on a setlist with nothing changed counts as Cancel after a conflict", async () => {
    await conflictFromDetails(theirGig);
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await answer("Throw away");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    saveSetlist();
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocked.updateGig).toHaveBeenCalledTimes(1);
  });

  /** Adds Gamma from a playlist into a conflict with theirGig, then tries again with no signal: their gig shows by itself. */
  async function theirsShowsAfterImport() {
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks: [{ title: "Gamma", artist: "A" }], truncated: false });
    mocked.importSongs.mockResolvedValue([songs[2]]);
    mocked.updateGig.mockRejectedValue(conflict(theirGig));
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add 1 song" }));
    await screen.findByRole("button", { name: "Reload" });
    mocked.updateGig.mockRejectedValue(new ApiError(0, "Can't reach the server. Check your connection."));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    expect(await screen.findByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.getByText(/Can't reach the server/)).toBeInTheDocument();
  }
  const withTheirSong = [...songs, mk("s9", "Brand New", "D")];

  it("shows a song this phone doesn't know yet when their version shows by itself", async () => {
    mocked.listSongs.mockResolvedValueOnce(songs.map((s) => ({ ...s })));
    mocked.listSongs.mockResolvedValue(withTheirSong);
    await theirsShowsAfterImport();
    expect(await screen.findByText(setlistRow("2. Brand New — Key: D"))).toBeInTheDocument();
  });

  it("asks for that song once, and again on Cancel, when the songs couldn't be reached", async () => {
    mocked.listSongs.mockResolvedValueOnce(songs.map((s) => ({ ...s })));
    mocked.listSongs.mockRejectedValue(new ApiError(0, "Can't reach the server. Check your connection."));
    await theirsShowsAfterImport();
    await act(async () => {});
    expect(mocked.listSongs).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(setlistRow("2. Brand New — Key: D"))).toBeNull();

    mocked.listSongs.mockResolvedValue(withTheirSong);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText(setlistRow("2. Brand New — Key: D"))).toBeInTheDocument();
  });

  it("Reload waits for an import that is still running, so its songs can't be saved over the bandmate's setlist", async () => {
    await conflictFromDetails(theirGig);
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks: [{ title: "Gamma", artist: "A" }], truncated: false });
    let imported = () => {};
    mocked.importSongs.mockReturnValue(new Promise((resolve) => (imported = () => resolve([songs[2]]))));
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add 1 song" }));
    const reload = screen.getByRole("button", { name: "Reload" });
    expect(reload).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(reload);
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");

    await act(async () => imported());
    // Saved from the version on show, so the server reports the conflict again.
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { setlist: sl("s1", "s2", "s3") }, "v1");
    expect(screen.getByRole("button", { name: "Reload" })).not.toHaveAttribute("aria-disabled");
  });

  it("Cancel waits for a save that is still running, so its answer can't bring the old gig back", async () => {
    await conflictFromDetails(theirGig);
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    let fail = () => {};
    mocked.updateGig.mockReturnValue(
      new Promise((_, reject) => (fail = () => reject(new ApiError(0, "Can't reach the server. Check your connection.")))),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(asked()).toBeNull();
    expect(screen.getByRole("heading", { name: "Edit details" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel setlist changes" })).toHaveAttribute("aria-disabled", "true");

    await act(async () => fail());
    cancelSetlist();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await answer("Throw away");
    expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

/**
 * Everything on the page that saves the gig, two at a time, their steps mixed in every order, against a server that
 * refuses a change made from an old version. A new way to change the gig is one more row in CHANGES.
 */
describe("GigPage with two changes under way at once", () => {
  interface Change {
    name: string;
    /** What of the gig it changes, when it can't be told apart from another row that changes the same. */
    field?: string;
    /** In order. One that can't be done now (its button is off or not there) returns false, and waits for the other change. */
    steps: (() => unknown)[];
    isStored: (gig: Stored) => boolean;
    /** Whether the page still holds a change that wasn't stored, and the steps that try it again. */
    isKept: () => boolean;
    again: (() => unknown)[];
  }
  type Stored = typeof gig & { cover: string };
  type Request = "songs" | "photo" | "gig";

  let stored: Stored;
  let current: Change;
  let held: { by: Change; request: Request; answer: () => void }[];

  /** The server answers `request` only when a step says so, and handles it then. */
  const hold = <A extends unknown[]>(request: Request, handle: (...args: A) => unknown) => (...args: A) =>
    new Promise((resolve, reject) => {
      const answer = () => {
        try {
          resolve(handle(...args));
        } catch (e) {
          reject(e);
        }
      };
      held.push({ by: current, request, answer });
    });
  /** Nothing to answer means the page never asked: whether the change was stored or kept is checked at the end. */
  const answer = (request: Request) => () => {
    const at = held.findIndex((h) => h.by === current && h.request === request);
    if (at >= 0) held.splice(at, 1)[0].answer();
  };

  // Plain lookups: finding by role is too slow for this many runs.
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
  const box = (label: string) => screen.queryByLabelText<HTMLInputElement>(label);
  const press = (name: string) => () => {
    const found = button(name);
    if (!found || found.disabled || found.getAttribute("aria-disabled") === "true") return false;
    fireEvent.click(found);
  };
  const type = (label: string, value: string) => fireEvent.change(box(label)!, { target: { value } });

  const CHANGES: Change[] = [
    {
      name: "Import Playlist",
      steps: [
        async () => {
          if (!box("Spotify playlist") && press("Import Playlist")() === false) return false;
          if (box("Spotify playlist")!.disabled) return false;
          type("Spotify playlist", "https://open.spotify.com/playlist/x");
          await act(async () => void press("Load")());
          return press("Add 1 song")();
        },
        answer("songs"),
        answer("gig"),
      ],
      isStored: (g) => g.setlist.some((item) => item.songId === "s3"),
      isKept: () => box("Spotify playlist") !== null,
      again: [press("Add 1 song"), answer("songs"), answer("gig")],
    },
    {
      name: "Edit setlist",
      steps: [
        () => {
          if (!button("Save setlist") && press("Edit setlist")() === false) return false;
          return press("Remove Alpha")();
        },
        press("Save setlist"),
        answer("gig"),
      ],
      isStored: (g) => !g.setlist.some((item) => item.songId === "s1") && g.setlist.some((item) => item.songId === "s2"),
      isKept: () => !!button("Save setlist") && !button("Remove Alpha"),
      again: [press("Save setlist"), answer("gig")],
    },
    {
      name: "Edit details",
      steps: [
        () => {
          if (press("Edit details")() === false) return false;
          type("Name", "Winter Ball");
        },
        press("Save"),
        answer("gig"),
      ],
      isStored: (g) => g.name === "Winter Ball",
      isKept: () => box("Name")?.value === "Winter Ball",
      again: [press("Save"), answer("gig")],
    },
    {
      name: "Change photo",
      field: "cover",
      steps: [
        () => {
          const picker = box("Change photo");
          if (!picker || picker.disabled) return false;
          fireEvent.change(picker, { target: { files: [new File(["x"], "me.jpg", { type: "image/jpeg" })] } });
        },
        answer("photo"),
        answer("gig"),
      ],
      isStored: (g) => g.cover === "new-photo",
      isKept: () => !!button("Try again"),
      again: [press("Try again"), answer("photo"), answer("gig")],
    },
    {
      name: "Remove photo",
      field: "cover",
      steps: [press("Remove photo"), answer("gig")],
      isStored: (g) => g.cover === "",
      isKept: () => false,
      again: [],
    },
  ];

  /** Every way to mix the steps of two changes, each keeping its own order. */
  function mixes(a: Change, b: Change, i = 0, j = 0): Change[][] {
    if (i === a.steps.length && j === b.steps.length) return [[]];
    return [
      ...(i < a.steps.length ? mixes(a, b, i + 1, j).map((rest) => [a, ...rest]) : []),
      ...(j < b.steps.length ? mixes(a, b, i, j + 1).map((rest) => [b, ...rest]) : []),
    ];
  }

  async function run(change: Change, step: () => unknown): Promise<boolean> {
    current = change;
    // Not inside one act(): the page has to redraw between the clicks of one step.
    const doing = step();
    const done = doing instanceof Promise ? await doing : doing;
    await act(async () => {});
    return done !== false;
  }

  /** Opens the gig, makes both changes in this order, and says what went wrong, if anything did. */
  async function problemWith(both: Change[], order: Change[]): Promise<string | null> {
    clearSongCache();
    clearLists();
    held = [];
    stored = { ...gig, cover: "old-photo" };
    renderGig();
    await screen.findByText("Alpha");

    const todo = new Map(both.map((change) => [change, [...change.steps]]));
    /** Does the change's next step, and says whether it could. */
    const next = async (change: Change) => {
      const steps = todo.get(change)!;
      if (steps.length === 0 || !(await run(change, steps[0]))) return false;
      steps.shift();
      return true;
    };
    for (const change of order) await next(change);
    // What had to wait for the other change.
    for (let moved = true; moved; ) {
      moved = false;
      for (const change of both) while (await next(change)) moved = true;
    }
    for (const change of both) {
      if (todo.get(change)!.length > 0) return `${change.name} could never be finished`;
      if (change.isStored(stored)) continue;
      if (!change.isKept()) return `${change.name} was lost`;
      for (const step of change.again) await run(change, step);
    }
    const undone = both.find((change) => !change.isStored(stored));
    return undone ? `${undone.name} was lost in the end` : null;
  }

  const pairs = CHANGES.flatMap((a, i) =>
    CHANGES.slice(i + 1)
      .filter((b) => !a.field || a.field !== b.field)
      .map((b): [string, string, Change, Change] => [a.name, b.name, a, b]),
  );

  it.each(pairs)("loses neither: %s and %s", async (_a, _b, a, b) => {
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks: [{ title: "Gamma", artist: "A" }], truncated: false });
    mocked.getGig.mockImplementation(async () => stored);
    mocked.importSongs.mockImplementation(hold("songs", () => [songs[2]]));
    mocked.uploadCover.mockImplementation(hold("photo", () => "new-photo"));
    mocked.updateGig.mockImplementation(
      hold("gig", (_id: string, patch: Partial<Stored>, baseVersion?: string) => {
        if (baseVersion !== stored.updatedAt) throw conflict(stored);
        stored = { ...stored, ...patch, updatedAt: `v${Number(stored.updatedAt.slice(1)) + 1}` };
        return stored;
      }),
    );
    const problems: string[] = [];
    for (const order of mixes(a, b)) {
      const problem = await problemWith([a, b], order);
      if (problem) problems.push(`${problem}: ${order.map((change) => change.name).join(" > ")}`);
      cleanup();
    }
    expect(problems).toEqual([]);
  });
});

describe("GigPage coming back to it", () => {
  async function visitOnce() {
    const first = renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    first.unmount();
  }

  it("shows the gig at once, without asking the server again", async () => {
    await visitOnce();
    renderGig();
    expect(screen.getByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
    await waitFor(() => expect(mocked.getGig).toHaveBeenCalledTimes(1));
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });

  it("opened from the Gigs list, shows the gig at once", async () => {
    mocked.listGigs.mockResolvedValue([{ ...gig }]);
    await loadList("gigs");
    await loadList("songs");
    renderGig();
    expect(screen.getByRole("heading", { name: "Winter Show" })).toBeInTheDocument();
  });

  it("after a song in it was saved (a new key, say), coming back shows the gig at once", async () => {
    await visitOnce();
    const real = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...songs[0], bandKey: "B" }), { status: 200 })));
    try {
      await real.api.updateSong("s1", { bandKey: "B" });
    } finally {
      vi.unstubAllGlobals();
    }
    mocked.listSongs.mockResolvedValue([{ ...songs[0], bandKey: "B" }, songs[1], songs[2]]);
    renderGig();
    expect(screen.getByRole("heading", { name: "Winter Show" })).toBeInTheDocument();
    expect(await screen.findByText(setlistRow("1. Alpha — Key: B"))).toBeInTheDocument();
  });

  it("after saving the setlist, coming back shows the saved setlist at once", async () => {
    const first = renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalled());
    await act(async () => {});
    first.unmount();

    renderGig();
    expect(screen.getByText(setlistRow("1. Beta — Key: C"))).toBeInTheDocument();
  });
});

describe("GigPage redesign: More menu, Stage mode, stage PDF", () => {
  it("opens the More menu from its button and closes it after an action or Cancel", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const more = screen.getByRole("button", { name: "More actions" });
    const menu = screen.getByRole("group", { name: "More actions" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveAttribute("aria-controls", menu.id);
    expect(menu).not.toHaveClass("bottom-sheet");
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(menu).toHaveClass("bottom-sheet");
    fireEvent.click(within(menu).getByRole("button", { name: "Print lyrics" }));
    expect(menu).not.toHaveClass("bottom-sheet");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Print lyrics" })).getByRole("button", { name: "Close" }));
    fireEvent.click(more);
    fireEvent.click(within(menu).getByRole("button", { name: "Cancel" }));
    expect(menu).not.toHaveClass("bottom-sheet");
    fireEvent.click(more);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(menu).not.toHaveClass("bottom-sheet");
  });

  it("keeps every gig action in the menu", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const menu = screen.getByRole("group", { name: "More actions" });
    for (const name of ["Edit details", "Import Playlist", "Print setlist", "Print lyrics", "Save stage PDF", "Delete gig"]) {
      expect(within(menu).getByRole("button", { name })).toBeInTheDocument();
    }
    expect(within(menu).getByLabelText("Add photo")).toBeInTheDocument();
  });

  it("has a Stage mode link to the first song, in stage, inside the gig", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(screen.getByRole("link", { name: "Stage mode" })).toHaveAttribute("href", "/songs/s1?gig=g1");
  });

  it("offers no Stage mode or Save stage PDF for an empty setlist", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, setlist: [], songIds: [] });
    renderGig();
    await screen.findByText("No songs in the setlist yet.");
    expect(screen.queryByRole("link", { name: "Stage mode" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save stage PDF" })).not.toBeInTheDocument();
  });

  it("opens the stage Save panel from Save stage PDF, and closes it", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
    const panel = screen.getByRole("region", { name: "Save" });
    expect(within(panel).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Save" })).not.toBeInTheDocument();
  });

  it("shows each song's key as a chip, still read as '— Key: A'", async () => {
    renderGig();
    const line = await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(line.querySelector(".key-chip")).toHaveTextContent(/A$/);
  });
});

describe("GigPage when a newer copy arrives while it is being edited", () => {
  afterEach(() => vi.useRealTimers());

  /** Opens the gig from an old copy (v1), with the server's newer one (v2) still on its way. */
  async function openOldCopy(newer: object) {
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    first.unmount();
    vi.setSystemTime(Date.now() + 60_001);
    let answer = () => {};
    mocked.getGig.mockReturnValue(new Promise((resolve) => (answer = () => resolve({ ...gig, updatedAt: "v2", ...newer }))));
    renderGig();
    return () => act(async () => answer());
  }

  it("saves a setlist against the version it was edited from, so a bandmate's change is a conflict, not lost", async () => {
    const arrive = await openOldCopy({ setlist: sl("s1", "s2", "s3"), songIds: ["s1", "s2", "s3"] });
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    await arrive();
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { setlist: sl("s2") }, "v1"));
  });

  it("does the same for the name and date", async () => {
    const arrive = await openOldCopy({ date: "2026-12-27" });
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    await arrive();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", expect.objectContaining({ name: "Winter Ball" }), "v1"));
  });

  it("shows the newer copy after a playlist import that failed, and still says why it failed", async () => {
    const arrive = await openOldCopy({ setlist: sl("s3"), songIds: ["s3"] });
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks: [{ title: "Delta", artist: "A" }], truncated: false });
    let fail = () => {};
    mocked.importSongs.mockReturnValue(new Promise((_, reject) => (fail = () => reject(new ApiError(500, "Import is down")))));
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add 1 song" }));
    await arrive();
    expect(screen.queryByText(setlistRow("1. Gamma — Key: E"))).toBeNull();
    await act(async () => fail());
    expect(await screen.findByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    expect(screen.getByText("Import is down")).toBeInTheDocument();
  });
});

describe("GigPage coming back to a gig", () => {
  it("shows it on the very first render, tall enough to scroll to where it was left", async () => {
    await loadGigAndSongs("g1");
    let first = "";
    function Probe() {
      useLayoutEffect(() => {
        first = document.body.textContent ?? "";
      }, []);
      return null;
    }
    const router = createMemoryRouter(
      [{ path: "/gigs/:id", element: <><GigPage /><Probe /></> }],
      { initialEntries: ["/gigs/g1"] },
    );
    render(<RouterProvider router={router} />);
    expect(first).toContain("Alpha");
    await act(async () => {});
  });
});

describe("GigPage when the gig has a song this phone's Songs list doesn't know", () => {
  const withNew = { ...gig, setlist: sl("s1", "s9", "s2"), songIds: ["s1", "s9", "s2"] };

  it("asks for the Songs list again and shows the song", async () => {
    mocked.getGig.mockResolvedValue(withNew);
    await loadList("songs");
    mocked.listSongs.mockResolvedValue([...songs, mk("s9", "Brand New", "D")]);
    renderGig();
    expect(await screen.findByText(setlistRow("2. Brand New — Key: D"))).toBeInTheDocument();
  });

  it("keeps the song in the setlist when the list still doesn't have it", async () => {
    mocked.getGig.mockResolvedValue(withNew);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    expect(screen.getByText("A song not loaded on this phone yet")).toBeInTheDocument();
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    saveSetlist();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { setlist: sl("s9", "s2") }, "v1"));
  });

  it("keeps it when a playlist is added too", async () => {
    mocked.getGig.mockResolvedValue(withNew);
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks: [{ title: "Gamma", artist: "A" }], truncated: false });
    mocked.importSongs.mockResolvedValue([songs[2]]);
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add 1 song" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { setlist: sl("s1", "s9", "s2", "s3") }, "v1"));
  });
});

describe("GigPage leaving with unsaved changes", () => {
  afterEach(() => vi.restoreAllMocks());
  const leave = () => act(async () => void fireEvent.click(screen.getByRole("link", { name: "All gigs" })));

  async function editSetlist() {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
  }

  it("asks first when the setlist has changes, and keeps them when you stay", async () => {
    await editSetlist();
    await leave();
    await answer("Keep editing");
    expect(rowOf("Drag Beta")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    await leave();
    await answer("Leave without saving");
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("asks when the name or date was changed", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    await leave();
    await answer("Keep editing");
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");
  });

  it("doesn't ask when nothing changed, or once it is saved", async () => {
    await editSetlist();
    saveSetlist();
    await screen.findByRole("button", { name: "Edit setlist" });
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    await leave();
    expect(asked()).toBeNull();
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("deleting the gig asks only about the delete", async () => {
    mocked.deleteGig.mockResolvedValue(undefined);
    await editSetlist();
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    expect(asked()).toBeNull();
    expect(await screen.findByText("home")).toBeInTheDocument();
  });

  it("asks while a save is on its way: it may still fail", async () => {
    const { promise, fail } = later<never>();
    mocked.updateGig.mockReturnValue(promise);
    await editSetlist();
    saveSetlist();
    await leave();
    expect(asked()).toContain("Leave without saving?");
    await fail(new ApiError(500, "The server is down."));
    await answer("Keep editing");
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    expect(rowOf("Drag Beta")).toBeInTheDocument();
  });

  it("goes on by itself once that save went through", async () => {
    const { promise, answer: saved } = later<object>();
    mocked.updateGig.mockReturnValue(promise);
    await editSetlist();
    saveSetlist();
    await leave();
    await saved({ ...gig, setlist: sl("s2"), songIds: ["s2"], updatedAt: "v2" });
    expect(screen.getByText("home")).toBeInTheDocument();
    expect(asked()).toBeNull();
  });

  async function changePrint() {
    fireEvent.click(screen.getByRole("button", { name: "Print setlist" }));
    fireEvent.input(await screen.findByRole("textbox", { name: "Floor sheet" }));
  }

  it("asks when a sheet to print was changed, one thing at a time", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    await changePrint();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Print editor" })).getByRole("button", { name: "Close" }));
    expect(asked()).toContain("Throw away your changes?");
    await leave();
    expect(screen.getAllByRole("dialog", { name: /\?$/ })).toHaveLength(1);
    expect(asked()).toContain("Leave without saving?");
    await answer("Keep editing");
    expect(asked()).toBeNull();
    expect(screen.getByRole("dialog", { name: "Print editor" })).toBeInTheDocument();
  });

  it("closes the print editor on going to another gig", async () => {
    const router = renderTwoGigs();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    await changePrint();
    await act(() => router.navigate("/gigs/g2"));
    // A sheet to print can't be saved, so the question doesn't say it could be.
    expect(asked()).toBe("Throw away your changes?Nothing here is saved.Keep editingThrow away");
    await answer("Throw away");
    await screen.findByRole("heading", { name: "Spring Show" });
    expect(screen.queryByRole("dialog", { name: "Print editor" })).toBeNull();
    expect(asked()).toBeNull();
  });

  it("doesn't open a sheet to print over another gig, when its songs arrive late", async () => {
    const { promise, answer: arrive } = later<object>();
    mocked.getSong.mockReturnValue(promise);
    const router = renderTwoGigs();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    fireEvent.click(screen.getByRole("button", { name: "Lyrics only" }));
    await act(() => router.navigate("/gigs/g2"));
    await screen.findByRole("heading", { name: "Spring Show" });
    await arrive({ ...songs[0] });
    expect(screen.queryByRole("dialog", { name: "Print editor" })).toBeNull();
  });

  it("doesn't open a sheet to print over a question, when its songs arrive late, but once that is answered", async () => {
    const { promise, answer: arrive } = later<object>();
    mocked.getSong.mockReturnValue(promise);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    fireEvent.click(screen.getByRole("button", { name: "Lyrics only" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await arrive({ ...songs[0] });
    expect(asked()).not.toBeNull();
    expect(screen.queryByRole("dialog", { name: "Print editor" })).toBeNull();
    await pressEscape();
    expect(asked()).toBeNull();
    expect(await screen.findByRole("dialog", { name: "Print editor" })).toBeInTheDocument();
  });

  it("doesn't ask while only a cover photo is being saved", async () => {
    const { promise } = later<never>();
    mocked.uploadCover.mockResolvedValue("c1");
    mocked.updateGig.mockReturnValue(promise);
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    await leave();
    expect(asked()).toBeNull();
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("still says that a cover photo failed when setlist changes were thrown away while it was being saved", async () => {
    const { promise, answer: uploaded } = later<string>();
    const saving = later<never>();
    mocked.uploadCover.mockReturnValue(promise);
    mocked.updateGig.mockReturnValue(saving.promise);
    await editSetlist();
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocked.uploadCover).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Cancel setlist changes" }));
    await uploaded("c1");
    await answer("Throw away");
    await saving.fail(new ApiError(500, "The server is down."));
    expect(screen.getByText("The server is down.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByText(setlistRow("1. Alpha — Key: A"))).toBeInTheDocument();
  });

  it("asks one thing at a time when Back is pressed while the page asks", async () => {
    await editSetlist();
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await leave();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(asked()).toContain("Leave without saving?");
    // The question it took the place of is gone.
    await answer("Keep editing");
    expect(asked()).toBeNull();
    expect(mocked.deleteGig).not.toHaveBeenCalled();
  });
});

describe("GigPage menus and the keyboard", () => {
  async function open(name: string) {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const more = screen.getByRole("button", { name: "More actions" });
    more.focus();
    fireEvent.click(more);
    if (name) fireEvent.click(screen.getByRole("button", { name }));
    return more;
  }

  it("moves to the More menu, and back to its button on Escape", async () => {
    const more = await open("");
    expect(document.getElementById("gig-actions")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.getElementById("gig-actions")).not.toHaveClass("bottom-sheet");
    expect(more).toHaveFocus();
  });

  it("moves from the More menu to the question about deleting, and back to the menu's button", async () => {
    const more = await open("Delete gig");
    expect(document.getElementById("gig-actions")).not.toHaveClass("bottom-sheet");
    expect(within(screen.getByRole("dialog", { name: 'Delete "Winter Show"?' })).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await pressEscape();
    expect(more).toHaveFocus();
  });

  it("moves to the Stage PDF sheet, a named dialog, and Escape closes it", async () => {
    await open("Save stage PDF");
    const sheet = screen.getByRole("dialog", { name: "Stage PDF" });
    expect(sheet).toHaveFocus();
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Stage PDF" })).toBeNull();
  });

  it("moves to the print editor, to its question when closing, and back into it on Keep editing", async () => {
    await open("Print setlist");
    const editor = screen.getByRole("dialog", { name: "Print editor" });
    expect(editor).toHaveFocus();
    fireEvent.input(within(editor).getByRole("textbox", { name: "Floor sheet" }));
    fireEvent.click(within(editor).getByRole("button", { name: "Close" }));
    expect(within(screen.getByRole("dialog", { name: "Throw away your changes?" })).getByRole("button", { name: "Keep editing" })).toHaveFocus();
    await answer("Keep editing");
    expect(editor).toHaveFocus();
  });

  it("closes the More menu when a picked photo can't be read, so what went wrong is in sight", async () => {
    vi.mocked(shrinkPhoto).mockRejectedValueOnce(new Error(COULD_NOT_READ_PHOTO));
    const more = await open("");
    const words = "Couldn't read that photo. Try a JPEG or PNG.";
    fireEvent.change(screen.getByLabelText("Add photo"), { target: { files: [new File(["x"], "notes.txt", { type: "text/plain" })] } });
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(document.getElementById("gig-actions")).not.toHaveClass("bottom-sheet");
    expect(more).toHaveFocus();
    // Opening the menu again doesn't take it away.
    fireEvent.click(more);
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(document.getElementById("gig-actions")).toHaveClass("bottom-sheet");
  });

  it("stays when a button in it that is off is pressed: Remove photo while a photo is saved, Delete gig while it deletes", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: "11111111-1111-4111-8111-111111111111" });
    mocked.uploadCover.mockReturnValue(later<string>().promise);
    mocked.deleteGig.mockReturnValue(later<void>().promise);
    const more = await open("");
    const menu = document.getElementById("gig-actions")!;
    /** Opens the menu again and presses the button, which is off. */
    function pressOff(name: string) {
      expect(menu).not.toHaveClass("bottom-sheet");
      fireEvent.click(more);
      const button = within(menu).getByRole("button", { name });
      expect(button).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(button);
      expect(menu).toHaveClass("bottom-sheet");
      expect(asked()).toBeNull();
    }
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocked.uploadCover).toHaveBeenCalled());
    pressOff("Remove photo");
    fireEvent.click(within(menu).getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    pressOff("Deleting...");
    expect(mocked.updateGig).not.toHaveBeenCalled();
    expect(mocked.deleteGig).toHaveBeenCalledTimes(1);
  });

  // On a computer the menu always shows, so nothing closes that would give the focus back.
  it("goes to the form that Edit details opens, and to the gig's name after Cancel", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const button = screen.getByRole("button", { name: "Edit details" });
    button.focus();
    fireEvent.click(button);
    expect(screen.getByRole("heading", { name: "Edit details" })).toHaveFocus();
    screen.getByRole("button", { name: "Cancel" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Winter Show" })).toHaveFocus();
  });

  it("goes to the gig's name once the details are saved", async () => {
    mocked.updateGig.mockResolvedValue({ ...gig, name: "Autumn Show" });
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Autumn Show" } });
    screen.getByRole("button", { name: "Save" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Autumn Show" })).toHaveFocus());
  });

  it("goes to the panel that Import Playlist opens, and to the setlist after Cancel", async () => {
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    const button = screen.getByRole("button", { name: "Import Playlist" });
    button.focus();
    fireEvent.click(button);
    const panel = screen.getByRole("region", { name: "Import Playlist" });
    expect(panel).toHaveFocus();
    within(panel).getByRole("button", { name: "Cancel" }).focus();
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel" }));
    expect(screen.getAllByRole("heading", { name: "Setlist" })[0]).toHaveFocus();
  });
});

describe("GigPage: the details form", () => {
  const NO_SIGNAL = new ApiError(0, "Can't reach the server. Check your connection.");
  const form = () => document.querySelector<HTMLElement>(".gig-details")!;
  const said = () => [...form().querySelectorAll('[role="alert"]')].map((note) => note.textContent);
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const press = (name: string) => fireEvent.click(within(form()).getByRole("button", { name }));

  async function openDetails(stored: object = {}) {
    mocked.getGig.mockResolvedValue({ ...gig, ...stored });
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit details" }));
  }

  it("marks each box that is missing, tied to what is said, until it is filled in", async () => {
    await openDetails();
    type("Name", " ");
    type("Date", "");
    press("Save");
    expect(said()).toEqual(["Enter a name and a date."]);
    for (const [label, value] of [["Name", "Winter Show"], ["Date", "2026-12-20"]]) {
      expect(screen.getByLabelText(label)).toBeInvalid();
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription("Enter a name and a date.");
      type(label, value);
      expect(screen.getByLabelText(label)).toBeValid();
      expect(screen.getByLabelText(label)).not.toHaveAttribute("aria-describedby");
    }
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("keeps everything entered when saving fails, says so in the form, and saves it with a second try", async () => {
    await openDetails();
    type("Name", "Spring Show");
    type("Date", "2027-03-05");
    fireEvent.click(screen.getByRole("button", { name: "Start time: Not set" }));
    type(/^Location/, "Riverside Hall");
    mocked.updateGig.mockRejectedValueOnce(NO_SIGNAL);
    press("Save");
    await waitFor(() => expect(said()).toEqual([NO_SIGNAL.message]));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByLabelText("Name")).toHaveValue("Spring Show");
    expect(screen.getByLabelText("Name")).toBeValid();
    expect(screen.getByLabelText("Date")).toHaveValue("2027-03-05");
    expect(screen.getByRole("button", { name: "Start time: 19:00" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Location/)).toHaveValue("Riverside Hall");
    press("Save");
    await screen.findByRole("heading", { name: "Spring Show" });
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { name: "Spring Show", date: "2027-03-05", start: "19:00", location: "Riverside Hall" }, "v1");
  });

  it("keeps what was typed when a bandmate saved first, until Reload", async () => {
    await openDetails();
    type("Name", "Winter Ball");
    mocked.updateGig.mockRejectedValue(conflict(theirGig));
    press("Save");
    const reload = await within(form()).findByRole("button", { name: "Reload" });
    expect(said()).toEqual(["Someone else changed this gig. Reload to see their changes.Reload"]);
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");
    fireEvent.click(reload);
    expect(form()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: theirGig.name })).toBeInTheDocument();
  });

  it("keeps what was typed, and says so in the form, when a bandmate deleted the gig meanwhile", async () => {
    await openDetails();
    type("Name", "Winter Ball");
    type(/^Location/, "Riverside Hall");
    mocked.updateGig.mockRejectedValue(new ApiError(404, "gig not found"));
    press("Save");
    await waitFor(() => expect(said()).toEqual(["gig not found"]));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");
    expect(screen.getByLabelText(/^Location/)).toHaveValue("Riverside Hall");
  });

  it("says that the details didn't save in the form, also when a photo finished uploading meanwhile", async () => {
    const [upload, save] = [later<string>(), later()];
    mocked.uploadCover.mockReturnValue(upload.promise);
    mocked.updateGig.mockReturnValue(save.promise);
    renderGig();
    await screen.findByRole("button", { name: "Edit details" });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocked.uploadCover).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    type("Name", "Winter Ball");
    press("Save");
    await upload.answer("11111111-1111-4111-8111-111111111111");
    expect(await screen.findByText("Your new cover photo isn't saved.")).toBeInTheDocument();
    expect(mocked.updateGig).toHaveBeenCalledTimes(1);
    await save.fail(NO_SIGNAL);
    expect(said()).toEqual([NO_SIGNAL.message]);
  });

  it.each([
    { how: "saves", then: null },
    { how: "can't be saved either", then: new ApiError(500, "The server is down.") },
  ])("still says that the details didn't save when a photo that was uploading $how", async ({ then }) => {
    const upload = later<string>();
    mocked.uploadCover.mockReturnValue(upload.promise);
    mocked.updateGig.mockRejectedValueOnce(NO_SIGNAL);
    renderGig();
    await screen.findByRole("button", { name: "Edit details" });
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(mocked.uploadCover).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    type("Name", "Winter Ball");
    press("Save");
    await waitFor(() => expect(said()).toEqual([NO_SIGNAL.message]));
    if (then) mocked.updateGig.mockRejectedValueOnce(then);
    await upload.answer("11111111-1111-4111-8111-111111111111");
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(said()).toEqual([NO_SIGNAL.message]);
    expect(screen.getAllByRole("alert").map((note) => note.textContent)).toEqual([NO_SIGNAL.message, ...(then ? [then.message] : [])]);
    press("Save");
    await screen.findByRole("heading", { name: "Winter Ball" });
  });

  it("changes a gig that is over", async () => {
    await openDetails({ date: "2020-01-02" });
    expect(screen.getByLabelText("Date")).not.toHaveAttribute("min");
    type("Name", "The First Show");
    press("Save");
    await screen.findByRole("heading", { name: "The First Show" });
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { name: "The First Show", date: "2020-01-02", start: "", location: "" }, "v1");
  });

  it("says a failed save of the setlist beside that one's Save, not in the form", async () => {
    await openDetails();
    fireEvent.click(screen.getByRole("button", { name: "Edit setlist" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    mocked.updateGig.mockRejectedValue(NO_SIGNAL);
    saveSetlist();
    expect(await screen.findByRole("alert")).toHaveTextContent(NO_SIGNAL.message);
    expect(said()).toEqual([]);
    press("Save");
    await waitFor(() => expect(said()).toEqual([NO_SIGNAL.message]));
    // The setlist isn't saved either: its own message stays.
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });

  it("keeps everything entered when the answer to Cancel is no", async () => {
    await openDetails();
    type("Name", "Winter Ball");
    type(/^Location/, "Riverside Hall");
    for (const no of waysToSayNo("Keep editing")) {
      press("Cancel");
      expect(asked()).toBe("Throw away your changes to the details?Keep editingThrow away");
      await no();
      expect(asked()).toBeNull();
      expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");
      expect(screen.getByLabelText(/^Location/)).toHaveValue("Riverside Hall");
    }
  });

  it("keeps the focus on Save, which does nothing more, while it saves", async () => {
    await openDetails();
    const { promise, fail } = later();
    mocked.updateGig.mockReturnValue(promise);
    type("Name", "Winter Ball");
    const save = within(form()).getByRole("button", { name: "Save" });
    save.focus();
    fireEvent.click(save);
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(within(form()).getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    press("Save");
    press("Cancel");
    expect(form()).toBeInTheDocument();
    expect(asked()).toBeNull();
    expect(mocked.updateGig).toHaveBeenCalledTimes(1);
    await fail(NO_SIGNAL);
    expect(save).toHaveFocus();
    expect(save).not.toHaveAttribute("aria-disabled");
  });
});

describe("GigPage: more than one thing not saved", () => {
  const NO_SIGNAL = new ApiError(0, "Can't reach the server. Check your connection.");
  const COVER = "11111111-1111-4111-8111-111111111111";
  const says = () => screen.queryAllByRole("alert").map((note) => note.textContent);
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const NOT_REMOVED = "The cover photo isn't removed.Try again";
  const typeName = (value: string) => fireEvent.change(screen.getByLabelText("Name"), { target: { value } });
  const takeAlphaOut = () => press("Remove Alpha");

  async function open(...buttons: string[]) {
    mocked.getGig.mockResolvedValue({ ...gig, cover: COVER });
    mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, cover: COVER, ...patch, updatedAt: "v3" }));
    renderGig();
    await screen.findByRole("button", { name: "Edit details" });
    buttons.forEach(press);
  }

  /** Presses `button`, and the save it starts fails like this. */
  async function fails(button: string, why: ApiError) {
    mocked.updateGig.mockRejectedValueOnce(why);
    press(button);
    await act(async () => {});
  }

  it.each([
    { whose: "the photo's", first: "Remove photo", buttons: ["Edit setlist"] },
    { whose: "the setlist's", first: "Save setlist", buttons: ["Edit setlist"] },
  ])("$whose Reload is off while the details are being saved, so nothing typed is lost", async ({ first, buttons }) => {
    await open(...buttons);
    takeAlphaOut();
    await fails(first, conflict({ ...theirGig, cover: COVER }));
    press("Edit details");
    typeName("Winter Ball");
    const { promise, fail } = later();
    mocked.updateGig.mockReturnValueOnce(promise);
    press("Save");
    press("Reload");
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");
    expect(screen.getByRole("button", { name: "Reload" })).toHaveAttribute("aria-disabled", "true");
    await fail(NO_SIGNAL);
    expect(screen.getByLabelText("Name")).toHaveValue("Winter Ball");
    expect(screen.getByRole("button", { name: "Reload" })).not.toHaveAttribute("aria-disabled");
    press("Reload");
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("what is saved right after Reload, its songs still on their way, is made from the bandmate's version", async () => {
    await open("Edit setlist");
    takeAlphaOut();
    await fails("Save setlist", conflict({ ...theirGig, cover: COVER }));
    mocked.listSongs.mockReturnValue(later<never>().promise);
    press("Reload");
    press("Remove Gamma");
    saveSetlist();
    await act(async () => {});
    // Their song that this phone doesn't know yet is kept.
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { setlist: sl("s9") }, "v2");
    expect(says()).toEqual([]);
  });

  it("says what is with the photo that wasn't removed, and why only until something else is saved", async () => {
    await open();
    await fails("Remove photo", NO_SIGNAL);
    expect(says()).toEqual([NO_SIGNAL.message]);
    expect(screen.getByText("The cover photo isn't removed.").closest(".note")).toHaveTextContent(NOT_REMOVED);
    press("Edit details");
    typeName("Winter Ball");
    press("Save");
    await screen.findByRole("heading", { name: "Winter Ball" });
    expect(says()).toEqual([]);
    expect(screen.getByText("The cover photo isn't removed.")).toBeInTheDocument();
    press("Try again");
    await act(async () => {});
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { cover: "" }, "v3");
    expect(screen.queryByText("The cover photo isn't removed.")).toBeNull();
  });

  it.each([
    { how: "removed it", cover: "" },
    { how: "put another in its place", cover: "22222222-2222-4222-8222-222222222222" },
  ])("says no more that the photo isn't removed once a bandmate $how", async ({ cover }) => {
    await open();
    await fails("Remove photo", NO_SIGNAL);
    // Their version comes with a conflict, and shows with Cancel.
    press("Edit details");
    typeName("Winter Ball");
    await fails("Save", conflict({ ...theirGig, cover }));
    expect(screen.getByText("The cover photo isn't removed.")).toBeInTheDocument();
    press("Cancel");
    await answer("Throw away");
    expect(says()).toEqual([]);
    expect(screen.queryByText("The cover photo isn't removed.")).toBeNull();
  });

  it("says no more why a photo wasn't removed once a bandmate's version with another is there", async () => {
    rememberGig({ ...gig, cover: COVER } as Gig);
    await open();
    await fails("Remove photo", NO_SIGNAL);
    act(() => rememberGig({ ...theirGig, cover: "22222222-2222-4222-8222-222222222222" } as Gig));
    // Opened and closed, the form shows the newest copy.
    press("Edit details");
    screen.getByRole("button", { name: "Try again" }).focus();
    press("Cancel");
    expect(screen.queryByText("The cover photo isn't removed.")).toBeNull();
    expect(says()).toEqual([]);
    expect(screen.getAllByRole("heading", { name: "Setlist" })[0]).toHaveFocus();
  });

  it("a bandmate's change to the details stays said, with Reload, when they are then sent blank", async () => {
    await open("Edit details");
    typeName("Winter Ball");
    await fails("Save", conflict({ ...theirGig, cover: COVER }));
    typeName(" ");
    press("Save");
    expect(says()).toEqual(["Enter a name and a date.", expect.stringMatching(/^Someone else changed this gig/)]);
    expect(screen.getAllByRole("button", { name: "Reload" })).toHaveLength(1);
  });

  describe("Cancel in one form leaves what the other says", () => {
    async function bothFail() {
      await open("Edit setlist", "Edit details");
      takeAlphaOut();
      typeName("Winter Ball");
      await fails("Save setlist", new ApiError(500, "The setlist's server is down."));
      await fails("Save", new ApiError(500, "The details' server is down."));
      expect(says().sort()).toEqual(["The details' server is down.", "The setlist's server is down."]);
    }

    it.each([
      { cancel: "Cancel", left: "The setlist's server is down." },
      { cancel: "Cancel setlist changes", left: "The details' server is down." },
    ])("$cancel", async ({ cancel, left }) => {
      await bothFail();
      press(cancel);
      await answer("Throw away");
      expect(says()).toEqual([left]);
      press(cancel === "Cancel" ? "Cancel setlist changes" : "Cancel");
      await answer("Throw away");
      expect(says()).toEqual([]);
    });

    it("and a bandmate's change is said once, before the setlist's own failure, which stays", async () => {
      await open("Edit setlist", "Edit details");
      takeAlphaOut();
      typeName("Winter Ball");
      await fails("Save setlist", new ApiError(500, "The setlist's server is down."));
      await fails("Save", conflict({ ...theirGig, cover: COVER }));
      press("Cancel");
      await answer("Throw away");
      expect(says()).toEqual([expect.stringMatching(/^Someone else changed this gig/), "The setlist's server is down."]);
      press("Reload");
      expect(says()).toEqual([]);
      expect(screen.getByText(setlistRow("1. Gamma — Key: E"))).toBeInTheDocument();
    });

    it("also a box left blank", async () => {
      await open();
      await fails("Remove photo", NO_SIGNAL);
      ["Edit setlist", "Edit details"].forEach(press);
      typeName(" ");
      press("Save");
      press("Cancel setlist changes");
      expect(says()).toContain("Enter a name and a date.");
      await fails("Try again", NO_SIGNAL);
      expect(says()).toEqual(["Enter a name and a date.", NO_SIGNAL.message]);
      expect(screen.getByLabelText("Name")).toBeInvalid();
      press("Cancel");
      await answer("Throw away");
      expect(says()).toEqual([NO_SIGNAL.message]);
    });
  });
});

describe("GigPage: what went right or wrong", () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    scrolled.mockClear();
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this.textContent);
    };
  });
  afterEach(() => {
    (canSaveOffline as unknown as Mock).mockReturnValue(false);
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it("comes into sight each time, also when the same thing goes wrong again", async () => {
    mocked.deleteGig.mockRejectedValue(new ApiError(500, "The server is down."));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    expect(scrolled).not.toHaveBeenCalled();
    for (const times of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
      await answer("Delete gig");
      await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(times));
      expect(scrolled).toHaveBeenLastCalledWith("The server is down.");
    }
  });

  /** Saves the gig for offline with this outcome. */
  async function saveForOffline(outcome: { saved: number; total: number }) {
    (canSaveOffline as unknown as Mock).mockReturnValue(true);
    (saveGigForOffline as unknown as Mock).mockResolvedValue(outcome);
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Save for offline" }));
    return screen.findByText(`Saved ${outcome.saved} songs for offline.`);
  }

  it("comes into sight when the gig is saved for offline", async () => {
    await saveForOffline({ saved: 3, total: 3 });
    expect(scrolled.mock.calls).toEqual([["Saved 3 songs for offline."]]);
  });

  /** Presses Save in the details, with another name: it fails. */
  async function detailsFail() {
    mocked.updateGig.mockRejectedValue(new ApiError(500, "The server is down."));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Summer Show" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("The server is down.");
  }

  it("comes into sight when the details don't save", async () => {
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    // The form came into sight as it opened.
    scrolled.mockClear();
    await detailsFail();
    // The buttons too, the words last.
    expect(scrolled.mock.calls).toEqual([["CancelSave"], ["The server is down."]]);
  });

  it("stays until the details' next answer is there, then is said and in sight again, also with the same words", async () => {
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    await detailsFail();
    const first = screen.getByRole("alert");
    const { promise, fail } = later();
    mocked.updateGig.mockReturnValue(promise);
    scrolled.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("alert")).toBe(first);
    expect(scrolled).not.toHaveBeenCalled();
    await fail(new ApiError(500, "The server is down."));
    // A new one: a screen reader says it again.
    expect(screen.getByRole("alert")).toHaveTextContent("The server is down.");
    expect(screen.getByRole("alert")).not.toBe(first);
    expect(scrolled.mock.calls).toEqual([["CancelSave"], ["The server is down."]]);
  });

  it("keeps Reload off while the details are sent again", async () => {
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    mocked.updateGig.mockRejectedValueOnce(conflict(theirGig));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: "Reload" })).not.toHaveAttribute("aria-disabled");
    const { promise, fail } = later();
    mocked.updateGig.mockReturnValue(promise);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("button", { name: "Reload" })).toHaveAttribute("aria-disabled", "true");
    await fail(new ApiError(500, "The server is down."));
    expect(screen.getByRole("alert")).toHaveTextContent("The server is down.");
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("comes into sight each time the details don't save while the setlist is edited too", async () => {
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    scrolled.mockClear();
    for (const times of [1, 2]) {
      await detailsFail();
      await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2 * times));
      expect(scrolled).toHaveBeenLastCalledWith("The server is down.");
    }
  });

  it("doesn't move the page when the setlist doesn't save while the details are edited too", async () => {
    mocked.updateGig.mockRejectedValue(new ApiError(500, "The server is down."));
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.click(within(rowOf("Drag Alpha")).getByRole("button", { name: "Remove Alpha" }));
    scrolled.mockClear();
    saveSetlist();
    await screen.findByText("The server is down.");
    expect(scrolled).not.toHaveBeenCalled();
  });

  /** What the page says above the setlist while the gig is being deleted. */
  const deletingSaid = () => [...document.querySelectorAll('.gig-notes [role="status"]')].map((said) => said.textContent).join("");

  it("says in sight on a phone that the gig is being deleted, as More has closed", async () => {
    fakeSwitch(PHONE_LAYOUT, true);
    const { promise, fail } = later<void>();
    mocked.deleteGig.mockReturnValue(promise);
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
    expect(deletingSaid()).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    expect(deletingSaid()).toBe("Deleting...");
    expect(scrolled.mock.calls).toEqual([["Deleting..."]]);
    await fail(new ApiError(500, "The server is down."));
    expect(deletingSaid()).toBe("");
    expect(scrolled).toHaveBeenLastCalledWith("The server is down.");
  });

  it("leaves it to Delete gig on a computer, where that stays in sight", async () => {
    mocked.deleteGig.mockReturnValue(later<void>().promise);
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    expect(screen.getByRole("button", { name: "Deleting..." })).toBeInTheDocument();
    expect(deletingSaid()).toBe("");
  });

  it("comes into sight when a bandmate saved first while both are edited", async () => {
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit setlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    mocked.updateGig.mockRejectedValue(conflict(theirGig));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const reload = await screen.findByRole("button", { name: "Reload" });
    expect(scrolled).toHaveBeenLastCalledWith(reload.closest(".note")!.textContent);
  });

  it("comes into sight when a new cover photo doesn't save", async () => {
    mocked.uploadCover.mockRejectedValue(new ApiError(500, "The server is down."));
    renderGig();
    await screen.findByText(setlistRow("1. Alpha — Key: A"));
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    await screen.findByText("Your new cover photo isn't saved.");
    expect(scrolled.mock.calls.flat()).toContainEqual(expect.stringContaining("Your new cover photo isn't saved."));
  });

  it("stands above the setlist: the offline save, then what wasn't saved", async () => {
    mocked.deleteGig.mockRejectedValue(new ApiError(500, "The server is down."));
    const offline = await saveForOffline({ saved: 3, total: 3 });
    fireEvent.click(screen.getByRole("button", { name: "Delete gig" }));
    await answer("Delete gig");
    const said = await screen.findByText("The server is down.");
    const inOrder = [screen.getByRole("heading", { name: "Winter Show" }), offline, said, screen.getAllByRole("heading", { name: "Setlist" })[0]];
    const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(inOrder.slice(1).map((el, i) => after(inOrder[i], el))).toEqual([true, true, true]);
  });
});

describe("GigPage: editing the setlist", () => {
  // Some tests stand in for it, which jsdom doesn't have.
  afterEach(() => void delete (Element.prototype as Partial<Element>).scrollIntoView);

  const NO_SIGNAL = new ApiError(0, "Can't reach the server. Check your connection.");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const button = (name: string) => screen.getByRole("button", { name });
  const says = () => screen.queryAllByRole("alert").map((note) => note.textContent);

  async function edit(of: object = gig) {
    mocked.getGig.mockResolvedValue(of as typeof gig);
    renderGig();
    fireEvent.click(await screen.findByRole("button", { name: "Edit setlist" }));
  }

  /** Presses `name` with the focus on it, as from a keyboard. */
  function pressFocused(name: string) {
    button(name).focus();
    press(name);
  }

  it("moves the focus to the next X when a row is taken out, then the one before, then Add set break", async () => {
    await edit({ ...gig, setlist: sl("s1", "s2", "s3") });
    pressFocused("Remove Alpha");
    expect(button("Remove Beta")).toHaveFocus();
    pressFocused("Remove Gamma");
    expect(button("Remove Beta")).toHaveFocus();
    pressFocused("Remove Beta");
    expect(button("Add set break")).toHaveFocus();
  });

  it("says that the setlist is empty while it is edited", async () => {
    await edit({ ...gig, setlist: [] });
    expect(screen.getByText("No songs in the setlist yet.")).toBeInTheDocument();
    expect(screen.getByLabelText("Find songs to add")).toBeInTheDocument();
    // As on the gig's page, a set break alone is no song.
    press("Add set break");
    expect(screen.getByText("No songs in the setlist yet.")).toBeInTheDocument();
    tick("Alpha — Key: A");
    press("Add 1 song");
    expect(screen.queryByText("No songs in the setlist yet.")).toBeNull();
  });

  it("brings a new set break into sight", async () => {
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { shown.push(this); };
    await edit();
    press("Add set break");
    expect(shown.at(-1)).toBe(screen.getByRole("button", { name: "Drag Set 2" }).closest(".list-row"));
  });

  it("keeps the focus on Save and Cancel, which do nothing more, while it saves", async () => {
    await edit();
    const { promise, fail } = later();
    mocked.updateGig.mockReturnValue(promise);
    press("Remove Alpha");
    pressFocused("Save setlist");
    expect(button("Save setlist")).toHaveFocus();
    expect(button("Save setlist")).toHaveAttribute("aria-disabled", "true");
    expect(button("Cancel setlist changes")).toHaveAttribute("aria-disabled", "true");
    press("Save setlist");
    press("Cancel setlist changes");
    expect(asked()).toBeNull();
    expect(mocked.updateGig).toHaveBeenCalledTimes(1);
    await fail(NO_SIGNAL);
    expect(button("Save setlist")).not.toHaveAttribute("aria-disabled");
  });

  it("leaves why it didn't save where it is while it is saved again, and says it anew", async () => {
    await edit();
    mocked.updateGig.mockRejectedValueOnce(NO_SIGNAL);
    press("Remove Alpha");
    press("Save setlist");
    const first = await screen.findByRole("alert");
    const { promise, fail } = later();
    mocked.updateGig.mockReturnValue(promise);
    press("Save setlist");
    expect(screen.getByRole("alert")).toBe(first);
    await fail(NO_SIGNAL);
    expect(screen.getByRole("alert")).toHaveTextContent(NO_SIGNAL.message);
    expect(screen.getByRole("alert")).not.toBe(first);
  });

  it("says why the setlist didn't save while a bandmate's change still waits from Edit details", async () => {
    await edit();
    press("Remove Alpha");
    press("Edit details");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    mocked.updateGig.mockRejectedValueOnce(new ApiError(409, "Someone else changed this gig.", { ...gig, updatedAt: "v2" }));
    press("Save");
    await screen.findByText("Someone else changed this gig.");
    press("Cancel");
    await answer("Throw away");
    mocked.updateGig.mockRejectedValueOnce(NO_SIGNAL);
    press("Save setlist");
    await waitFor(() => expect(says()).toEqual(["Someone else changed this gig.Reload", NO_SIGNAL.message]));
  });

  it("keeps the unsaved changes to the setlist when Edit details is opened and saved (decision 11)", async () => {
    mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch, updatedAt: "v2" }));
    await edit();
    press("Remove Alpha");
    press("Edit details");
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Winter Ball" } });
    press("Save");
    // Under the Edit setlist heading, where the gig's name is once its details are shut.
    await screen.findByText("Winter Ball");
    expect(screen.getByRole("heading", { name: "Edit setlist" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    press("Save setlist");
    await waitFor(() => expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { setlist: sl("s2") }, "v2"));
  });

  const dialog = () => screen.queryByRole("dialog", { name: "Add songs" });
  const tick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
  const fresh = () => [...document.querySelectorAll(".setlist-edit .fresh .setlist-title")].map((el) => el.textContent);
  /** Whether the browser would ask before closing the tab. */
  const closingAsks = () => !fireEvent(window, new Event("beforeunload", { cancelable: true }));

  it("has Add songs beside the list on a computer", async () => {
    await edit();
    const side = screen.getByRole("complementary", { name: "Add songs" });
    expect(within(side).getByLabelText("Find songs to add")).toBeInTheDocument();
    // The only one: no button that opens a sheet of them.
    expect(side).toContainElement(screen.getByRole("button", { name: "Add songs" }));
    expect(dialog()).toBeNull();
  });

  it("opens Add songs as a sheet on a phone, which keeps what was ticked while it is shut", async () => {
    fakeSwitch(PHONE_LAYOUT, true);
    await edit({ ...gig, setlist: sl("s1") });
    expect(screen.queryByLabelText("Find songs to add")).toBeNull();
    press("Add songs");
    tick("Gamma — Key: E");
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Close" }));
    expect(dialog()).toBeNull();
    press("Add songs (1 ticked)");
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: E" })).toBeChecked();
  });

  it("shuts the sheet on adding, and shows the songs that came", async () => {
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { shown.push(this); };
    fakeSwitch(PHONE_LAYOUT, true);
    await edit({ ...gig, setlist: sl("s1") });
    press("Add songs");
    tick("Gamma — Key: E");
    tick("Beta — Key: C");
    press("Add 2 songs");
    expect(dialog()).toBeNull();
    expect(fresh()).toEqual(["Gamma", "Beta"]);
    expect(shown.at(-1)).toBe(screen.getByRole("button", { name: "Drag Beta" }).closest(".list-row"));
  });

  it("keeps the focus on the card once the last songs are added from it", async () => {
    await edit({ ...gig, setlist: sl("s1") });
    tick("Gamma — Key: E");
    tick("Beta — Key: C");
    pressFocused("Add 2 songs");
    expect(screen.getByText("Every song is already in the setlist.")).toHaveFocus();
  });

  it("says on a phone how many songs are still ticked once the sheet is shut", async () => {
    fakeSwitch(PHONE_LAYOUT, true);
    await edit({ ...gig, setlist: sl("s1") });
    press("Add songs");
    tick("Gamma — Key: E");
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Close" }));
    press("Add songs (1 ticked)");
    tick("Gamma — Key: E");
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Close" }));
    expect(button("Add songs")).toBeInTheDocument();
  });

  it("asks before Cancel or closing the tab loses songs that are ticked and not added", async () => {
    await edit({ ...gig, setlist: sl("s1") });
    tick("Gamma — Key: E");
    expect(closingAsks()).toBe(true);
    press("Cancel setlist changes");
    await answer("Throw away");
    expect(closingAsks()).toBe(false);
    press("Edit setlist");
    expect(screen.getByRole("checkbox", { name: "Gamma — Key: E" })).not.toBeChecked();
  });

  it.each([
    ["1 ticked song hasn't been added to the setlist.", ["Gamma — Key: E"]],
    ["2 ticked songs haven't been added to the setlist.", ["Gamma — Key: E", "Beta — Key: C"]],
  ])("asks before Save leaves out what is ticked: %s", async (text, names) => {
    mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch, updatedAt: "v2" }));
    await edit();
    press("Remove Beta");
    press("Remove Alpha");
    press("Add set break");
    tick("Alpha — Key: A");
    tick("Alpha — Key: A");
    for (const name of names) tick(name);
    press("Save setlist");
    expect(asked()).toContain(text);
    expect(mocked.updateGig).not.toHaveBeenCalled();
    await answer("Save without adding");
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toBeInTheDocument();
    expect(closingAsks()).toBe(false);
  });

  it("saves after a cover photo that began to save while it asked", async () => {
    const [upload, cover] = [later<string>(), later()];
    mocked.uploadCover.mockReturnValue(upload.promise);
    mocked.updateGig.mockReturnValueOnce(cover.promise);
    mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch, updatedAt: "v3" }));
    await edit();
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    press("Remove Beta");
    tick("Gamma — Key: E");
    press("Save setlist");
    await upload.answer("c1");
    await answer("Save without adding");
    expect(mocked.updateGig).toHaveBeenCalledTimes(1);
    await cover.answer({ ...gig, cover: "c1", updatedAt: "v2" });
    await waitFor(() => expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { setlist: sl("s1") }, "v2"));
    expect(await screen.findByRole("button", { name: "Edit setlist" })).toBeInTheDocument();
  });

  it("asks the same of a Save with nothing else changed, and then only shuts the editor", async () => {
    await edit({ ...gig, setlist: sl("s1") });
    tick("Gamma — Key: E");
    press("Save setlist");
    await answer("Save without adding");
    expect(screen.queryByRole("button", { name: "Drag Alpha" })).toBeNull();
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("asks before the tab closes on a note that is typed and not yet left", async () => {
    await edit();
    expect(closingAsks()).toBe(false);
    const note = screen.getByLabelText("Note for Alpha");
    fireEvent.change(note, { target: { value: "Slow " } });
    expect(note).toHaveValue("Slow ");
    expect(closingAsks()).toBe(true);
    fireEvent.change(note, { target: { value: "" } });
    expect(closingAsks()).toBe(false);
  });

  it("counts a set break's name as typed, and keeps the old one when it is left empty", async () => {
    await edit({ ...gig, setlist: [{ type: "break", id: "b1", label: "Set 2" }] });
    const box = screen.getByLabelText("Label for Set 2");
    fireEvent.change(box, { target: { value: "Encore" } });
    expect(closingAsks()).toBe(true);
    fireEvent.change(box, { target: { value: "" } });
    expect(box).toHaveValue("");
    expect(closingAsks()).toBe(false);
    fireEvent.blur(box);
    expect(box).toHaveValue("Set 2");
  });
});

