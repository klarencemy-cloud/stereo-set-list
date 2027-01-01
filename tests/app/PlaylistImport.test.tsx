import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { readPlaylist: vi.fn() } };
});

import { api, ApiError } from "../../src/app/api";
import PlaylistImport from "../../src/app/components/PlaylistImport";
import type { PlaylistTrack } from "../../src/shared/playlist";
import type { SetlistItem } from "../../src/shared/types";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const summary = (id: string, title: string, artist: string) => ({
  id, title, artist, sourceUrl: null, originalKey: "", bandKey: "", capo: 0, bpm: null, beatsPerBar: null, updatedAt: "x",
});
const songs = [summary("s1", "Wonderwall", "Oasis"), summary("s2", "Creep", "Radiohead")];
const LINK = "https://open.spotify.com/playlist/abc";

const inSetlist = (songId: string): SetlistItem[] => [{ type: "song", songId }];

let ticked: PlaylistTrack[][] = [];
const last = () => ticked[ticked.length - 1];

function renderIt(props: Partial<Parameters<typeof PlaylistImport>[0]> = {}) {
  return render(<PlaylistImport songs={songs} setlist={[]} hasPhoto={false} onTicked={(t) => ticked.push(t)} {...props} />);
}

const linkBox = () => screen.getByLabelText("Spotify playlist");
const typeLink = () => fireEvent.change(linkBox(), { target: { value: LINK } });
const paste = (text: string) => fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: text } });

async function load(tracks: PlaylistTrack[], truncated = false, cover?: string) {
  mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks, truncated, cover });
  typeLink();
  fireEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText("Friday");
}

const rowOf = (text: string) => screen.getByText(text).closest("label") as HTMLElement;

beforeEach(() => {
  mocked.readPlaylist.mockReset();
  ticked = [];
});

describe("PlaylistImport", () => {
  it("loads the playlist and lists every track, ticked, marked as in Songs or new", async () => {
    renderIt();
    expect(screen.getByRole("button", { name: "Load" })).toHaveAttribute("aria-disabled", "true");
    await load([{ title: "WONDERWALL", artist: "oasis" }, { title: "Yellow", artist: "Coldplay" }]);
    expect(mocked.readPlaylist).toHaveBeenCalledWith(LINK);
    expect(within(rowOf("WONDERWALL")).getByText("in Songs")).toBeInTheDocument();
    expect(within(rowOf("Yellow")).getByText("new")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Yellow Coldplay new" })).toBeChecked();
    expect(last()).toEqual([{ title: "WONDERWALL", artist: "oasis" }, { title: "Yellow", artist: "Coldplay" }]);
  });

  it("leaves out unticked tracks", async () => {
    renderIt();
    await load([{ title: "Wonderwall", artist: "Oasis" }, { title: "Yellow", artist: "Coldplay" }]);
    fireEvent.click(within(rowOf("Yellow")).getByRole("checkbox"));
    expect(last()).toEqual([{ title: "Wonderwall", artist: "Oasis" }]);
  });

  it("can't tick a song that is already in the setlist", async () => {
    renderIt({ setlist: inSetlist("s2") });
    await load([{ title: "Creep", artist: "Radiohead" }, { title: "Yellow", artist: "Coldplay" }]);
    const row = rowOf("Creep");
    expect(within(row).getByText("in setlist")).toBeInTheDocument();
    expect(within(row).getByRole("checkbox")).not.toBeChecked();
    expect(within(row).getByRole("checkbox")).toBeDisabled();
    expect(last()).toEqual([{ title: "Yellow", artist: "Coldplay" }]);
  });

  it("says a full setlist is full, instead of asking to untick songs", async () => {
    const full = Array.from({ length: 100 }, (_, i) => inSetlist(`full${i}`)).flat();
    renderIt({ setlist: full });
    await load([{ title: "Yellow", artist: "Coldplay" }]);
    // The other status is for what Load did.
    expect(screen.getAllByRole("status").map((said) => said.textContent)).toEqual(["", "This setlist is full, so no more songs fit."]);
  });

  it("shows a repeated track once", async () => {
    renderIt();
    await load([{ title: "Yellow", artist: "Coldplay" }, { title: "yellow", artist: "Coldplay" }]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("says when Spotify may have left tracks out", async () => {
    renderIt();
    await load([{ title: "Yellow", artist: "Coldplay" }], true);
    expect(screen.getByText("Spotify only shows the first 100 tracks.")).toBeInTheDocument();
  });

  it("offers the paste box when the playlist can't be read, keeping the link", async () => {
    mocked.readPlaylist.mockRejectedValue(new ApiError(422, "Couldn't read that playlist. Paste the track list instead."));
    renderIt();
    fireEvent.change(screen.getByLabelText("Spotify playlist"), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't read that playlist. Paste the track list instead.");
    expect(screen.getByLabelText("Spotify playlist")).toHaveValue(LINK);
    fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: "Yellow - Coldplay\nCreep - Radiohead" } });
    expect(within(rowOf("Yellow")).getByText("new")).toBeInTheDocument();
    expect(within(rowOf("Creep")).getByText("in Songs")).toBeInTheDocument();
    expect(last()).toEqual([{ title: "Yellow", artist: "Coldplay" }, { title: "Creep", artist: "Radiohead" }]);
  });

  it("settles when the parent keeps the ticked list in state and passes a new setlist each render", async () => {
    let calls = 0;
    function Parent() {
      const [t, setT] = useState<PlaylistTrack[]>([]);
      return (
        <>
          <PlaylistImport
            songs={songs}
            setlist={inSetlist("s2")}
            hasPhoto={false}
            onTicked={(x) => {
              calls++;
              setT(x);
            }}
          />
          <p>{`ticked ${t.length}`}</p>
        </>
      );
    }
    render(<Parent />);
    await load([{ title: "Yellow", artist: "Coldplay" }]);
    expect(await screen.findByText("ticked 1")).toBeInTheDocument();
    expect(calls).toBeLessThan(5);
  });

  it("can paste a list without loading a link first", () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    fireEvent.change(screen.getByLabelText("Paste track list"), { target: { value: "Yellow - Coldplay" } });
    expect(last()).toEqual([{ title: "Yellow", artist: "Coldplay" }]);
  });

  it("marks a track by the same copy of a duplicate song the server picks (smallest id)", async () => {
    // Title-sorted list with the larger id last: a "last one wins" lookup would pick dup-b.
    const dupes = [summary("dup-a", "Wonderwall", "Oasis"), summary("dup-b", "Wonderwall", "Oasis")];
    render(<PlaylistImport songs={dupes} setlist={inSetlist("dup-a")} hasPhoto={false} onTicked={(t) => ticked.push(t)} />);
    await load([{ title: "Wonderwall", artist: "Oasis" }]);
    expect(within(rowOf("Wonderwall")).getByText("in setlist")).toBeInTheDocument();
    expect(last()).toEqual([]);
  });

  it("counts down how many to untick, in one place, and takes the line away once the choice fits", async () => {
    // 88 in the setlist and one of the playlist's songs among them, which doesn't count twice.
    const setlist = [...inSetlist("s2"), ...Array.from({ length: 87 }, (_, i) => inSetlist(`other${i}`)).flat()];
    renderIt({ setlist });
    await load([{ title: "Creep", artist: "Radiohead" }, ...Array.from({ length: 16 }, (_, i) => ({ title: `Song ${i}`, artist: "Band" }))]);
    const line = screen.getByText(/to go on/).closest('[role="status"]')!;
    for (const over of [4, 3, 2, 1]) {
      expect(line).toHaveTextContent(new RegExp(`^Only 12 more songs fit in this setlist\\. Untick ${over} to go on\\.$`));
      fireEvent.click(within(rowOf(`Song ${over}`)).getByRole("checkbox"));
    }
    expect(line).toBeEmptyDOMElement();
    fireEvent.click(within(rowOf("Song 1")).getByRole("checkbox"));
    expect(line).toHaveTextContent(/Untick 1 to go on\.$/);
  });

  it("says how many songs an empty setlist holds while more are ticked", () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    paste(Array.from({ length: 104 }, (_, i) => `Song ${i} - Band`).join("\n"));
    expect(screen.getByText("A setlist can hold 100 songs. Untick 4 to go on.")).toBeInTheDocument();
  });

  it("gives the paste box the focus when Paste track list makes way for it", () => {
    renderIt();
    screen.getByRole("button", { name: "Paste track list" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    expect(screen.getByLabelText("Paste track list")).toHaveFocus();
  });

  it("leaves the focus where it is when the paste box comes by itself", async () => {
    mocked.readPlaylist.mockRejectedValue(new ApiError(422, "Couldn't read that playlist."));
    renderIt();
    typeLink();
    linkBox().focus();
    fireEvent.keyDown(linkBox(), { key: "Enter" });
    await screen.findByLabelText("Paste track list");
    expect(linkBox()).toHaveFocus();
  });

  it("gives the paste box the focus when it comes by itself in place of Paste track list, which had it", async () => {
    mocked.readPlaylist.mockRejectedValue(new ApiError(422, "Couldn't read that playlist."));
    renderIt();
    typeLink();
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    screen.getByRole("button", { name: "Paste track list" }).focus();
    expect(await screen.findByLabelText("Paste track list")).toHaveFocus();
  });

  it("gives Paste track list the focus when a playlist that loads takes the paste box away, which had it", async () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    expect(screen.getByLabelText("Paste track list")).toHaveFocus();
    await load([{ title: "Yellow", artist: "Coldplay" }]);
    expect(screen.getByRole("button", { name: "Paste track list" })).toHaveFocus();
  });

  it("keeps the list and its ticks when another link can't be loaded, once Spotify's list is back", async () => {
    renderIt();
    await load([{ title: "Yellow", artist: "Coldplay" }, { title: "Creep", artist: "Radiohead" }]);
    fireEvent.click(within(rowOf("Yellow")).getByRole("checkbox"));
    mocked.readPlaylist.mockRejectedValueOnce(new ApiError(422, "Couldn't read that playlist."));
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    await screen.findByRole("alert");
    paste("Yellow - Coldplay\nClocks - Coldplay");
    expect(within(rowOf("Yellow")).getByRole("checkbox")).not.toBeChecked();
    expect(last()).toEqual([{ title: "Clocks", artist: "Coldplay" }]);
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    await screen.findByText("Friday");
    expect(last()).toEqual([{ title: "Creep", artist: "Radiohead" }]);
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    expect(screen.getByLabelText("Paste track list")).toHaveValue("Yellow - Coldplay\nClocks - Coldplay");
  });

  it("keeps the list on screen while another playlist loads", async () => {
    renderIt();
    await load([{ title: "Yellow", artist: "Coldplay" }]);
    mocked.readPlaylist.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    expect(screen.getByRole("button", { name: "Loading..." })).toHaveAttribute("aria-disabled", "true");
    expect(within(rowOf("Yellow")).getByRole("checkbox")).toBeChecked();
  });
});

describe("Enter in the link box", () => {
  const inForm = () =>
    render(
      <form>
        <PlaylistImport songs={songs} setlist={[]} hasPhoto={false} onTicked={() => {}} />
        <button type="submit">Create gig</button>
      </form>,
    );
  /** jsdom doesn't send a form on Enter itself: a key that nobody stopped would, in a browser. */
  const enterIn = (box: HTMLElement) => fireEvent.keyDown(box, { key: "Enter" });

  it("loads the playlist and stops the form from being sent", async () => {
    mocked.readPlaylist.mockResolvedValue({ name: "Friday", tracks: [{ title: "Yellow", artist: "Coldplay" }], truncated: false });
    inForm();
    typeLink();
    expect(enterIn(linkBox())).toBe(false);
    expect(await screen.findByText("Friday")).toBeInTheDocument();
    expect(mocked.readPlaylist).toHaveBeenCalledWith(LINK);
  });

  it("does nothing while the box is empty, or while the playlist is loading", () => {
    mocked.readPlaylist.mockReturnValue(new Promise(() => {}));
    inForm();
    expect(enterIn(linkBox())).toBe(false);
    fireEvent.change(linkBox(), { target: { value: "  " } });
    expect(enterIn(linkBox())).toBe(false);
    expect(mocked.readPlaylist).not.toHaveBeenCalled();
    typeLink();
    expect(enterIn(linkBox())).toBe(false);
    expect(enterIn(linkBox())).toBe(false);
    expect(mocked.readPlaylist).toHaveBeenCalledTimes(1);
  });

  it("leaves other keys, and Enter in the paste box, to the browser", () => {
    inForm();
    expect(fireEvent.keyDown(linkBox(), { key: "a" })).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    expect(enterIn(screen.getByLabelText("Paste track list"))).toBe(true);
    expect(mocked.readPlaylist).not.toHaveBeenCalled();
  });
});

describe("the playlist's picture", () => {
  const COVER = "https://image-cdn-ak.spotifycdn.com/image/abc";
  const LINE = "This playlist's picture becomes the gig's photo.";
  const TRACKS = [{ title: "Yellow", artist: "Coldplay" }];
  const onCover = vi.fn();
  beforeEach(() => void onCover.mockClear());

  it("is announced and handed on for a gig without a photo", async () => {
    renderIt({ onCover });
    await load(TRACKS, false, COVER);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(document.querySelector(`img[src="${COVER}"]`)).toBeInTheDocument();
    expect(onCover).toHaveBeenLastCalledWith(COVER);
  });

  it("is left out for a gig with a photo of its own, also one that gets it later", async () => {
    const { rerender } = renderIt({ onCover });
    await load(TRACKS, false, COVER);
    const withPhoto = (hasPhoto: boolean) => rerender(<PlaylistImport songs={songs} setlist={[]} hasPhoto={hasPhoto} onTicked={() => {}} onCover={onCover} />);
    withPhoto(true);
    expect(screen.queryByText(LINE)).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    expect(onCover).toHaveBeenLastCalledWith("");
    withPhoto(false);
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(onCover).toHaveBeenLastCalledWith(COVER);
  });

  it("is left out for a playlist without one, and for a pasted list", async () => {
    renderIt({ onCover });
    await load(TRACKS);
    expect(screen.queryByText(LINE)).toBeNull();
    await load(TRACKS, false, COVER);
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Paste track list" }));
    paste("Creep - Radiohead");
    expect(screen.queryByText(LINE)).toBeNull();
    expect(onCover).toHaveBeenLastCalledWith("");
  });
});
