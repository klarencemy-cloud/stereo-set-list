import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return {
    ...actual,
    api: {
      listGigs: vi.fn(),
      getGig: vi.fn(),
      createGig: vi.fn(),
      updateGig: vi.fn(),
      listSongs: vi.fn(),
      importSongs: vi.fn(),
      readPlaylist: vi.fn(),
      uploadCover: vi.fn(),
    },
  };
});

// The phone's shrinking needs a real canvas, which the test browser doesn't have.
vi.mock("../../src/app/cover", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/cover")>("../../src/app/cover");
  return { ...actual, shrinkPhoto: vi.fn() };
});

import { api, ApiError } from "../../src/app/api";
import { coverUrl, shrinkPhoto } from "../../src/app/cover";
import { COULD_NOT_READ_PHOTO } from "../../src/shared/types";
import GigsPage from "../../src/app/pages/GigsPage";
import GigPage from "../../src/app/pages/GigPage";
import ImportPlaylistPage from "../../src/app/pages/ImportPlaylistPage";
import { CACHE_TTL_MS } from "../../src/app/cache";
import { clearLists, refreshList } from "../../src/app/listCache";
import { clearSongCache, rememberGig } from "../../src/app/songCache";
import { memoryMe, setPerson } from "../../src/app/me";
import type { Gig } from "../../src/shared/types";
import { later } from "./later";
import { answer, asked, waysToSayNo } from "./question";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const shrink = shrinkPhoto as unknown as ReturnType<typeof vi.fn>;
const SPOTIFY_COVER = "https://i.scdn.co/image/playlist-cover";
/** The letter shown when there is no photo: of Stereobloc HQ, the open one. */
const LETTER = "S";
const BAND_PHOTO = "33333333-3333-4333-8333-333333333333";
const ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const tracks = [{ title: "Yellow", artist: "Coldplay" }];
const song = { id: "s1", title: "Yellow", artist: "Coldplay", sourceUrl: null, originalKey: "", bandKey: "", capo: 0, content: "", updatedAt: "x" };
const gig = { id: "g1", name: "Winter Show", date: "2026-12-20", setlist: [], songIds: [], cover: "", updatedAt: "v1" };

const PICTURE_LINE = "This playlist's picture becomes the gig's photo.";
/** What a cover shows: a photo's address, or a letter. */
const coverShown = (scope: ParentNode = document) =>
  scope.querySelector(".gig-cover img")?.getAttribute("src") ?? scope.querySelector(".gig-cover")?.textContent;
const theBand = (cover: string, name = "Stereobloc HQ") =>
  setPerson({ ...memoryMe()!, hqs: [{ id: "h1", name, cover, role: "owner" }] });
const pickPhoto = (label: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(["x"], "me.heic", { type: "image/heic" })] } });

beforeEach(() => {
  theBand("");
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  shrink.mockReset();
  shrink.mockResolvedValue(new Blob(["small"], { type: "image/jpeg" }));
  URL.createObjectURL = vi.fn(() => "blob:shrunk-photo");
  URL.revokeObjectURL = vi.fn();
  mocked.listGigs.mockResolvedValue([]);
  mocked.listSongs.mockResolvedValue([song]);
  mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks, truncated: false, cover: SPOTIFY_COVER });
  mocked.importSongs.mockResolvedValue([song]);
  mocked.createGig.mockResolvedValue({ ...gig, id: "g9" });
  mocked.uploadCover.mockResolvedValue(ID);
  mocked.getGig.mockResolvedValue({ ...gig });
  mocked.updateGig.mockImplementation(async (_id: string, patch: object) => ({ ...gig, ...patch, updatedAt: "v2" }));
});

function renderAt(path: string) {
  // A data router, as the app has: the gig page's warning before leaving with unsaved changes needs one.
  const router = createMemoryRouter(
    [
      { path: "/", element: <GigsPage /> },
      { path: "/gigs/:id", element: path === "/" ? <div>gig page</div> : <GigPage /> },
      { path: "/gigs/:id/import", element: <ImportPlaylistPage /> },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

async function openForm() {
  renderAt("/");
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
  // The form hears of the ticked songs and the cover just after the list shows: let that finish before going on.
  await act(async () => {});
}

describe("Gigs list cover photos", () => {
  it("shows each gig's cover photo beside it, and a letter for a gig without one", async () => {
    mocked.listGigs.mockResolvedValue([
      { ...gig, id: "a", name: "With photo", date: "2099-01-02", cover: ID },
      { ...gig, id: "b", name: "Without", date: "2099-01-01", cover: "" },
      // An offline copy saved before cover photos existed.
      { ...gig, id: "c", name: "Old copy", date: "2099-01-01", cover: undefined },
    ]);
    renderAt("/");
    const row = (name: string) => screen.getByText(name).closest("li, section")!;
    await screen.findByText("With photo");
    expect(coverShown(row("With photo"))).toBe(`/api/hq/h1/covers/${ID}`);
    expect(coverShown(row("Without"))).toBe(LETTER);
    expect(coverShown(row("Old copy"))).toBe(LETTER);
  });

  it("shows a letter when a cover photo can't load (offline and not saved on this phone)", async () => {
    mocked.listGigs.mockResolvedValue([{ ...gig, date: "2099-01-01", cover: ID }]);
    renderAt("/");
    await screen.findByText("Winter Show");
    fireEvent.error(document.querySelector(".gig-cover img")!);
    expect(coverShown()).toBe(LETTER);
  });
});

describe("the band's own photo", () => {
  const PLACES: [string, string, () => Promise<unknown>][] = [
    ["the next gig", "/", () => screen.findByText("Winter Show")],
    ["the gig page", "/gigs/g1", () => screen.findByRole("heading", { name: "Winter Show" })],
  ];
  const show = async (cover: string, path: string, open: () => Promise<unknown>) => {
    clearSongCache();
    clearLists();
    mocked.listGigs.mockResolvedValue([{ ...gig, date: "2099-01-01", cover }]);
    mocked.getGig.mockResolvedValue({ ...gig, cover });
    renderAt(path);
    await open();
  };
  const fail = () => fireEvent.error(document.querySelector(".gig-cover img")!);

  it("a gig with no photo shows the band cover photo, and one with a photo its own", async () => {
    theBand(BAND_PHOTO);
    for (const [, path, open] of PLACES) {
      for (const [cover, shown] of [["", BAND_PHOTO], [ID, ID]]) {
        await show(cover, path, open);
        expect(coverShown()).toBe(`/api/hq/h1/covers/${shown}`);
        cleanup();
      }
    }
  });

  it.each([["Stereobloc HQ", "S"], ["🎸 the amps", "T"], ["amps", "A"]])("a gig in an HQ without a photo shows its first letter (%s)", async (name, letter) => {
    theBand("", name);
    for (const [, path, open] of PLACES) {
      await show("", path, open);
      expect(coverShown()).toBe(letter);
      cleanup();
    }
  });

  it.each(PLACES)("comes after a gig's photo that can't load, and before the letter: %s", async (_where, path, open) => {
    theBand(BAND_PHOTO);
    await show(ID, path, open);
    fail();
    expect(coverShown()).toBe(`/api/hq/h1/covers/${BAND_PHOTO}`);
    fail();
    expect(coverShown()).toBe(LETTER);
    act(() => theBand("c2"));
    expect(coverShown()).toBe("/api/hq/h1/covers/c2");
  });

  it("isn't the gig's: there is none to change or remove, and none is saved", async () => {
    theBand(BAND_PHOTO);
    await show("", "/gigs/g1", PLACES[1][2]);
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
    cleanup();
    await openForm();
    expect(coverShown()).toBe(`/api/hq/h1/covers/${BAND_PHOTO}`);
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
  });
});

describe("New gig cover photo", () => {
  it("starts with a letter, then shows the playlist's cover once the playlist loads, and saves it", async () => {
    await openForm();
    expect(coverShown()).toBe(LETTER);
    await loadPlaylist();
    expect(coverShown()).toBe(SPOTIFY_COVER);
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("gig page");
    expect(mocked.uploadCover).not.toHaveBeenCalled();
    expect(mocked.createGig).toHaveBeenCalledWith(expect.objectContaining({ name: "Pub", spotifyCover: SPOTIFY_COVER }));
    expect(mocked.createGig.mock.calls[0][0]).not.toHaveProperty("cover");
  });

  it("an added photo replaces the playlist cover, whichever comes first, and is saved without it", async () => {
    await openForm();
    pickPhoto("Add photo");
    await waitFor(() => expect(coverShown()).toBe("blob:shrunk-photo"));
    await loadPlaylist();
    expect(coverShown()).toBe("blob:shrunk-photo");
    expect(screen.queryByText(PICTURE_LINE)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("gig page");
    expect(mocked.uploadCover).toHaveBeenCalledWith(await shrink.mock.results[0].value);
    expect(mocked.createGig.mock.calls[0][0]).toMatchObject({ cover: ID });
    expect(mocked.createGig.mock.calls[0][0]).not.toHaveProperty("spotifyCover");
  });

  it("removing the added photo brings back the playlist cover", async () => {
    await openForm();
    await loadPlaylist();
    pickPhoto("Add photo");
    await waitFor(() => expect(coverShown()).toBe("blob:shrunk-photo"));
    expect(screen.queryByText(PICTURE_LINE)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(coverShown()).toBe(SPOTIFY_COVER);
    expect(screen.getByText(PICTURE_LINE)).toBeInTheDocument();
  });

  it("creates no gig while an added photo is still being read, also once the form was closed and opened", async () => {
    let read = (_: Blob) => {};
    shrink.mockReturnValue(new Promise((r) => (read = r)));
    await openForm();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Big Show" } });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2099-01-02" } });
    pickPhoto("Add photo");
    for (const reopened of [false, true]) {
      if (reopened) {
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        fireEvent.click(screen.getByRole("button", { name: "New gig" }));
      }
      expect(screen.getByRole("button", { name: "Create gig" })).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByLabelText("Add photo")).toBeDisabled();
      fireEvent.submit(document.querySelector("form")!);
      await act(async () => {});
      expect(mocked.createGig).not.toHaveBeenCalled();
    }
    await act(async () => read(new Blob(["big"])));
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await waitFor(() => expect(mocked.createGig).toHaveBeenCalledWith(expect.objectContaining({ cover: expect.any(String) })));
  });

  it("says so when the photo can't be read, and keeps the cover it had", async () => {
    shrink.mockRejectedValue(new Error(COULD_NOT_READ_PHOTO));
    await openForm();
    pickPhoto("Add photo");
    expect(await screen.findByText("Couldn't read that photo. Try a JPEG or PNG.")).toBeInTheDocument();
    expect(coverShown()).toBe(LETTER);
  });

  it.each([
    { where: "New gig", open: openForm },
    {
      where: "the gig's page",
      open: async () => {
        renderAt("/gigs/g1");
        await screen.findByRole("heading", { name: "Winter Show" });
      },
    },
  ])("Remove photo takes away what was said about a file that is no picture: $where", async ({ open }) => {
    await open();
    pickPhoto("Add photo");
    const remove = await screen.findByRole("button", { name: "Remove photo" });
    await waitFor(() => expect(remove).toBeEnabled());
    shrink.mockRejectedValue(new Error(COULD_NOT_READ_PHOTO));
    pickPhoto("Change photo");
    expect(await screen.findByText(COULD_NOT_READ_PHOTO)).toBeInTheDocument();
    fireEvent.click(remove);
    await screen.findByLabelText("Add photo");
    expect(screen.queryByText(COULD_NOT_READ_PHOTO)).toBeNull();
  });

  it("keeps the added photo when the gig can't be saved, and uploads it again on retry", async () => {
    mocked.createGig.mockRejectedValueOnce(new ApiError(500, "Server is down"));
    await openForm();
    pickPhoto("Add photo");
    await waitFor(() => expect(coverShown()).toBe("blob:shrunk-photo"));
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    expect(await screen.findByText("Server is down")).toBeInTheDocument();
    expect(coverShown()).toBe("blob:shrunk-photo");
    fireEvent.click(screen.getByRole("button", { name: "Create gig" }));
    await screen.findByText("gig page");
    expect(mocked.uploadCover).toHaveBeenCalledTimes(2);
  });
});

describe("Gig page cover photo", () => {
  it("shows the cover photo beside the name, or a letter", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    expect(coverShown()).toBe(`/api/hq/h1/covers/${ID}`);
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeInTheDocument();
    expect(screen.getByLabelText("Change photo")).toBeInTheDocument();
  });

  it("Add photo uploads it and saves it on the gig, from the version this page loaded", async () => {
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    expect(coverShown()).toBe(LETTER);
    expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
    pickPhoto("Add photo");
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { cover: ID }, "v1"));
    await waitFor(() => expect(coverShown()).toBe(`/api/hq/h1/covers/${ID}`));
  });

  it("Remove photo goes back to the letter", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { cover: "" }, "v1"));
    expect(coverShown()).toBe(LETTER);
  });

  it("a change a bandmate beat you to is a conflict, offering Reload", async () => {
    mocked.updateGig.mockRejectedValue(
      new ApiError(409, "Someone else changed this gig. Reload to see their changes.", { ...gig, name: "Their name", updatedAt: "v2" }),
    );
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Add photo");
    expect(await screen.findByText(/Someone else changed this gig/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(coverShown()).toBe(LETTER);
  });

  it("keeps Reload on offer after a conflict, even when the details form is then sent blank", async () => {
    mocked.updateGig.mockRejectedValue(
      new ApiError(409, "Someone else changed this gig. Reload to see their changes.", { ...gig, name: "Their name", updatedAt: "v2" }),
    );
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Add photo");
    await screen.findByRole("button", { name: "Reload" });
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a name and a date.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  async function importPlaylist() {
    renderAt("/gigs/g1/import");
    fireEvent.change(await screen.findByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    await screen.findByText("Yellow");
    fireEvent.click(screen.getByRole("button", { name: "Add 1 song" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(1));
    return mocked.updateGig.mock.calls[0][1];
  }

  it("Import Playlist says a gig without a photo gets the playlist's picture, and sends it with the setlist", async () => {
    // Held back, so that the page is still there to look at.
    mocked.updateGig.mockReturnValue(new Promise(() => {}));
    expect(await importPlaylist()).toMatchObject({ spotifyCover: SPOTIFY_COVER });
    expect(screen.getByText(PICTURE_LINE)).toBeInTheDocument();
  });

  it("Import Playlist leaves the playlist's picture out for a gig with a photo of its own", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    mocked.updateGig.mockReturnValue(new Promise(() => {}));
    expect(await importPlaylist()).not.toHaveProperty("spotifyCover");
    expect(screen.queryByText(PICTURE_LINE)).toBeNull();
  });

  it.each([
    { ends: "it has loaded", event: "load" as const },
    { ends: "it can't be shown", event: "error" as const },
  ])("says that a picked photo is being saved until $ends, not only until the gig is saved", async ({ event }) => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    mocked.uploadCover.mockResolvedValue(OTHER_ID);
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Change photo");
    const next = await waitFor(() => {
      const img = document.querySelector<HTMLImageElement>(`.gig-head img[src="${coverUrl(OTHER_ID)}"]`);
      expect(img).not.toBeNull();
      return img!;
    });
    expect(screen.getByText("Saving the photo…")).toBeInTheDocument();
    fireEvent[event](next);
    expect(screen.queryByText("Saving the photo…")).toBeNull();
  });

  it("says that a picked photo is being saved until it is, and not that one is while the photo is removed", async () => {
    const upload = later<string>();
    mocked.uploadCover.mockReturnValue(upload.promise);
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Add photo");
    expect((await screen.findByText("Saving the photo…")).closest("[role=status]")).not.toBeNull();
    await upload.answer(ID);
    const remove = await screen.findByRole("button", { name: "Remove photo" });
    fireEvent.load(document.querySelector(".gig-cover img")!);
    await waitFor(() => expect(screen.queryByText("Saving the photo…")).toBeNull());
    fireEvent.click(remove);
    expect(screen.queryByText("Saving the photo…")).toBeNull();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledTimes(2));
  });

  it.each([
    {
      what: "another photo can't be uploaded",
      fails: () => {
        mocked.uploadCover.mockRejectedValue(new ApiError(500, "The server is down."));
        pickPhoto("Change photo");
      },
    },
    {
      what: "it can't be removed",
      fails: () => {
        mocked.updateGig.mockRejectedValue(new ApiError(500, "The server is down."));
        fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
      },
    },
  ])("no longer says that a photo is being saved when, before it has loaded, $what", async ({ fails }) => {
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Add photo");
    await screen.findByRole("button", { name: "Remove photo" });
    expect(screen.getByText("Saving the photo…")).toBeInTheDocument();
    fails();
    expect(await screen.findByText("The server is down.")).toBeInTheDocument();
    expect(coverShown()).toBe(coverUrl(ID));
    expect(screen.queryByText("Saving the photo…")).toBeNull();
  });

  it("the photo stays in sight until the one chosen in its place has loaded", async () => {
    const NEW = "44444444-4444-4444-8444-444444444444";
    mocked.uploadCover.mockResolvedValue(NEW);
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    const underneath = () => document.querySelector<HTMLElement>(".gig-cover")!.style.backgroundImage;
    fireEvent.load(document.querySelector(".gig-cover img")!);
    expect(underneath()).toBe("");
    pickPhoto("Change photo");
    await waitFor(() => expect(coverShown()).toContain(NEW));
    expect(underneath()).toContain(ID);
    fireEvent.load(document.querySelector(".gig-cover img")!);
    expect(underneath()).toBe("");
  });

  it("Remove photo can't be pressed again while a photo is being saved, and keeps the focus", async () => {
    mocked.uploadCover.mockReturnValue(new Promise(() => {}));
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    renderAt("/gigs/g1");
    const remove = await screen.findByRole("button", { name: "Remove photo" });
    remove.focus();
    pickPhoto("Change photo");
    await waitFor(() => expect(remove).toHaveAttribute("aria-disabled", "true"));
    expect(remove).toHaveFocus();
    fireEvent.click(remove);
    expect(mocked.updateGig).not.toHaveBeenCalled();
  });

  it("keeps the picked photo when it can't be uploaded, and Try again saves it", async () => {
    mocked.uploadCover.mockRejectedValueOnce(new ApiError(0, "Can't reach the server. Check your connection."));
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Add photo");
    expect(await screen.findByText(/Can't reach the server/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { cover: ID }, "v1"));
    expect(mocked.uploadCover).toHaveBeenNthCalledWith(2, await shrink.mock.results[0].value);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument());
  });

  it("after a conflict and Reload, Try again puts the photo on the bandmate's version", async () => {
    mocked.updateGig.mockRejectedValueOnce(
      new ApiError(409, "Someone else changed this gig. Reload to see their changes.", { ...gig, name: "Their name", updatedAt: "v2" }),
    );
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Add photo");
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    expect(await screen.findByRole("heading", { name: "Their name" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { cover: ID }, "v2"));
  });

  it("a new pick or Remove photo drops the photo that wasn't saved", async () => {
    mocked.getGig.mockResolvedValue({ ...gig, cover: ID });
    mocked.uploadCover.mockRejectedValueOnce(new ApiError(500, "Server is down"));
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
    pickPhoto("Change photo");
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(mocked.updateGig).toHaveBeenCalledWith("g1", { cover: "" }, "v1"));
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    mocked.uploadCover.mockRejectedValueOnce(new ApiError(500, "Server is down"));
    pickPhoto("Add photo");
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    pickPhoto("Add photo");
    await waitFor(() => expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { cover: ID }, "v2"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument());
  });
});

describe("A bandmate's cover photo is never replaced without asking", () => {
  const THEIRS = "22222222-2222-4222-8222-222222222222";
  const theirGig = { ...gig, cover: THEIRS, updatedAt: "v2" };
  const conflict = () => new ApiError(409, "Someone else changed this gig. Reload to see their changes.", theirGig);
  const noSignal = () => new ApiError(0, "Can't reach the server. Check your connection.");
  const tryAgain = () => fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  async function openGig() {
    renderAt("/gigs/g1");
    await screen.findByRole("heading", { name: "Winter Show" });
  }

  /** Every way their photo gets on screen while one picked before it waits to be tried again. */
  const ROUTES: Record<string, () => Promise<void>> = {
    "a conflict, then Reload": async () => {
      mocked.updateGig.mockRejectedValueOnce(conflict());
      await openGig();
      pickPhoto("Add photo");
      fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    },
    "a conflict, then a second try with no signal": async () => {
      mocked.updateGig.mockRejectedValueOnce(conflict()).mockRejectedValueOnce(noSignal());
      await openGig();
      pickPhoto("Add photo");
      await screen.findByRole("button", { name: "Reload" });
      tryAgain();
      await screen.findByText(/Can't reach the server/);
    },
    "an upload that failed, then the gig arriving": async () => {
      // This phone has an old copy, and the server's is slow to come.
      rememberGig(gig as Gig);
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now + CACHE_TTL_MS + 1);
      const { promise, answer: arrive } = later();
      mocked.getGig.mockReturnValue(promise);
      await refreshList("songs");
      mocked.uploadCover.mockRejectedValueOnce(noSignal());
      await openGig();
      pickPhoto("Add photo");
      await screen.findByRole("button", { name: "Try again" });
      await arrive(theirGig);
    },
  };
  afterEach(() => void vi.restoreAllMocks());

  it.each(Object.keys(ROUTES))("Try again asks first after %s", async (route) => {
    await ROUTES[route]();
    await waitFor(() => expect(coverShown()).toBe(`/api/hq/h1/covers/${THEIRS}`));
    mocked.updateGig.mockClear();
    mocked.uploadCover.mockClear();

    for (const no of waysToSayNo("Cancel")) {
      tryAgain();
      expect(asked()).toBe("The cover photo has changed since you chose yours. Replace it?Replace photoCancel");
      await no();
      expect(asked()).toBeNull();
    }
    expect(mocked.uploadCover).not.toHaveBeenCalled();
    expect(mocked.updateGig).not.toHaveBeenCalled();
    // Theirs stays, and so does the picked photo.
    expect(coverShown()).toBe(`/api/hq/h1/covers/${THEIRS}`);

    // Said yes, and it failed: that answer still counts for their photo.
    mocked.updateGig.mockRejectedValueOnce(noSignal());
    screen.getByRole("button", { name: "Try again" }).focus();
    tryAgain();
    await answer("Replace photo");
    // Try again is gone while it tries.
    expect(screen.getAllByRole("heading", { name: "Setlist" })[0]).toHaveFocus();
    await waitFor(() => expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { cover: ID }, "v2"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled());
    tryAgain();
    await waitFor(() => expect(coverShown()).toBe(`/api/hq/h1/covers/${ID}`));
    expect(asked()).toBeNull();
  });

  it.each([
    { first: "a photo wasn't saved", stored: gig, start: () => pickPhoto("Add photo"), again: tryAgain },
    {
      first: "a photo wasn't removed",
      stored: { ...gig, cover: THEIRS },
      start: () => fireEvent.click(screen.getByRole("button", { name: "Remove photo" })),
      again: () => pickPhoto("Change photo"),
    },
  ])("says only why the last try failed, after $first", async ({ stored, start, again }) => {
    mocked.getGig.mockResolvedValue(stored);
    mocked.updateGig.mockRejectedValueOnce(new ApiError(500, "The server is down."));
    await openGig();
    start();
    await screen.findByText("The server is down.");
    mocked.uploadCover.mockRejectedValueOnce(noSignal());
    again();
    await screen.findByText(/Can't reach the server/);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByText("Your new cover photo isn't saved.")).toBeInTheDocument();
  });

  it("Try again doesn't ask when a bandmate changed something else", async () => {
    mocked.updateGig.mockRejectedValueOnce(new ApiError(409, "Someone else changed this gig.", { ...gig, name: "Their name", updatedAt: "v2" }));
    await openGig();
    pickPhoto("Add photo");
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    tryAgain();
    expect(asked()).toBeNull();
    await waitFor(() => expect(coverShown()).toBe(`/api/hq/h1/covers/${ID}`));
  });

  it("a photo of theirs that arrives while one uploads makes the save a conflict", async () => {
    rememberGig(gig as Gig);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + CACHE_TTL_MS + 1);
    let arrive = () => {};
    let uploaded = () => {};
    mocked.getGig.mockReturnValue(new Promise((resolve) => (arrive = () => resolve(theirGig))));
    mocked.uploadCover.mockReturnValue(new Promise((resolve) => (uploaded = () => resolve(ID))));
    await refreshList("songs");
    await openGig();
    pickPhoto("Add photo");
    await waitFor(() => expect(mocked.uploadCover).toHaveBeenCalled());
    await act(async () => arrive());
    await act(async () => uploaded());
    expect(mocked.updateGig).toHaveBeenCalledWith("g1", { cover: ID }, "v1");
  });

  it("replaces only the photo that was on show when it asked: one arriving meanwhile makes the save a conflict", async () => {
    rememberGig(gig as Gig);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + CACHE_TTL_MS + 1);
    const { promise, answer: arrive } = later();
    mocked.getGig.mockReturnValue(promise);
    mocked.updateGig.mockRejectedValueOnce(conflict());
    await refreshList("songs");
    await openGig();
    pickPhoto("Add photo");
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    tryAgain();
    await arrive({ ...theirGig, cover: BAND_PHOTO, updatedAt: "v3" });
    expect(coverShown()).toBe(`/api/hq/h1/covers/${THEIRS}`);
    await answer("Replace photo");
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { cover: ID }, "v2");
  });

  it("Reload waits while a second try uploads", async () => {
    mocked.updateGig.mockRejectedValue(conflict());
    await openGig();
    pickPhoto("Add photo");
    await screen.findByRole("button", { name: "Reload" });
    let uploaded = () => {};
    mocked.uploadCover.mockReturnValue(new Promise((resolve) => (uploaded = () => resolve(ID))));
    tryAgain();
    expect(screen.getByRole("button", { name: "Reload" })).toHaveAttribute("aria-disabled", "true");
    await act(async () => uploaded());
    expect(mocked.updateGig).toHaveBeenLastCalledWith("g1", { cover: ID }, "v1");
    expect(screen.getByRole("button", { name: "Reload" })).not.toHaveAttribute("aria-disabled");
  });
});
