import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";
import StageView from "../../src/app/components/StageView";
import type { StageViewProps } from "../../src/app/components/StageView";
import { fakeMedia } from "./media";

const NO_BREAKS: string[] = [];

/**
 * Draws stage on its own: a song of two parts, already in the band key, opened from the Songs list. Asking to leave takes
 * stage off the page, as the song page does, so a test also fails when stage leaves by mistake.
 */
export function renderStage(props: Partial<StageViewProps> = {}) {
  return render(
    <StageView
      songId="s1"
      title="Test Song"
      gigId={null}
      content={"[Verse 1]\n[ch]A[/ch]\nHello\n\n[Chorus]\n[ch]D[/ch]\nSing it"}
      breaks={NO_BREAKS}
      startAtEnd={false}
      onNextSong={null}
      onPrevSong={null}
      onExit={() => cleanup()}
      toolsStartOpen={false}
      onToolsOpen={() => {}}
      {...props}
    />,
  );
}

export const key = (k: string) => fireEvent.keyDown(window, { key: k });

export const slide = () => screen.getByTestId("stage-slide");

/** What Stage tools holds. The other controls are always there. */
const TOOLS = ["Lyrics", "Both", "Chords", "1 column", "2 columns", "Smaller text", "Fit text to the screen", "Bigger text", "Colours", "Save"];

/** The control called `name`, as on a phone: for one of Stage tools, they are opened first (over an open panel, too). */
export function control(name: string): HTMLElement {
  if (TOOLS.includes(name) && !screen.queryByRole("button", { name })) {
    const openPanel = screen.queryByRole("button", { expanded: true });
    if (openPanel) fireEvent.click(openPanel);
    fireEvent.click(screen.getByRole("button", { name: "Stage tools" }));
  }
  return screen.getByRole("button", { name });
}

export const press = (name: string) => fireEvent.click(control(name));

/** Whether the control called `name` is pressed in: "true" or "false". Opens Stage tools for one of them, as `control` does. */
export const pressed = (name: string) => control(name).getAttribute("aria-pressed");

/** Answers the questions about a screen's width as one `width` px wide does, until the test ends. */
export const screenIs = (width: number) =>
  fakeMedia((query) => ({ matches: width >= Number(query.match(/^\(min-width: (\d+)px\)$/)?.[1] ?? Infinity) }));

/** One part of `n` lines, "Line 1" to "Line n". */
export const longVerse = (n: number) => `[Verse 1]\n${Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join("\n")}`;

/** Gives the slide area a size until the test ends. jsdom lays nothing out, so without this every part fits one slide. */
export function slideAreaIs(width: number, height: number | (() => number)) {
  const size = (name: "clientWidth" | "clientHeight", px: () => number) =>
    vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("stage-body") ? px() : 0;
    });
  const spies = [size("clientWidth", () => width), size("clientHeight", () => (typeof height === "number" ? height : height()))];
  onTestFinished(() => spies.forEach((s) => s.mockRestore()));
}

/**
 * Stands in for ResizeObserver (jsdom has none) until the test ends. Call it before stage is drawn; the function it
 * returns tells stage that something changed size.
 */
export function fakeResizeObserver() {
  const measures = new Set<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(measure: () => void) {
        measures.add(measure);
      }
      observe() {}
      disconnect() {}
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return () => act(() => measures.forEach((measure) => measure()));
}

/** A song as the server sends it: two parts written in G, which the band plays in A. s1 is "Test Song", sC "Song sC". */
export function servedSong(id: string, content = "[Verse 1]\n[ch]G[/ch]\nHello\n\n[Chorus]\n[ch]C[/ch]\nSing it") {
  return {
    id,
    title: id === "s1" ? "Test Song" : `Song ${id}`,
    artist: "The Band",
    sourceUrl: null,
    originalKey: "G",
    bandKey: "A",
    capo: 0,
    content,
    updatedAt: "x",
  };
}

/**
 * Has the fake server answer with the gig g1, "Show": the songs sA, s1 and sC unless `songIds` says otherwise, in that
 * order unless `setlist` does (breaks and setlist notes included).
 */
export function serveGig(
  server: Record<string, ReturnType<typeof vi.fn>>,
  { songIds = ["sA", "s1", "sC"], setlist, content }: { songIds?: string[]; setlist?: unknown[]; content?: string } = {},
) {
  server.getGig.mockResolvedValue({ id: "g1", name: "Show", date: "2026-12-20", songIds, setlist });
  server.listSongs.mockResolvedValue(songIds.map((id) => ({ ...servedSong(id), content: undefined })));
  server.getSong.mockImplementation(async (id: string) => servedSong(id, content));
}

/**
 * From here on the fake server answers for the song `id` with `answer`, which can ask for the song as it was. Call it
 * after `serveGig`.
 */
export function serveInstead(
  server: Record<string, ReturnType<typeof vi.fn>>,
  id: string,
  answer: (asBefore: () => Promise<ReturnType<typeof servedSong>>) => Promise<unknown>,
) {
  const before = server.getSong.getMockImplementation()!;
  server.getSong.mockImplementation(async (asked: string) => (asked === id ? answer(() => before(asked)) : before(asked)));
}
