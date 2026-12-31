import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useParams, useSearchParams } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: { listGigs: vi.fn(), listSongs: vi.fn(), createGig: vi.fn(), importSongs: vi.fn(), readPlaylist: vi.fn() },
  };
});

import { UUID } from "../../netlify/functions/lib/checks";
import { COULD_NOT_READ_PHOTO } from "../../src/shared/types";
import { api, ApiError } from "../../src/app/api";
import GigsPage from "../../src/app/pages/GigsPage";
import { clearLists, loadList } from "../../src/app/listCache";
import { later } from "./later";
import { fakeMedia } from "./media";

beforeEach(() => clearLists());

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const song = (id: string, title: string, artist: string) => ({
  id, title, artist, sourceUrl: null, originalKey: "", bandKey: "", capo: 0, content: "", updatedAt: "x",
});
const tracks = [{ title: "Wonderwall", artist: "Oasis" }, { title: "Yellow", artist: "Coldplay" }];

function renderList() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<GigsPage />} />
        <Route path="/gigs/:id" element={<div>gig page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openForm() {
  renderList();
  // With no gigs yet, New gig moves into the box that says so once the list is there.
  await act(async () => {});
  fireEvent.click(await screen.findByRole("button", { name: "New gig" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pub" } });
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2099-12-31" } });
}

async function loadPlaylist() {
  fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
  fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
  fireEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText("Yellow");
}

beforeEach(() => {
  Object.values(mocked).forEach((f) => f.mockReset());
  mocked.listGigs.mockResolvedValue([]);
  mocked.listSongs.mockResolvedValue([{ ...song("s1", "Wonderwall", "Oasis") }]);
  mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks, truncated: false });
  mocked.importSongs.mockResolvedValue([song("s1", "Wonderwall", "Oasis"), song("s2", "Yellow", "Coldplay")]);
  mocked.createGig.mockResolvedValue({ id: "g9", name: "Pub", date: "2099-12-31", setlist: [], songIds: [] });
});

describe("GigsPage playlist import", () => {
  it("loads the songs list once when the playlist section is opened", async () => {
    await openForm();
    expect(mocked.listSongs).not.toHaveBeenCalled();
    await loadPlaylist();
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
    expect(within(screen.getByText("Wonderwall").closest("label")!).getByText("in Songs")).toBeInTheDocument();
  });

  it("uses the songs list the app already has, without asking the server again", async () => {
    await loadList("songs");
    await openForm();
    await loadPlaylist();
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
    expect(within(screen.getByText("Wonderwall").closest("label")!).getByText("in Songs")).toBeInTheDocument();
  });

  it("creates the gig with the playlist as its setlist, in order", async () => {
    await openForm();
    await loadPlaylist();
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(await screen.findByText("gig page")).toBeInTheDocument();
    expect(mocked.importSongs).toHaveBeenCalledWith(tracks, mocked.createGig.mock.lastCall![0].id);
    expect(mocked.createGig).toHaveBeenCalledWith({
      id: expect.stringMatching(UUID),
      attempt: 1,
      name: "Pub",
      date: "2099-12-31",
      start: "",
      location: "",
      setlist: [{ type: "song", songId: "s1" }, { type: "song", songId: "s2" }],
    });
  });

  it("puts the focus in the link box when Import Playlist makes way for it, but not when the form opens again", async () => {
    await openForm();
    screen.getByRole("button", { name: "Import Playlist" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    expect(screen.getByLabelText("Spotify playlist")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "New gig" }));
    expect(screen.getByLabelText("Spotify playlist")).not.toHaveFocus();
  });

  it("keeps the playlist part too after Cancel, out of reach until the form opens again: link, songs, ticks and pasted list", async () => {
    await openForm();
    await loadPlaylist();
    const wonderwall = () => within(screen.getByText("Wonderwall").closest("label")!).getByRole("checkbox");
    fireEvent.click(wonderwall());
    const reopen = () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("form")).toBeNull();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("checkbox")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "New gig" }));
    };
    reopen();
    expect(screen.getByLabelText("Spotify playlist")).toHaveValue("https://open.spotify.com/playlist/x");
    expect(wonderwall()).not.toBeChecked();
    expect(mocked.readPlaylist).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("gig page");
    expect(mocked.importSongs.mock.lastCall![0]).toEqual([tracks[1]]);

    cleanup();
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: "Creep - Radiohead" } });
    reopen();
    expect(screen.getByLabelText("Paste track list")).toHaveValue("Creep - Radiohead");
    expect(screen.getByLabelText("Paste track list")).not.toHaveFocus();
  });

  it("only imports the ticked tracks", async () => {
    mocked.importSongs.mockResolvedValue([song("s2", "Yellow", "Coldplay")]);
    await openForm();
    await loadPlaylist();
    fireEvent.click(within(screen.getByText("Wonderwall").closest("label")!).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("gig page");
    expect(mocked.importSongs).toHaveBeenCalledWith([tracks[1]], expect.stringMatching(UUID));
  });

  it("creates an empty gig, without the spaces around its name, when no playlist is used", async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Pub " } });
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("gig page");
    expect(mocked.importSongs).not.toHaveBeenCalled();
    expect(mocked.createGig).toHaveBeenCalledWith({ id: expect.stringMatching(UUID), attempt: 1, name: "Pub", date: "2099-12-31", start: "", location: "", setlist: [] });
  });

  it("saves the start time and location, and shows them on the gigs that have them", async () => {
    mocked.listGigs.mockResolvedValue([
      { id: "g1", name: "Next", date: "2099-01-01", setlist: [], start: "22:00", location: "Riverside Hall" },
      { id: "g2", name: "Later", date: "2099-01-02", setlist: [], start: "17:30", location: "" },
    ]);
    await openForm();
    expect(screen.getByText("Riverside Hall")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Later/ })).toHaveTextContent("Starts at 17:30");
    fireEvent.click(screen.getByRole("button", { name: "Start time: Not set" }));
    fireEvent.keyDown(screen.getByRole("spinbutton", { name: "Start time, hour" }), { key: "ArrowDown" });
    fireEvent.change(screen.getByLabelText(/^Location/), { target: { value: "Old Town" } });
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await waitFor(() => expect(mocked.createGig).toHaveBeenCalledWith(expect.objectContaining({ start: "20:00", location: "Old Town" })));
  });

  it("keeps everything when the gig can't be saved, and trying again works", async () => {
    mocked.createGig.mockRejectedValueOnce(new ApiError(500, "Server is down"));
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Start time: Not set" }));
    fireEvent.change(screen.getByLabelText(/^Location/), { target: { value: "Old Town" } });
    await loadPlaylist();
    const ticks = () => ["Wonderwall", "Yellow"].map((title) => within(screen.getByText(title).closest("label")!).getByRole<HTMLInputElement>("checkbox").checked);
    fireEvent.click(screen.getByText("Wonderwall"));
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(await screen.findByText("Server is down")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Pub");
    expect(screen.getByLabelText("Date")).toHaveValue("2099-12-31");
    expect(screen.getByRole("button", { name: "Start time: 19:00" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Location/)).toHaveValue("Old Town");
    expect(screen.getByLabelText("Spotify playlist")).toHaveValue("https://open.spotify.com/playlist/x");
    expect(ticks()).toEqual([false, true]);
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(await screen.findByText("gig page")).toBeInTheDocument();
    expect(mocked.importSongs).toHaveBeenCalledTimes(2);
    expect(mocked.createGig).toHaveBeenCalledTimes(2);
  });

  it("sends the same id with every try and the number of the try, and starts anew once the form is opened again", async () => {
    mocked.createGig.mockRejectedValue(new ApiError(500, "Server is down"));
    await openForm();
    const send = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Create gig" })).toBeEnabled());
      return mocked.createGig.mock.lastCall![0] as { id: string; attempt: number };
    };
    const first = await send();
    expect(first.id).toMatch(UUID);
    expect(first.attempt).toBe(1);
    expect(await send()).toEqual({ ...first, attempt: 2 });
    expect(await send()).toEqual({ ...first, attempt: 3 });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "New gig" }));
    const reopened = await send();
    expect(reopened.id).not.toBe(first.id);
    expect(reopened.attempt).toBe(1);
    expect(mocked.createGig).toHaveBeenCalledTimes(4);
  });

  it("creates nothing while more songs are ticked than a setlist holds, and says how many to untick", async () => {
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    const lines = Array.from({ length: 101 }, (_, i) => `Song ${i} - Band`);
    fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: lines.join("\n") } });
    const create = screen.getByRole("button", { name: "Create gig" });
    fireEvent.submit(create.closest("form")!);
    expect(mocked.importSongs).not.toHaveBeenCalled();
    expect(mocked.createGig).not.toHaveBeenCalled();
    expect(screen.getByText("A setlist can hold 100 songs. Untick 1 to go on.")).toBeInTheDocument();
    expect(create).toHaveAttribute("aria-disabled", "true");
    const last = within(screen.getByText("Song 100").closest("label")!).getByRole("checkbox");
    expect(last).toBeChecked();

    fireEvent.click(last);
    expect(screen.queryByText(/to go on/)).toBeNull();
    fireEvent.click(create);
    await screen.findByText("gig page");
    expect(mocked.importSongs.mock.calls[0][0]).toHaveLength(100);
  });

  it("does not create the gig when the songs can't be imported", async () => {
    mocked.importSongs.mockRejectedValue(new ApiError(400, "title is required"));
    await openForm();
    await loadPlaylist();
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(await screen.findByText("title is required")).toBeInTheDocument();
    expect(mocked.createGig).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Name")).toHaveValue("Pub");
    await waitFor(() => expect(screen.getByRole("button", { name: "Create gig" })).toBeEnabled());
  });
});

describe("GigsPage new gig", () => {
  const newGig = () => screen.getByRole("button", { name: "New gig" });
  const name = () => screen.getByLabelText("Name");

  it.each([
    { what: "no gigs yet", gigs: [] },
    { what: "a next gig", gigs: [{ id: "g1", name: "Next", date: "2099-01-01", setlist: [] }] },
  ])("puts the keyboard in the form, and back on New gig after Cancel, which keeps what was typed: $what", async ({ gigs }) => {
    mocked.listGigs.mockResolvedValue(gigs);
    await openForm();
    expect(name()).toHaveFocus();
    expect(screen.queryByRole("button", { name: "New gig" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(newGig()).toHaveFocus();
    fireEvent.click(newGig());
    expect(name()).toHaveValue("Pub");
  });

  it("puts the focus on the form itself on a phone, where a box would open the keyboard", async () => {
    fakeMedia((query) => ({ matches: query === "(pointer: coarse)" }));
    await openForm();
    expect(screen.getByRole("form", { name: "New gig" })).toHaveFocus();
    screen.getByRole("button", { name: "Import Playlist" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    expect(screen.getByRole("form", { name: "New gig" })).toHaveFocus();
  });

  it("shows its name as a heading", async () => {
    await openForm();
    expect(within(screen.getByRole("form", { name: "New gig" })).getByRole("heading", { name: "New gig" })).toBeInTheDocument();
  });

  it("asks for a name and a date in one line, marks the boxes that are empty until something is in them, and keeps the rest", async () => {
    await openForm();
    const boxes = () => ["Name", "Date"].map((label) => screen.getByLabelText(label).getAttribute("aria-invalid"));
    const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type(/^Location/, "Old Town");
    type("Name", " ");
    type("Date", "");
    expect(boxes()).toEqual([null, null]);
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name and a date.");
    expect(boxes()).toEqual(["true", "true"]);
    for (const label of ["Name", "Date"]) expect(screen.getByLabelText(label)).toHaveAccessibleDescription("Enter a name and a date.");
    expect(screen.getByLabelText(/^Location/)).toHaveValue("Old Town");
    type("Name", "Pub");
    expect(boxes()).toEqual([null, "true"]);
    expect(screen.getByLabelText("Name")).not.toHaveAccessibleDescription();
    type("Date", "2099-12-31");
    expect(boxes()).toEqual([null, null]);
    expect(mocked.createGig).not.toHaveBeenCalled();
  });

  it("marks a box only for what is said about that box: not a date in the past for a missing name, nor a missing name for the date", async () => {
    await openForm();
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const create = () => fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    type("Name", "");
    type("Date", "2020-01-01");
    create();
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("Enter a name and a date.");
    expect(screen.getByLabelText("Date")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Date")).not.toHaveAccessibleDescription();
    type("Name", "Pub");
    create();
    type("Name", "");
    expect(screen.getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Name")).not.toHaveAccessibleDescription();
    expect(screen.getByLabelText("Date")).toHaveAccessibleDescription("The date can't be in the past.");
    // Emptied to enter another one: still the date that is wrong.
    type("Date", "");
    expect(screen.getByLabelText("Date")).toHaveAttribute("aria-invalid", "true");
  });

  it("marks no box for a failure that is not about one", async () => {
    mocked.createGig.mockRejectedValue(new ApiError(500, "Server is down"));
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("Server is down");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
    expect(screen.getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
  });

  it("no longer says after Cancel what was wrong before it", async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(newGig());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("no longer says after Cancel that a photo couldn't be read, also when that came out later", async () => {
    await openForm();
    // A file that is no picture: jsdom has no way to read one.
    const pickBadPhoto = () => fireEvent.change(document.querySelector('.cover-buttons input[type="file"]')!, { target: { files: [new File(["x"], "x.txt")] } });
    const reopen = () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.click(newGig());
    };
    pickBadPhoto();
    expect(await screen.findByRole("alert")).toHaveTextContent(COULD_NOT_READ_PHOTO);
    reopen();
    expect(screen.queryByRole("alert")).toBeNull();

    pickBadPhoto();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {});
    fireEvent.click(newGig());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("no longer says after Cancel that the playlist couldn't be loaded, also when that came out later, and keeps the link and the list", async () => {
    const answer = later();
    mocked.readPlaylist.mockRejectedValueOnce(new ApiError(400, "That link isn't a Spotify playlist")).mockReturnValueOnce(answer.promise);
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Import Playlist" }));
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: "https://example.com/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That link isn't a Spotify playlist");
    fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: "Creep - Radiohead" } });
    const cancel = () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const reopen = () => {
      fireEvent.click(newGig());
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByLabelText("Spotify playlist")).toHaveValue("https://example.com/x");
      expect(screen.getByLabelText("Paste track list")).toHaveValue("Creep - Radiohead");
      expect(screen.getByRole("checkbox")).toBeChecked();
    };
    cancel();
    reopen();

    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    cancel();
    await answer.fail(new ApiError(500, "Server is down"));
    reopen();
  });

  it("shows an error when creating fails", async () => {
    mocked.createGig.mockRejectedValue(new ApiError(400, "bad date"));
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("bad date");
  });

  it("says what went wrong until the next answer is there, and then anew, also with the same words", async () => {
    mocked.createGig.mockRejectedValueOnce(new ApiError(400, "bad date"));
    await openForm();
    const create = screen.getByRole("button", { name: "Create gig" });
    fireEvent.click(create);
    const first = await screen.findByRole("alert");
    const answer = later();
    mocked.createGig.mockReturnValue(answer.promise);
    fireEvent.click(create);
    expect(create).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("alert")).toBe(first);
    await answer.fail(new ApiError(400, "bad date"));
    expect(screen.getByRole("alert")).toHaveTextContent("bad date");
    expect(screen.getByRole("alert")).not.toBe(first);
  });

  describe("past dates", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 20, 15, 0) });
    });
    afterEach(() => vi.useRealTimers());

    it("blocks a past date and does not create the gig", async () => {
      await openForm();
      expect(screen.getByLabelText("Date")).toHaveAttribute("min", "2026-12-20");
      fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-19" } });
      fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("The date can't be in the past.");
      expect(screen.getByLabelText("Date")).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByLabelText("Date")).toHaveAccessibleDescription("The date can't be in the past.");
      expect(screen.getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
      fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-20" } });
      expect(screen.getByLabelText("Date")).not.toHaveAttribute("aria-invalid");
      expect(mocked.createGig).not.toHaveBeenCalled();
    });

    it("allows today", async () => {
      await openForm();
      fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-20" } });
      fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
      await waitFor(() => expect(mocked.createGig).toHaveBeenCalled());
    });
  });
});

describe("GigsPage next gig and past gigs", () => {
  it("makes New gig the main button only once it is known that there is no next gig", async () => {
    let answer: (gigs: never[]) => void = () => {};
    mocked.listGigs.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderList();
    expect(screen.getByRole("button", { name: "New gig" })).not.toHaveClass("primary");
    answer([]);
    await screen.findByText("No gigs yet. Add the first one.");
    expect(screen.getByRole("button", { name: "New gig" })).toHaveClass("primary");
  });

  it.each([true, false])("New gig keeps the focus, if it had that (%s), when it moves into the box that says there are none", async (had) => {
    const list = later();
    mocked.listGigs.mockReturnValue(list.promise);
    renderList();
    if (had) screen.getByRole("button", { name: "New gig" }).focus();
    await list.answer([]);
    expect(screen.getByText(/No gigs yet/).parentElement).toContainElement(screen.getByRole("button", { name: "New gig" }));
    expect(document.activeElement).toBe(had ? screen.getByRole("button", { name: "New gig" }) : document.body);
  });

  it("says why when the gigs can't be loaded, and still offers New gig", async () => {
    mocked.listGigs.mockRejectedValue(new ApiError(0, "Failed to fetch"));
    renderList();
    expect(await screen.findByRole("alert")).toHaveTextContent("You need a connection to see the gigs.");
    expect(screen.getByRole("button", { name: "New gig" })).toHaveClass("primary");
    expect(screen.queryByText(/No gigs yet/)).toBeNull();
  });

  const g = (id: string, name: string, date: string, songs: string[] = []) => ({
    id, name, date, setlist: songs.map((songId) => ({ type: "song" as const, songId })), songIds: songs, cover: "",
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 17, 12));
  });
  afterEach(() => vi.useRealTimers());

  function renderWithSong() {
    return render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<GigsPage />} />
          <Route path="/gigs/:id" element={<div>gig page</div>} />
          <Route path="/songs/:id" element={<SongProbe />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("lists gigs with name and date", async () => {
    mocked.listGigs.mockResolvedValue([g("g2", "New Year", "2027-01-01"), g("g1", "Winter Show", "2026-12-20", ["s1", "s2"])]);
    renderList();
    expect(await screen.findByText("New Year")).toBeInTheDocument();
    expect(screen.getByText(/^Fri, 1 Jan 2027/)).toBeInTheDocument();
    expect(screen.getByText("Winter Show").closest("a")).toHaveAttribute("href", "/gigs/g1");
  });

  it("shows the soonest upcoming gig as a large card, with its song count and how many days away it is, and the other upcoming ones after it by date", async () => {
    mocked.listGigs.mockResolvedValue([
      g("b", "Later", "2027-01-10"),
      g("a", "Soon", "2026-12-20", ["s1", "s2"]),
      g("d", "Between", "2026-12-28"),
      g("c", "October", "2026-10-01"),
    ]);
    renderList();
    const next = await screen.findByRole("region", { name: "Next up" });
    expect(within(next).getByRole("heading", { name: "Soon" })).toBeInTheDocument();
    expect(within(next).getByRole("img", { name: "3 days to go" })).toHaveTextContent("3days to go");
    expect(next).toHaveTextContent("Sun, 20 Dec 2026 · 2 songs");
    expect(within(next).getByRole("link", { name: "Open setlist" })).toHaveAttribute("href", "/gigs/a");
    const upcoming = screen.getByRole("region", { name: "Upcoming" });
    expect(within(upcoming).getAllByRole("link").map((l) => l.textContent)).toEqual([
      expect.stringContaining("Between"),
      expect.stringContaining("Later"),
    ]);
    expect(upcoming).toHaveTextContent("Sun, 10 Jan 2027 · No songs yet");
  });

  it("says Today, Tomorrow and 1 song", async () => {
    mocked.listGigs.mockResolvedValue([g("a", "Tonight", "2026-12-17", ["s1"])]);
    renderList();
    const next = await screen.findByRole("region", { name: "Next up" });
    expect(within(next).getByRole("img", { name: "Today" })).toHaveTextContent(/^Today$/);
    expect(next).toHaveTextContent("1 song");
    expect(screen.queryByRole("region", { name: "Upcoming" })).not.toBeInTheDocument();
    cleanupList();
    mocked.listGigs.mockResolvedValue([g("a", "Tomorrow gig", "2026-12-18")]);
    renderList();
    expect(within(await screen.findByRole("region", { name: "Next up" })).getByRole("img", { name: "Tomorrow" })).toHaveTextContent(/^Tomorrow$/);
  });

  it("opens the gig's first song in stage mode from Stage mode, and offers no Stage mode without songs", async () => {
    mocked.listGigs.mockResolvedValue([g("a", "Soon", "2026-12-20", ["s7", "s8"])]);
    renderWithSong();
    const next = await screen.findByRole("region", { name: "Next up" });
    fireEvent.click(within(next).getByRole("link", { name: "Stage mode" }));
    expect(await screen.findByText("song s7 gig=a stage=true")).toBeInTheDocument();
    cleanupList();
    mocked.listGigs.mockResolvedValue([g("a", "Empty", "2026-12-20")]);
    renderList();
    await screen.findByRole("region", { name: "Next up" });
    expect(screen.queryByRole("link", { name: "Stage mode" })).not.toBeInTheDocument();
  });

  it("keeps past gigs folded behind Show past gigs", async () => {
    mocked.listGigs.mockResolvedValue([g("a", "Soon", "2026-12-20"), g("c", "October", "2026-10-01")]);
    renderList();
    const show = await screen.findByRole("button", { name: "Show past gigs" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("October")).not.toBeInTheDocument();
    fireEvent.click(show);
    expect(within(screen.getByRole("region", { name: "Past" })).getByText("October")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide past gigs" }));
    expect(screen.queryByText("October")).not.toBeInTheDocument();
  });

  it("has no Past section when there are no past gigs", async () => {
    mocked.listGigs.mockResolvedValue([g("a", "Soon", "2026-12-20")]);
    renderList();
    await screen.findByRole("region", { name: "Next up" });
    expect(screen.queryByRole("region", { name: "Past" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show past gigs" })).not.toBeInTheDocument();
  });

  it("still says No upcoming gigs when only past ones exist", async () => {
    mocked.listGigs.mockResolvedValue([g("c", "October", "2026-10-01")]);
    renderList();
    expect(within(await screen.findByRole("region", { name: "Upcoming" })).getByText("No upcoming gigs.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Next up" })).not.toBeInTheDocument();
  });
});

function SongProbe() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const state = useLocation().state as { openStage?: boolean } | null;
  return <div>{`song ${id} gig=${params.get("gig")} stage=${!!state?.openStage}`}</div>;
}

function cleanupList() {
  cleanup();
  clearLists();
}
