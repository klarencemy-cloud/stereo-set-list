import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
vi.mock("../../src/app/api", async () => ({
  ...(await vi.importActual<object>("../../src/app/api")),
  api: { getSong: vi.fn(), updateSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn() },
}));
import { api, ApiError } from "../../src/app/api";
import { clearLists } from "../../src/app/listCache";
import { clearSongCache } from "../../src/app/songCache";
import { NowPlayingProvider } from "../../src/app/components/NowPlaying";
import SongPage from "../../src/app/pages/SongPage";
import { PHONE_LAYOUT } from "../../src/app/media";
import { fakeAudio } from "./fakeAudio";
import { fakeSwitch } from "./media";
import { scrollingPage } from "./scrolling";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const song = { id: "s1", title: "Test Song", artist: "The Band", sourceUrl: null, originalKey: "G", bandKey: "A", capo: 0, content: "[Intro]\nla la", updatedAt: "x" };

function EditPage() {
  return <p>edit page, {(useLocation().state as { tab?: string } | null)?.tab}</p>;
}

async function openSong(of: Partial<typeof song> & Record<string, unknown> = {}, path = "/songs/s1") {
  mocked.getSong.mockResolvedValue({ ...song, ...of });
  const routes = [
    { path: "/songs/:id", element: <NowPlayingProvider hqOpen><SongPage /></NowPlayingProvider> },
    { path: "/songs/:id/edit", element: <EditPage /> },
  ];
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
  await screen.findByRole("heading", { name: "Test Song" });
}

/** The window's width: a phone's, unless the test makes it a computer's. */
let phone: ReturnType<typeof fakeSwitch>;
const widen = () => act(() => phone.set(false));
const narrow = () => act(() => phone.set(true));

const bar = () => screen.getByRole("toolbar", { name: "Song tools" });
const toolsButton = () => within(bar()).getByRole("button", { name: "Song tools" });
const pads = () => document.getElementById("song-pads")!;
const isOpen = () => {
  const open = toolsButton().getAttribute("aria-expanded") === "true";
  // What is folded can't be reached by the keyboard either.
  expect(pads().hasAttribute("inert")).toBe(!open);
  return open;
};
const openTools = () => {
  fireEvent.click(toolsButton());
  expect(isOpen()).toBe(true);
};
const swipe = (from: number, to: number) => {
  fireEvent.touchStart(bar(), { touches: [{ clientX: 100, clientY: from }] });
  fireEvent.touchMove(bar(), { touches: [{ clientX: 100, clientY: to }] });
};
const scrollsWhenAsked = () => (Element.prototype.scrollIntoView = vi.fn());

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  phone = fakeSwitch(PHONE_LAYOUT, true);
});

describe("a song's tools, folding", () => {
  it("start folded, and open and fold by their button", async () => {
    await openSong();
    expect(isOpen()).toBe(false);
    openTools();
    fireEvent.click(toolsButton());
    expect(isOpen()).toBe(false);
  });

  it("open by a swipe up and fold by one down", async () => {
    await openSong();
    swipe(500, 495);
    expect(isOpen()).toBe(false);
    swipe(500, 440);
    expect(isOpen()).toBe(true);
    swipe(440, 500);
    expect(isOpen()).toBe(false);
  });

  it("fold by Escape, which gives their button the focus", async () => {
    await openSong();
    openTools();
    screen.getByRole("button", { name: "Transpose up" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(isOpen()).toBe(false);
    expect(toolsButton()).toHaveFocus();
  });

  it("fold by scrolling the page, not by a nudge or by the page changing length", async () => {
    const page = scrollingPage(3000);
    await openSong();
    openTools();
    page.to(20);
    expect(isOpen()).toBe(true);
    // Bigger text makes the page longer, and the browser moves it to keep its place.
    page.grow(4000);
    page.to(200);
    expect(isOpen()).toBe(true);
    screen.getByRole("button", { name: "Bigger text" }).focus();
    page.to(300);
    expect(isOpen()).toBe(false);
    expect(toolsButton()).toHaveFocus();
  });

  it("stay open when the app goes to why the new key wasn't saved", async () => {
    const page = scrollingPage(3000);
    await openSong();
    mocked.updateSong.mockRejectedValue(new ApiError(500, "The server is down."));
    page.to(1000);
    openTools();
    scrollsWhenAsked().mockImplementation(() => page.jump(0));
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    await screen.findByText("The server is down.");
    await act(async () => {});
    expect(page.y).toBe(0);
    expect(isOpen()).toBe(true);
    page.to(100);
    expect(isOpen()).toBe(false);
  });

  it("fold once the keyboard goes back to the song, which they can lie over", async () => {
    await openSong();
    openTools();
    const edit = screen.getByRole("link", { name: "Edit" });
    act(() => edit.focus());
    expect(isOpen()).toBe(false);
    expect(edit).toHaveFocus();
  });

  it("stay open behind the Listen sheet, which Escape closes first", async () => {
    await openSong({ spotifyTrackId: "a".repeat(22) });
    openTools();
    const listen = screen.getByRole("button", { name: "Listen" });
    listen.focus();
    fireEvent.click(listen);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Listen" })).toBeNull();
    expect(isOpen()).toBe(true);
    expect(listen).toHaveFocus();
  });
});

describe("autoscroll on the song page", () => {
  const autoscroll = () => screen.getByRole("button", { name: "Autoscroll" });
  const running = () => autoscroll().getAttribute("aria-pressed") === "true";

  it("folds the tools and has Speed in the place of their button", async () => {
    scrollingPage(3000);
    await openSong();
    openTools();
    fireEvent.click(autoscroll());
    expect(pads()).toHaveAttribute("inert");
    const row = document.querySelector<HTMLElement>(".song-tools-bar")!;
    expect(within(row).queryByRole("button", { name: "Song tools" })).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Speed 1" }));
    expect(within(row).getByRole("button", { name: "Speed 1.5" })).toBeInTheDocument();
  });

  it("switches itself off at the end of the page", async () => {
    const page = scrollingPage(700);
    await openSong();
    fireEvent.click(autoscroll());
    page.seconds(1);
    expect(running()).toBe(true);
    page.seconds(60);
    expect(page.y).toBe(100);
    expect(running()).toBe(false);
    expect(toolsButton()).toBeInTheDocument();
  });

  it("stops by a tap on the song", async () => {
    scrollingPage(3000);
    await openSong();
    fireEvent.click(autoscroll());
    expect(running()).toBe(true);
    fireEvent.click(screen.getByText("la la"));
    expect(running()).toBe(false);
  });

  it("fills its ring as the page goes by", async () => {
    const page = scrollingPage(1600);
    await openSong();
    const filled = () => document.querySelector(".song-play-fill")!.getAttribute("stroke-dasharray");
    expect(filled()).toBe("0 100");
    page.to(250);
    expect(filled()).toBe("25 100");
  });
});

describe("what a song's tools open", () => {
  it("Print lyrics folds the tools and Escape returns to Song tools", async () => {
    await openSong();
    openTools();
    const print = screen.getByRole("button", { name: "Print lyrics" });
    print.focus();
    fireEvent.click(print);
    expect(screen.getByRole("dialog", { name: "Print lyrics" })).toHaveFocus();
    expect(isOpen()).toBe(false);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Song tools" })).toHaveFocus();
  });

  it("folds for the metronome sheet and announces playback on the folded controls", async () => {
    fakeAudio();
    scrollingPage(3000);
    await openSong();
    openTools();
    const button = screen.getByRole("button", { name: /^Metronome/ });
    button.focus();
    fireEvent.click(button);
    expect(isOpen()).toBe(false);
    const sheet = screen.getByRole("dialog", { name: "Metronome" });
    expect(sheet).toHaveFocus();
    fireEvent.click(within(sheet).getByRole("button", { name: "Start" }));
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.getByRole("button", { name: /Song tools.*metronome playing/ })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Autoscroll" }));
    expect(screen.getByRole("button", { name: /Speed 1.*metronome playing/ })).toBeVisible();
  });
});

describe("a song with something missing", () => {
  it("says its key is unknown, and again in the tools each time it is transposed, without losing the place", async () => {
    const scrolled = scrollsWhenAsked();
    const page = scrollingPage(3000);
    await openSong({ originalKey: "", bandKey: "" });
    const said = "Key unknown. Fix it in Edit.";
    expect(screen.getByText(said)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    page.to(1000);
    openTools();
    expect(within(pads()).getByText("Changes the key for the whole band.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    const first = within(pads()).getByRole("alert");
    expect(first).toHaveTextContent(said);
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    // A new one, so a screen reader says it again.
    expect(within(pads()).getByRole("alert")).not.toBe(first);
    expect(scrolled).not.toHaveBeenCalled();
    expect(page.y).toBe(1000);
    expect(isOpen()).toBe(true);
    expect(mocked.updateSong).not.toHaveBeenCalled();
  });

  it("leads from no lyrics to the form's Chords tab", async () => {
    await openSong({ content: "" });
    fireEvent.click(screen.getByRole("link", { name: "Add them in Edit" }));
    await waitFor(() => expect(screen.getByText("edit page, chords")).toBeInTheDocument());
    await act(async () => {});
  });
});

describe("a song's tools on a computer", () => {
  const ALL = ["Autoscroll", "Speed 1", "Transpose down", "Transpose up", "Smaller text", "Bigger text", "Chords", "Spelling: sharps", "Listen", "Metronome, 96 BPM", "Stage", "Print lyrics"];
  const names = () => within(bar()).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
  const full = { spotifyTrackId: "a".repeat(22), bpm: 96 };
  const inGig = async () => {
    mocked.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds: ["s0", "s1", "s2"] });
    mocked.listSongs.mockResolvedValue([{ ...song, id: "s0", title: "Before" }, song, { ...song, id: "s2", title: "After" }]);
    await openSong({}, "/songs/s1?gig=g1");
    return screen.findByRole("link", { name: "Next song: After, in A" });
  };

  it("are all there without opening anything, and are those of the phone", async () => {
    await openSong(full);
    openTools();
    const onPhone = names().filter((name) => name !== "Song tools");
    expect([...onPhone].sort()).toEqual([...ALL].sort());
    const tempo = screen.getByRole("button", { name: "Metronome, 96 BPM" });
    expect(tempo).toHaveTextContent(/^Metronome · 96$/);
    widen();
    expect(names()).toEqual(ALL);
    expect(tempo).toHaveTextContent(/^Metronome · 96$/);
    expect(pads()).not.toHaveAttribute("inert");
  });

  it("have the previous and next song under them", async () => {
    widen();
    const next = await inGig();
    const setlist = within(bar()).getByRole("navigation", { name: "Setlist" });
    expect(setlist).toContainElement(next);
    expect(next).toHaveTextContent("Next song · AAfter");
    expect(within(setlist).getByRole("link", { name: "Previous song: Before" })).toHaveTextContent("Previous songBefore");
    // In the panel a part of their own, in the phone's bar on either side of Autoscroll.
    expect(within(setlist).queryByRole("button")).not.toBeInTheDocument();
    narrow();
    expect(screen.getByRole("link", { name: "Next song: After, in A" })).toHaveTextContent("Next · AAfter");
    expect(within(screen.getByRole("navigation", { name: "Setlist" })).getByRole("button", { name: "Autoscroll" })).toBeInTheDocument();
  });

  it("don't fold by scrolling, Escape, a swipe or the keyboard going to the song, nor while the page scrolls by itself", async () => {
    const page = scrollingPage(3000);
    widen();
    await openSong(full);
    const up = screen.getByRole("button", { name: "Transpose up" });
    act(() => up.focus());
    page.to(500);
    swipe(440, 500);
    fireEvent.keyDown(up, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Autoscroll" }));
    expect(up).toHaveFocus();
    act(() => screen.getByRole("link", { name: "Edit" }).focus());
    expect(names()).toEqual(ALL);
    expect(pads()).not.toHaveAttribute("inert");
  });

  it.each(["Listen", "Metronome", "Print lyrics"])("stop Autoscroll when %s opens something, which it would scroll away from", async (name) => {
    scrollsWhenAsked();
    scrollingPage(3000);
    widen();
    await openSong({ spotifyTrackId: "a".repeat(22) });
    const play = screen.getByRole("button", { name: "Autoscroll" });
    const tool = screen.getByRole("button", { name });
    fireEvent.click(play);
    fireEvent.click(tool);
    expect(tool).toHaveAttribute("aria-expanded", "true");
    expect(play).toHaveAttribute("aria-pressed", "false");
    // Closing it is no reason to stop.
    fireEvent.click(play);
    fireEvent.click(tool);
    expect(tool).toHaveAttribute("aria-expanded", "false");
    expect(play).toHaveAttribute("aria-pressed", "true");
  });

  it("stop Autoscroll when a new key couldn't be saved, so what says so stays in sight", async () => {
    scrollsWhenAsked();
    scrollingPage(3000);
    widen();
    await openSong();
    mocked.updateSong.mockRejectedValue(new ApiError(500, "broken"));
    const play = screen.getByRole("button", { name: "Autoscroll" });
    fireEvent.click(play);
    fireEvent.click(screen.getByRole("button", { name: "Transpose up" }));
    await screen.findByRole("alert");
    expect(play).toHaveAttribute("aria-pressed", "false");
  });

  it("leave the focus alone when Autoscroll stops and nothing had it", async () => {
    scrollingPage(3000);
    widen();
    await openSong();
    fireEvent.click(screen.getByRole("button", { name: "Autoscroll" }));
    fireEvent.click(screen.getByText("la la"));
    expect(document.body).toHaveFocus();
  });

  it("have the focus again once the print editor they opened closes", async () => {
    scrollsWhenAsked();
    widen();
    await openSong();
    fireEvent.click(screen.getByRole("button", { name: "Print lyrics" }));
    const choice = screen.getByRole("button", { name: "Lyrics only" });
    choice.focus();
    fireEvent.click(choice);
    const editor = await screen.findByRole("dialog", { name: "Print editor" });
    const close = within(editor).getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.click(close);
    await waitFor(() => expect(screen.getByRole("button", { name: "Print lyrics" })).toHaveFocus());
  });
});

describe("a song's tools as the window gets wider or narrower", () => {
  it("keep what is open, what runs and what has the focus", async () => {
    scrollsWhenAsked();
    scrollingPage(3000);
    await openSong({ spotifyTrackId: "a".repeat(22) });
    openTools();
    const listen = screen.getByRole("button", { name: "Listen" });
    act(() => listen.focus());
    fireEvent.click(listen);
    widen();
    expect(screen.getByRole("dialog", { name: "Listen" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Listen" })).toBe(listen);
    fireEvent.click(listen);

    fireEvent.click(screen.getByRole("button", { name: /^Metronome/ }));
    const play = screen.getByRole("button", { name: "Autoscroll" });
    fireEvent.click(play);
    act(() => play.focus());
    narrow();
    expect(screen.getByRole("dialog", { name: "Metronome" })).toBeVisible();
    expect(play).toHaveFocus();
    expect(play).toHaveAttribute("aria-pressed", "true");
    widen();
    expect(play).toHaveFocus();
    expect(play).toHaveAttribute("aria-pressed", "true");
  });

  it("leave the focus alone when nothing had it", async () => {
    await openSong();
    widen();
    expect(document.body).toHaveFocus();
    narrow();
    expect(document.body).toHaveFocus();
  });

  it("have the focus again after Listen closes, on the Song tools button once they have folded", async () => {
    widen();
    await openSong({ spotifyTrackId: "a".repeat(22) });
    const listen = screen.getByRole("button", { name: "Listen" });
    act(() => listen.focus());
    fireEvent.click(listen);
    narrow();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Song tools" })).toHaveFocus();
  });

  it("give the focus of what folds to the Song tools button, and stay folded", async () => {
    widen();
    await openSong();
    act(() => screen.getByRole("button", { name: "Stage" }).focus());
    narrow();
    expect(isOpen()).toBe(false);
    expect(toolsButton()).toHaveFocus();
  });

  it("give Speed the focus of the Song tools button, and back", async () => {
    await openSong();
    openTools();
    act(() => toolsButton().focus());
    widen();
    expect(screen.getByRole("button", { name: "Speed 1" })).toHaveFocus();
    narrow();
    expect(isOpen()).toBe(false);
    expect(toolsButton()).toHaveFocus();
  });
});
