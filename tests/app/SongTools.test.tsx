import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
vi.mock("../../src/app/api", async () => ({
  ...(await vi.importActual<object>("../../src/app/api")),
  api: { getSong: vi.fn(), updateSong: vi.fn() },
}));
import { api, ApiError } from "../../src/app/api";
import { clearLists } from "../../src/app/listCache";
import { clearSongCache } from "../../src/app/songCache";
import { NowPlayingProvider } from "../../src/app/components/NowPlaying";
import SongPage from "../../src/app/pages/SongPage";
import { scrollingPage } from "./scrolling";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const song = { id: "s1", title: "Test Song", artist: "The Band", sourceUrl: null, originalKey: "G", bandKey: "A", capo: 0, content: "[Intro]\nla la", updatedAt: "x" };

function EditPage() {
  return <p>edit page, {(useLocation().state as { tab?: string } | null)?.tab}</p>;
}

async function openSong(of: Partial<typeof song> & Record<string, unknown> = {}) {
  mocked.getSong.mockResolvedValue({ ...song, ...of });
  const routes = [
    { path: "/songs/:id", element: <NowPlayingProvider hqOpen><SongPage /></NowPlayingProvider> },
    { path: "/songs/:id/edit", element: <EditPage /> },
  ];
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ["/songs/s1"] })} />);
  await screen.findByRole("heading", { name: "Test Song" });
}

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
    expect(screen.getByRole("region", { name: "Listen" })).not.toHaveClass("bottom-sheet");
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
  it.each([
    ["Metronome", () => screen.getByRole("button", { name: /^Metronome/ }), ".song-metronome"],
    ["Print lyrics", () => screen.getByRole("button", { name: "Print lyrics" }), ".print-choice"],
  ])("%s folds them, and what it opens comes into sight with the focus", async (_, button, opened) => {
    const scrolled = scrollsWhenAsked();
    await openSong();
    openTools();
    button().focus();
    fireEvent.click(button());
    expect(isOpen()).toBe(false);
    const panel = document.querySelector(opened)!.closest(".song-panel");
    expect(panel).toHaveFocus();
    expect(scrolled.mock.contexts).toContain(panel);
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
