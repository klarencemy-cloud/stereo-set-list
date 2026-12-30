import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, fireEvent, within } from "@testing-library/react";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { listTracks: vi.fn(), getTrackPart: vi.fn(), linkTrackSong: vi.fn(), deleteTrack: vi.fn(), updateTrack: vi.fn(), createTrack: vi.fn(), putTrackPart: vi.fn() } };
});

import { api, ApiError } from "../../src/app/api";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import TracksPage from "../../src/app/pages/TracksPage";
import { changeList, clearLists } from "../../src/app/listCache";
import { NowPlayingProvider } from "../../src/app/components/NowPlaying";

beforeEach(() => clearLists());
import { PHONE_LAYOUT } from "../../src/app/media";
import { downloadFileName } from "../../src/app/upload";
import { later } from "./later";
import { fakeSwitch } from "./media";
import { answer, asked, waysToSayNo } from "./question";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const track = { id: "t1", title: "Demo Song", size: 3, parts: 1, uploadedParts: 1, createdAt: "x" };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/tracks"]}>
      <NowPlayingProvider hqOpen>
        <Routes>
          <Route path="/tracks" element={<TracksPage />} />
          <Route path="/songs/:id" element={<SongStub />} />
        </Routes>
      </NowPlayingProvider>
    </MemoryRouter>,
  );
}
/** The page on a phone; what it returns makes the window as wide as a computer's. Without this it is that already. */
function onPhone() {
  const phone = fakeSwitch(PHONE_LAYOUT, true);
  return (isPhone: boolean) => act(() => phone.set(isPhone));
}
/** Presses a button as a keyboard does: the focus is on it. */
function press(name: string) {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
}
const sheet = (name: string) => screen.queryByRole("dialog", { name });
const titleBox = () => within(sheet("Rename")!).getByLabelText("Title");
const rename = (title: string) => {
  fireEvent.change(titleBox(), { target: { value: title } });
  press("Save");
};
const rowOf = (title: string) => screen.getByRole("button", { name: `Play ${title}` }).closest("li")!;
const picker = () => screen.getByLabelText(/^mp3 file \(max 25 MB\)/);
const mp3 = (name: string) => new File(["abc"], name, { type: "audio/mpeg" });
const pick = (file: File) => fireEvent.change(picker(), { target: { files: [file] } });
const uploadTitle = () => within(screen.getByRole("form", { name: "Upload recording" })).getByLabelText("Title");

function SongStub() {
  const { id } = useParams();
  return <p>song page {id}</p>;
}

describe("downloadFileName", () => {
  it("uses the title with .mp3 and strips characters that are unsafe in file names", () => {
    expect(downloadFileName("Demo Song")).toBe("Demo Song.mp3");
    expect(downloadFileName('A/B: "C"?')).toBe("A B C.mp3");
    expect(downloadFileName("  ")).toBe("track.mp3");
  });
});

describe("TracksPage rename", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValue([{ ...track }]);
    mocked.updateTrack.mockImplementation(async (_id: string, title: string) => ({ ...track, title }));
  });

  it("renames a track and shows the new title", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    expect(titleBox()).toHaveValue("Demo Song");
    rename(" Better ");
    await waitFor(() => expect(mocked.updateTrack).toHaveBeenCalledWith("t1", "Better"));
    expect(await screen.findByText("Better")).toBeInTheDocument();
    expect(sheet("Rename")).toBeNull();
  });

  it("cancel keeps the old title", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    fireEvent.change(titleBox(), { target: { value: "Other" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(sheet("Rename")).toBeNull();
    expect(screen.getByText("Demo Song")).toBeInTheDocument();
    expect(mocked.updateTrack).not.toHaveBeenCalled();
    // What was typed is not there the next time.
    fireEvent.click(screen.getByRole("button", { name: "Rename Demo Song" }));
    expect(titleBox()).toHaveValue("Demo Song");
  });

  it("does not save an empty title", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    rename("  ");
    expect(mocked.updateTrack).not.toHaveBeenCalled();
    expect(within(sheet("Rename")!).getByRole("alert")).toHaveTextContent("Enter a title.");
    expect(titleBox()).toHaveAttribute("aria-invalid", "true");
    expect(titleBox()).toHaveFocus();
    fireEvent.change(titleBox(), { target: { value: "B" } });
    expect(titleBox()).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the sheet and what was typed when saving fails, and says why there", async () => {
    mocked.updateTrack.mockRejectedValue(new ApiError(500, "nope"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    rename("X");
    expect(await within(sheet("Rename")!).findByRole("alert")).toHaveTextContent("nope");
    expect(titleBox()).toHaveValue("X");
    expect(titleBox()).not.toHaveAttribute("aria-invalid");
    mocked.updateTrack.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    rename("X");
    expect(await screen.findByText("You need a connection to rename a song.")).toBeInTheDocument();
  });

  it("says on the page what it couldn't rename once the sheet is closed", async () => {
    const saving = later();
    mocked.updateTrack.mockReturnValue(saving.promise);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    rename("X");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await saving.fail(new ApiError(500, "nope"));
    expect(screen.getByRole("alert")).toHaveTextContent("Could not rename Demo Song. nope");
  });

  it("says in the sheet that a bandmate deleted the recording, and takes it off the list", async () => {
    mocked.updateTrack.mockRejectedValue(new ApiError(404, "Not found"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    mocked.listTracks.mockResolvedValue([]);
    rename("Better");
    expect(await within(sheet("Rename")!).findByRole("alert")).toHaveTextContent("Someone else deleted this recording.");
    expect(titleBox()).toHaveValue("Better");
    await waitFor(() => expect(screen.queryByText("Demo Song")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "Original Songs" })).toHaveFocus();
  });

  it("goes back to the button that opened it", async () => {
    renderPage();
    await screen.findByText("Demo Song");
    const opener = press("Rename Demo Song");
    expect(titleBox()).toHaveFocus();
    rename("Better");
    await screen.findByText("Better");
    expect(opener).toHaveFocus();
  });
});

describe("TracksPage download", () => {
  let created: HTMLAnchorElement[];
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValue([{ ...track }]);
    mocked.getTrackPart.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    URL.createObjectURL = vi.fn(() => "blob:fake");
    URL.revokeObjectURL = vi.fn();
    created = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      created.push(this);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("downloads the joined mp3 under the track title", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download Demo Song" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0].download).toBe("Demo Song.mp3");
    expect(created[0].href).toBe("blob:fake");
    expect(mocked.getTrackPart).toHaveBeenCalledWith("t1", 0);
  });

  it("shows an error when the download fails", async () => {
    mocked.getTrackPart.mockRejectedValue(new ApiError(500, "Server is down"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download Demo Song" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Server is down");
    expect(created).toHaveLength(0);
    mocked.getTrackPart.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    fireEvent.click(screen.getByRole("button", { name: "Download Demo Song" }));
    expect(await screen.findByText("You need a connection to download a recording.")).toBeInTheDocument();
  });

  it("says Loading in its own row, for as long as that one takes", async () => {
    mocked.listTracks.mockResolvedValue([{ ...track }, { ...track, id: "t2", title: "Second" }]);
    const slow = later<ArrayBuffer>();
    const fast = later<ArrayBuffer>();
    mocked.getTrackPart.mockImplementation((id: string) => (id === "t1" ? slow : fast).promise);
    renderPage();
    await screen.findByText("Demo Song");
    for (const title of ["Demo Song", "Second"]) fireEvent.click(screen.getByRole("button", { name: `Download ${title}` }));
    expect(within(rowOf("Demo Song")).getByRole("status")).toHaveTextContent("Loading…");
    expect(within(rowOf("Second")).getByRole("status")).toHaveTextContent("Loading…");
    await fast.answer(new ArrayBuffer(1));
    expect(within(rowOf("Second")).getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Download Second" })).toBeEnabled();
    expect(within(rowOf("Demo Song")).getByRole("status")).toHaveTextContent("Loading…");
    expect(screen.getByRole("button", { name: "Play Demo Song" })).toBeDisabled();
  });

  it("that fails while a recording is being renamed is said on the page, and leaves the sheet alone", async () => {
    const slow = later();
    mocked.getTrackPart.mockReturnValue(slow.promise);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Download Demo Song" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename Demo Song" }));
    rename(" ");
    await slow.fail(new ApiError(500, "Server is down"));
    expect(within(sheet("Rename")!).getByRole("alert")).toHaveTextContent("Enter a title.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Server is down");
  });

  it("brings the same message into sight again when it fails again", async () => {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = function () {
      shown.push(this.textContent!);
    };
    mocked.getTrackPart.mockRejectedValue(new ApiError(500, "Server is down"));
    renderPage();
    for (const times of [1, 2]) {
      fireEvent.click(await screen.findByRole("button", { name: "Download Demo Song" }));
      await waitFor(() => expect(shown).toEqual(Array(times).fill("Server is down")));
    }
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });
});

describe("TracksPage upload title", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValue([]);
  });
  it("fills an empty title from the file name", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    pick(mp3("Demo Take.mp3"));
    expect(uploadTitle()).toHaveValue("Demo Take");
  });

  it("keeps a title the user typed before picking the file", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    fireEvent.change(uploadTitle(), { target: { value: "Real Name" } });
    pick(mp3("Demo Take.mp3"));
    expect(uploadTitle()).toHaveValue("Real Name");
  });

  it("replaces an autofilled title when another file is picked", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    pick(mp3("A.mp3"));
    pick(mp3("B.mp3"));
    expect(uploadTitle()).toHaveValue("B");
  });

  it("keeps an edited autofilled title when another file is picked", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    pick(mp3("A.mp3"));
    fireEvent.change(uploadTitle(), { target: { value: "A live" } });
    pick(mp3("B.mp3"));
    expect(uploadTitle()).toHaveValue("A live");
  });

  it("fills the title again from another file after it was emptied", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    pick(mp3("A.mp3"));
    fireEvent.change(uploadTitle(), { target: { value: " " } });
    pick(mp3("B.mp3"));
    expect(uploadTitle()).toHaveValue("B");
  });

  it("keeps the file and the title when the next pick is cancelled", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    pick(mp3("A.mp3"));
    fireEvent.change(picker(), { target: { files: [] } });
    expect(picker()).toHaveAccessibleName("mp3 file (max 25 MB) A.mp3");
    expect(uploadTitle()).toHaveValue("A");
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
  });

  it("needs both a file and a title", async () => {
    renderPage();
    await screen.findByText(/No songs yet/);
    expect(picker()).toHaveAccessibleName("mp3 file (max 25 MB) Choose file");
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    fireEvent.change(uploadTitle(), { target: { value: "A" } });
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    pick(mp3("A.mp3"));
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
    fireEvent.change(uploadTitle(), { target: { value: " " } });
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
  });
});

describe("TracksPage song links", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
  });

  it("the title links to the song page", async () => {
    mocked.listTracks.mockResolvedValue([{ ...track, songId: "s1" }]);
    renderPage();
    fireEvent.click(await screen.findByRole("link", { name: "Demo Song" }));
    expect(await screen.findByText("song page s1")).toBeInTheDocument();
    expect(mocked.linkTrackSong).not.toHaveBeenCalled();
  });

  it("links a legacy track before opening it", async () => {
    mocked.listTracks.mockResolvedValue([{ ...track }]);
    mocked.linkTrackSong.mockResolvedValue({ id: "s9", title: "Demo Song" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open Demo Song" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Demo Song" }));
    expect(await screen.findByText("song page s9")).toBeInTheDocument();
    expect(mocked.linkTrackSong).toHaveBeenCalledTimes(1);
    expect(mocked.linkTrackSong).toHaveBeenCalledWith("t1");
  });

  it("shows an error if linking fails", async () => {
    mocked.listTracks.mockResolvedValue([{ ...track }]);
    mocked.linkTrackSong.mockRejectedValue(new ApiError(500, "nope"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open Demo Song" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nope");
    expect(screen.queryByText(/song page/)).not.toBeInTheDocument();
  });

  it("asks before deleting, also about the song page, and no deletes nothing", async () => {
    mocked.listTracks.mockResolvedValue([{ ...track, songId: "s1" }]);
    renderPage();
    await screen.findByRole("button", { name: "Delete Demo Song" });
    for (const no of waysToSayNo("Cancel")) {
      fireEvent.click(screen.getByRole("button", { name: "Delete Demo Song" }));
      expect(asked()).toBe('Delete "Demo Song"?This also deletes its song page, lyrics and chords.DeleteCancel');
      await no();
      expect(asked()).toBeNull();
    }
    expect(mocked.deleteTrack).not.toHaveBeenCalled();
  });
});

describe("TracksPage after a change", () => {
  const NO_SIGNAL = new ApiError(0, "Can't reach the server.");
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValueOnce([{ ...track }]).mockRejectedValue(NO_SIGNAL);
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows a new title at once after leaving and coming back", async () => {
    mocked.updateTrack.mockResolvedValue({ ...track, title: "Better" });
    const first = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    rename("Better");
    await screen.findByText("Better");
    first.unmount();
    renderPage();
    expect(screen.getByText("Better")).toBeInTheDocument();
    expect(screen.queryByText("Demo Song")).toBeNull();
  });

  it("can't start a second delete of a recording while the first is on its way", async () => {
    const { promise, fail } = later<void>();
    mocked.deleteTrack.mockReturnValue(promise);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Demo Song" }));
    await answer("Delete");
    const button = screen.getByRole("button", { name: "Deleting Demo Song" });
    expect(button).toHaveTextContent("Deleting...");
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(asked()).toBeNull();
    await fail(new ApiError(500, "The server is down."));
    fireEvent.click(screen.getByRole("button", { name: "Delete Demo Song" }));
    expect(asked()).not.toBeNull();
  });

  it("goes back to a recording's More button once Delete was asked for and not wanted", async () => {
    renderPage();
    await screen.findByText("Demo Song");
    const more = press("More for Demo Song");
    fireEvent.click(within(sheet("Demo Song")!).getByRole("button", { name: "Delete" }));
    expect(sheet("Demo Song")).toBeNull();
    await answer("Cancel");
    expect(more).toHaveFocus();
  });

  it("takes a deleted recording away, also when the list can't be asked for again", async () => {
    mocked.deleteTrack.mockResolvedValue(undefined);
    renderPage();
    const remove = await screen.findByRole("button", { name: "Delete Demo Song" });
    remove.focus();
    fireEvent.click(remove);
    await answer("Delete");
    expect(mocked.deleteTrack.mock.calls).toEqual([["t1"]]);
    await waitFor(() => expect(mocked.listTracks).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Demo Song")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // The button that asked went with it, and no other row is left.
    expect(picker()).toHaveFocus();
  });

  it("goes to the same button of the recording that takes the place of a deleted one, or of the last", async () => {
    const rows = ["First", "Demo Song", "Last"].map((title, n) => ({ ...track, id: `t${n}`, title }));
    mocked.listTracks.mockReset().mockResolvedValue(rows);
    mocked.deleteTrack.mockImplementation(async (id: string) => {
      rows.splice(rows.findIndex((row) => row.id === id), 1);
      mocked.listTracks.mockResolvedValue([...rows]);
    });
    renderPage();
    await screen.findByText("Demo Song");
    press("More for Demo Song");
    fireEvent.click(within(sheet("Demo Song")!).getByRole("button", { name: "Delete" }));
    await answer("Delete");
    await waitFor(() => expect(screen.queryByText("Demo Song")).toBeNull());
    expect(screen.getByRole("button", { name: "More for Last" })).toHaveFocus();
    press("Delete Last");
    await answer("Delete");
    await waitFor(() => expect(screen.queryByText("Last")).toBeNull());
    expect(screen.getByRole("button", { name: "Delete First" })).toHaveFocus();
  });

  it("leaves the focus where it is when another recording goes", async () => {
    mocked.listTracks.mockReset().mockResolvedValue([{ ...track }, { ...track, id: "t2", title: "Second" }]);
    renderPage();
    await screen.findByText("Demo Song");
    press("Play Second");
    act(() => changeList("tracks", (rows) => rows!.slice(1)));
    expect(screen.getByRole("button", { name: "Play Second" })).toHaveFocus();
    // Nor does it come back to a row that was left.
    act(() => changeList("tracks", (rows) => [...rows!, { ...track }]));
    (document.activeElement as HTMLElement).blur();
    act(() => changeList("tracks", (rows) => rows!.slice(0, 1)));
    expect(document.body).toHaveFocus();
  });

  it("keeps the focus on the page when the second of two deletes is done first", async () => {
    mocked.listTracks.mockReset().mockResolvedValue([{ ...track }, { ...track, id: "t2", title: "Other Song" }]);
    const first = later<void>();
    const second = later<void>();
    mocked.deleteTrack.mockImplementation((id: string) => (id === "t1" ? first : second).promise);
    renderPage();
    for (const title of ["Demo Song", "Other Song"]) {
      const remove = await screen.findByRole("button", { name: `Delete ${title}` });
      remove.focus();
      fireEvent.click(remove);
      await answer("Delete");
    }
    mocked.listTracks.mockResolvedValue([{ ...track }]);
    await second.answer(undefined);
    await waitFor(() => expect(screen.queryByText("Other Song")).toBeNull());
    expect(screen.getByRole("button", { name: "Deleting Demo Song" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deleting Demo Song" })).toHaveFocus();
  });

  it("puts an uploaded recording first, also when the list can't be asked for again", async () => {
    mocked.createTrack.mockResolvedValue({ ...track, id: "t2", title: "Fresh take", uploadedParts: 0 });
    mocked.putTrackPart.mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("Demo Song");
    pick(mp3("Fresh take.mp3"));
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(mocked.listTracks).toHaveBeenCalledTimes(2));
    expect(screen.getAllByRole("button", { name: /^Play / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Play Fresh take", "Play Demo Song"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an uploaded recording once on a page opened while its last part was on its way", async () => {
    const fresh = { ...track, id: "t2", title: "Fresh take" };
    let stored!: () => void;
    mocked.createTrack.mockResolvedValue({ ...fresh, uploadedParts: 0 });
    mocked.putTrackPart.mockReturnValue(new Promise<void>((resolve) => (stored = resolve)));
    const left = renderPage();
    await screen.findByText("Demo Song");
    pick(mp3("Fresh take.mp3"));
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(mocked.putTrackPart).toHaveBeenCalled());
    left.unmount();
    // The real upload calls make the saved list out of date.
    clearLists();
    mocked.listTracks.mockReset().mockResolvedValueOnce([fresh, { ...track }]).mockRejectedValue(NO_SIGNAL);
    renderPage();
    await screen.findByText("Fresh take");
    stored();
    await waitFor(() => expect(mocked.listTracks).toHaveBeenCalledTimes(2));
    expect(screen.getAllByRole("button", { name: /^Play / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Play Fresh take", "Play Demo Song"]);
  });
});

describe("TracksPage redesign", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValue([{ ...track, songId: "s1" }, { ...track, id: "t2", title: "Second", songId: "s2" }]);
    mocked.getTrackPart.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    URL.createObjectURL = vi.fn(() => "blob:fake");
    URL.revokeObjectURL = vi.fn();
  });

  it("plays the track in the Now playing card that names it, one at a time", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    const player = await screen.findByRole("region", { name: "Now playing" });
    expect(player).toHaveTextContent("Demo Song");
    // Streamed: the player starts on the first few hundred KB; nothing is downloaded first.
    expect(player.querySelector("audio")).toHaveAttribute("src", "/api/hq/h1/tracks/t1/audio");
    expect(mocked.getTrackPart).not.toHaveBeenCalled();
    expect(rowOf("Demo Song")).toHaveTextContent("Now playing");
    fireEvent.click(screen.getByRole("button", { name: "Play Second" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Now playing" })).toHaveTextContent("Second"));
    expect(rowOf("Second")).toHaveTextContent("Now playing");
    expect(rowOf("Demo Song")).not.toHaveTextContent("Now playing");
    expect(document.querySelectorAll("audio")).toHaveLength(1);
    expect(document.querySelector("audio")).toHaveAttribute("src", "/api/hq/h1/tracks/t2/audio");
  });

  it("has Rename and Delete in the sheet that a recording's More opens", async () => {
    renderPage();
    const more = await screen.findByRole("button", { name: "More for Demo Song" });
    expect(more).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(more);
    const choices = within(sheet("Demo Song")!);
    expect(choices.getAllByRole("button").map((b) => b.textContent!.trim())).toEqual(["", "Rename", "Delete"]);
    fireEvent.click(choices.getByRole("button", { name: "Rename" }));
    expect(sheet("Demo Song")).toBeNull();
    expect(titleBox()).toHaveValue("Demo Song");
  });

  it("goes back to More after a rename that started there", async () => {
    mocked.updateTrack.mockImplementation(async (_id: string, title: string) => ({ ...track, songId: "s1", title }));
    renderPage();
    await screen.findByText("Demo Song");
    const more = press("More for Demo Song");
    fireEvent.click(within(sheet("Demo Song")!).getByRole("button", { name: "Rename" }));
    rename("Better");
    await screen.findByText("Better");
    expect(more).toHaveFocus();
  });

  it("says in More that the recording is being deleted", async () => {
    const deleting = later();
    mocked.deleteTrack.mockReturnValue(deleting.promise);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Demo Song" }));
    await answer("Delete");
    fireEvent.click(screen.getByRole("button", { name: "More for Demo Song" }));
    const choice = within(sheet("Demo Song")!).getByRole("button", { name: "Deleting..." });
    // Not `disabled`, or it couldn't have the focus, and a screen reader couldn't say it.
    expect(choice).toBeEnabled();
    expect(choice).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(choice);
    expect(sheet("Demo Song")).not.toBeNull();
    expect(asked()).toBeNull();
    fireEvent.click(within(sheet("Demo Song")!).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "More for Second" }));
    expect(within(sheet("Second")!).getByRole("button", { name: "Delete" })).not.toHaveAttribute("aria-disabled");
  });

  it("closes More once a bandmate has deleted its recording, and goes to the next one's", async () => {
    mocked.listTracks.mockResolvedValue([{ ...track }, { ...track, id: "t2", title: "Second" }]);
    renderPage();
    await screen.findByText("Second");
    press("More for Demo Song");
    act(() => changeList("tracks", (rows) => rows!.slice(1)));
    expect(sheet("Demo Song")).toBeNull();
    expect(screen.getByRole("button", { name: "More for Second" })).toHaveFocus();
  });

  it("keeps Rename open with what was typed when a bandmate deletes the recording", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rename Demo Song" }));
    fireEvent.change(titleBox(), { target: { value: "Better" } });
    act(() => changeList("tracks", (rows) => rows!.slice(1)));
    expect(titleBox()).toHaveValue("Better");
  });

  it("says in the row that the recording is being deleted on a phone, where its button is out of sight", async () => {
    const setPhone = onPhone();
    const deleting = later();
    mocked.deleteTrack.mockReturnValue(deleting.promise);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "More for Demo Song" }));
    fireEvent.click(within(sheet("Demo Song")!).getByRole("button", { name: "Delete" }));
    await answer("Delete");
    const says = () => screen.getAllByRole("status").map((status) => status.textContent).filter(Boolean);
    expect(says()).toEqual(["Deleting..."]);
    setPhone(false);
    expect(says()).toEqual([]);
  });

  it("keeps the sheet and what was typed when the window gets wider or narrower", async () => {
    const setPhone = onPhone();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "More for Demo Song" }));
    setPhone(false);
    fireEvent.click(within(sheet("Demo Song")!).getByRole("button", { name: "Rename" }));
    fireEvent.change(titleBox(), { target: { value: "Bet" } });
    setPhone(true);
    expect(titleBox()).toHaveValue("Bet");
  });
});

describe("TracksPage without a list", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
  });

  it("says that it needs a connection, or the site's own reason", async () => {
    mocked.listTracks.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    const first = renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("You need a connection to see the original songs.");
    expect(screen.queryByText(/No songs yet/)).toBeNull();
    first.unmount();
    clearLists();
    mocked.listTracks.mockRejectedValue(new ApiError(500, "The server is down."));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("The server is down.");
  });

  it("says what to do when there are no recordings yet", async () => {
    mocked.listTracks.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("No songs yet. Upload the first one.")).toBeInTheDocument();
  });
});

describe("TracksPage upload form", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValue([{ ...track }]);
    mocked.deleteTrack.mockResolvedValue(undefined);
    mocked.createTrack.mockImplementation(async (title: string) => ({ ...track, id: "t2", title, parts: 3, uploadedParts: 0 }));
  });
  const form = () => screen.queryByRole("form", { name: "Upload recording" });
  const ring = () => screen.getByRole("progressbar", { name: "Upload progress" });
  /** Fills in the form and sends it, each part of the file waiting for the test. */
  async function startUpload() {
    const parts = [later<void>(), later<void>(), later<void>()];
    mocked.putTrackPart.mockImplementation((_id: string, n: number) => parts[n].promise);
    renderPage();
    await screen.findByText("Demo Song");
    pick(mp3("Take 2.mp3"));
    fireEvent.change(uploadTitle(), { target: { value: "Fresh take" } });
    press("Upload");
    await waitFor(() => expect(mocked.putTrackPart).toHaveBeenCalled());
    return parts;
  }

  it("is closed on a phone until Upload recording opens it, and keeps what was filled in when it is closed", async () => {
    onPhone();
    renderPage();
    await screen.findByText("Demo Song");
    expect(form()).toBeNull();
    // As other buttons that a form takes the place of: nothing to say is closed, or to name.
    for (const names of ["aria-expanded", "aria-controls"]) expect(screen.getByRole("button", { name: "Upload recording" })).not.toHaveAttribute(names);
    press("Upload recording");
    expect(form()).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload recording" })).toBeNull();
    expect(picker()).toHaveFocus();
    pick(mp3("Take 2.mp3"));
    press("Close");
    expect(form()).toBeNull();
    expect(screen.getByRole("button", { name: "Upload recording" })).toHaveFocus();
    press("Upload recording");
    expect(picker()).toHaveAccessibleName("mp3 file (max 25 MB) Take 2.mp3");
    expect(uploadTitle()).toHaveValue("Take 2");
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
  });

  it("is always there on a computer, and stays with what was filled in when the window becomes a phone's", async () => {
    const setPhone = onPhone();
    setPhone(false);
    renderPage();
    await screen.findByText("Demo Song");
    expect(form()).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload recording" })).toBeNull();
    fireEvent.change(uploadTitle(), { target: { value: "Fresh take" } });
    setPhone(true);
    expect(uploadTitle()).toHaveValue("Fresh take");
    setPhone(false);
    expect(uploadTitle()).toHaveValue("Fresh take");
  });

  it("shows how far the upload is, with the file's name, and is empty for the next one once it worked", async () => {
    const parts = await startUpload();
    expect(ring()).toHaveAttribute("aria-valuenow", "0");
    expect(ring().closest("[role=group]")).toHaveAccessibleName("Uploading… Take 2.mp3");
    expect(ring().closest("[role=group]")).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^(Upload|Close)$/ })).toBeNull();
    expect(picker()).toBeDisabled();
    expect(uploadTitle()).toBeDisabled();
    await parts[0].answer(undefined);
    expect(ring()).toHaveAttribute("aria-valuenow", "33");
    expect(ring()).toHaveTextContent("33%");
    // The list can take as long as it likes: the upload itself is done.
    mocked.listTracks.mockReturnValue(new Promise(() => {}));
    await parts[1].answer(undefined);
    await parts[2].answer(undefined);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(uploadTitle()).toHaveValue("");
    expect(picker()).toHaveAccessibleName("mp3 file (max 25 MB) Choose file");
    expect(picker()).toHaveFocus();
    expect(screen.getAllByRole("button", { name: /^Play / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Play Fresh take", "Play Demo Song"]);
  });

  it("keeps the file and the title when the upload fails, says why, and can be tried again", async () => {
    const parts = await startUpload();
    await parts[0].fail(new ApiError(0, "Can't reach the server."));
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to upload a recording.");
    expect(form()).toHaveAccessibleDescription("You need a connection to upload a recording.");
    expect(picker()).toHaveAccessibleName("mp3 file (max 25 MB) Take 2.mp3");
    expect(uploadTitle()).toHaveValue("Fresh take");
    expect(screen.getByRole("button", { name: "Retry upload" })).toHaveFocus();
    mocked.putTrackPart.mockResolvedValue(undefined);
    mocked.listTracks.mockReturnValue(new Promise(() => {}));
    press("Retry upload");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await screen.findByRole("button", { name: "Play Fresh take" })).toBeInTheDocument();
  });

  it.each([
    { file: new File(["abc"], "Take 2.wav", { type: "audio/wav" }), says: "Only mp3 files" },
    { file: Object.defineProperty(mp3("Take 2.mp3"), "size", { value: 25 * 1024 * 1024 + 1 }), says: "That file is over 25 MB" },
  ])("sends nothing and says: $says", async ({ file, says }) => {
    renderPage();
    await screen.findByText("Demo Song");
    pick(file);
    press("Upload");
    expect(await screen.findByRole("alert")).toHaveTextContent(says);
    expect(mocked.createTrack).not.toHaveBeenCalled();
    expect(uploadTitle()).toHaveValue("Take 2");
    // Another file is another try.
    pick(mp3("Other.mp3"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
  });

  it.each(["works", "fails"])("leaves the focus where the person went while it was on its way, when it %s", async (how) => {
    const parts = await startUpload();
    const play = screen.getByRole("button", { name: "Download Demo Song" });
    play.focus();
    if (how === "fails") await parts[0].fail(new ApiError(500, "The server is down."));
    else for (const part of parts) await part.answer(undefined);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(play).toHaveFocus();
  });

  it("goes on while another recording is renamed", async () => {
    mocked.updateTrack.mockImplementation(async (_id: string, title: string) => ({ ...track, title }));
    const parts = await startUpload();
    fireEvent.click(screen.getByRole("button", { name: "Rename Demo Song" }));
    rename("Better");
    await screen.findByText("Better");
    await parts[0].answer(undefined);
    expect(ring()).toHaveAttribute("aria-valuenow", "33");
  });
});

describe("TracksPage Now playing card", () => {
  beforeEach(() => {
    Object.values(mocked).forEach((f) => f.mockReset());
    mocked.listTracks.mockResolvedValue([{ ...track, songId: "s1" }, { ...track, id: "t2", title: "Second", songId: "s2" }]);
    mocked.getTrackPart.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
    mocked.updateTrack.mockImplementation(async (_id: string, title: string) => ({ ...track, title }));
    URL.createObjectURL = vi.fn(() => "blob:fake");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps playing after leaving the page", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    const audio = (await screen.findByRole("region", { name: "Now playing" })).querySelector("audio");
    fireEvent.click(screen.getByRole("link", { name: "Second" }));
    expect(await screen.findByText("song page s2")).toBeInTheDocument();
    const player = screen.getByRole("region", { name: "Now playing" });
    expect(player).toHaveTextContent("Demo Song");
    // The same audio element: leaving the page didn't restart the song.
    expect(player.querySelector("audio")).toBe(audio);
  });

  it("the card's title opens the song page", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    const player = await screen.findByRole("region", { name: "Now playing" });
    fireEvent.click(within(player).getByRole("link", { name: "Demo Song" }));
    expect(await screen.findByText("song page s1")).toBeInTheDocument();
  });

  it("the X stops the song and removes the card", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    await screen.findByRole("region", { name: "Now playing" });
    fireEvent.click(screen.getByRole("button", { name: "Stop and close player" }));
    expect(screen.queryByRole("region", { name: "Now playing" })).not.toBeInTheDocument();
    expect(document.querySelector("audio")).toBeNull();
    expect(document.querySelector(".track-card.playing")).toBeNull();
  });

  it("deleting the playing track stops it", async () => {
    mocked.deleteTrack.mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    await screen.findByRole("region", { name: "Now playing" });
    fireEvent.click(screen.getByRole("button", { name: "Delete Demo Song" }));
    await answer("Delete");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Now playing" })).not.toBeInTheDocument());
  });

  it("renaming the playing track renames the card", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    await screen.findByRole("region", { name: "Now playing" });
    fireEvent.click(screen.getByRole("button", { name: "Rename Demo Song" }));
    rename("Better");
    await waitFor(() => expect(screen.getByRole("region", { name: "Now playing" })).toHaveTextContent("Better"));
  });

  it("still says that a recording is playing while it is being renamed or downloaded", async () => {
    mocked.getTrackPart.mockReturnValue(new Promise(() => {}));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    fireEvent.click(screen.getByRole("button", { name: "Download Demo Song" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename Demo Song" }));
    expect(rowOf("Demo Song")).toHaveTextContent("Now playing");
    expect(rowOf("Demo Song")).toHaveTextContent("Loading…");
  });

  it("a song that can't be streamed says why in the card", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    const player = await screen.findByRole("region", { name: "Now playing" });
    fireEvent.error(player.querySelector("audio")!);
    expect(within(player).getByRole("alert")).toHaveTextContent("Couldn't play the recording");
  });

  it("Play on the song that is playing starts it again", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Play Demo Song" }));
    const first = (await screen.findByRole("region", { name: "Now playing" })).querySelector("audio");
    fireEvent.error(first!);
    fireEvent.click(screen.getByRole("button", { name: "Play Demo Song" }));
    const again = screen.getByRole("region", { name: "Now playing" });
    expect(again.querySelector("audio")).not.toBe(first);
    expect(within(again).queryByRole("alert")).not.toBeInTheDocument();
  });
});
