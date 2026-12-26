import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, screen, waitFor, fireEvent, within } from "@testing-library/react";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { getSong: vi.fn(), getGig: vi.fn(), listSongs: vi.fn() } };
});

// Picturing a screen and writing the PDF need a real browser: each page's "picture" here is the text drawn on it,
// each piece between bars ("| A | Hello |").
vi.mock("../../src/app/stagePdfFile", () => ({
  pictureOf: vi.fn(async (el: HTMLElement) => {
    const leaves = Array.from(el.querySelectorAll("*")).filter((e) => e.children.length === 0);
    return `| ${leaves.map((e) => e.textContent).join(" | ")} |`;
  }),
  savePdf: vi.fn(async () => {}),
  loadPdfTools: vi.fn(async () => []),
}));

import { api, ApiError } from "../../src/app/api";
import { savePdf } from "../../src/app/stagePdfFile";
import { clearSongCache, loadSong } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";
import { key, press, renderStage, serveGig, serveInstead, servedSong } from "./stageHelpers";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  localStorage.clear();
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  vi.mocked(savePdf).mockClear();
});

// The Save panel, opened with stage's Save button: it loads the gig's songs itself, and stage around it keeps it going
// behind another panel.
describe("StageView's Save panel", () => {
  const saved = () => vi.mocked(savePdf).mock.calls;
  const pressSave = () => press("Save");
  const makePdf = () => fireEvent.click(screen.getByRole("button", { name: "Save stage PDF" }));
  const panel = () => screen.getByRole("region", { name: "Save" });

  /** Stage showing s1 in the gig sA, s1, sC. */
  const renderFromGig = () => renderStage({ gigId: "g1" });

  /** Makes this a device that can save for offline (jsdom has no service worker, so by default it can't). */
  function giveServiceWorker() {
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
  }

  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>).serviceWorker;
  });

  it("offers Save for offline and Save stage PDF from a gig", () => {
    giveServiceWorker();
    serveGig(mocked);
    renderFromGig();
    pressSave();
    expect(within(panel()).getByRole("button", { name: "Save for offline" })).toBeInTheDocument();
    expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
  });

  it("offers only Save stage PDF from a gig on a device that can't save for offline, as the gig page does", () => {
    serveGig(mocked);
    renderFromGig();
    pressSave();
    expect(within(panel()).queryByRole("button", { name: "Save for offline" })).not.toBeInTheDocument();
    expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
  });

  it("offers only Save stage PDF for a song on its own", () => {
    giveServiceWorker();
    renderStage();
    pressSave();
    expect(within(panel()).queryByRole("button", { name: "Save for offline" })).not.toBeInTheDocument();
    expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
  });

  it("leaves nothing drawn over the site when stage is left while asking about a song with no lyrics or chords", async () => {
    serveGig(mocked);
    serveInstead(mocked, "sC", async () => servedSong("sC", ""));
    renderFromGig();
    pressSave();
    makePdf();
    await within(panel()).findByText(/Make the PDF anyway/);
    key("Escape");
    expect(screen.queryByTestId("stage")).not.toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll(".stage-view")).toHaveLength(0));
    expect(saved()).toHaveLength(0);
  });

  it("makes the whole setlist's PDF from a gig: a page per slide, breaks included, named after the gig", async () => {
    serveGig(mocked, {
      setlist: [
        { type: "song", songId: "sA" },
        { type: "break", id: "k", label: "Set 2" },
        { type: "song", songId: "s1" },
        { type: "song", songId: "sC" },
      ],
    });
    renderFromGig();
    pressSave();
    makePdf();
    expect(await within(panel()).findByText("PDF saved.")).toBeInTheDocument();
    expect(saved()).toHaveLength(1);
    const [pages, , fileName] = saved()[0];
    expect(pages).toHaveLength(7);
    expect(pages[0]).toContain("Song sA");
    expect(pages[0]).toContain("1 / 3");
    expect(pages[0]).toContain("[Verse 1]");
    expect(pages[2]).toContain("Set 2");
    expect(pages[3]).toContain("Test Song");
    expect(pages[6]).toContain("Song sC");
    expect(pages[6]).toContain("Sing it");
    expect(fileName).toMatch(/^Show - stage - \d{4}-\d{2}-\d{2}\.pdf$/);
  });

  it("makes the PDF with this device's stage choices, such as Lyrics only for the gig", async () => {
    serveGig(mocked);
    renderFromGig();
    press("Lyrics");
    pressSave();
    makePdf();
    await within(panel()).findByText("PDF saved.");
    const pages = saved()[0][0];
    expect(pages[2]).toContain("| Hello |");
    expect(pages[2]).not.toContain("| A |");
    // Another song in the gig keeps its own choice (Both).
    expect(pages[0]).toContain("| A |");
  });

  it("makes the PDF of a song on its own, named after it", async () => {
    mocked.getSong.mockResolvedValue(servedSong("s1"));
    renderStage();
    pressSave();
    makePdf();
    await within(panel()).findByText("PDF saved.");
    expect(saved()[0][0]).toHaveLength(2);
    expect(saved()[0][2]).toMatch(/^Test Song - stage - /);
  });

  it("makes no PDF when a song won't load, names it, and tries again", async () => {
    serveGig(mocked);
    // This phone has the song already, but the PDF asks the server again: its copy may be older.
    await loadSong("sC");
    let asked = 0;
    serveInstead(mocked, "sC", async (asBefore) => {
      if (++asked === 1) throw new ApiError(500, "down");
      return asBefore();
    });
    renderFromGig();
    pressSave();
    makePdf();
    expect(await within(panel()).findByRole("alert")).toHaveTextContent(
      "No PDF yet: 1 song couldn't load (Song sC). Try again with better signal.",
    );
    expect(saved()).toHaveLength(0);
    fireEvent.click(within(panel()).getByRole("button", { name: "Try again" }));
    expect(await within(panel()).findByText("PDF saved.")).toBeInTheDocument();
    expect(saved()).toHaveLength(1);
  });

  it("asks before a PDF with a song with no lyrics or chords, and makes nothing on Cancel", async () => {
    serveGig(mocked);
    serveInstead(mocked, "sC", async () => servedSong("sC", ""));
    renderFromGig();
    pressSave();
    makePdf();
    expect(await within(panel()).findByText("Song sC has no lyrics or chords yet. Make the PDF anyway?")).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(within(panel()).queryByText(/Make the PDF anyway/)).not.toBeInTheDocument());
    expect(saved()).toHaveLength(0);
    makePdf();
    fireEvent.click(await within(panel()).findByRole("button", { name: "Make PDF" }));
    expect(await within(panel()).findByText("PDF saved.")).toBeInTheDocument();
    expect(saved()[0][0].at(-1)).toContain("No lyrics or chords yet");
  });

  /** Starts the gig's PDF with s1 held back by the server; returns what lets it through. */
  async function startSlowPdf() {
    let release: () => void = () => {};
    serveGig(mocked);
    // As on the song page, this phone has the song stage was opened on. The PDF asks the server for it again.
    await loadSong("s1");
    serveInstead(mocked, "s1", async (asBefore) => {
      await new Promise<void>((r) => (release = r));
      return asBefore();
    });
    renderFromGig();
    pressSave();
    makePdf();
    expect(await within(panel()).findByText("Loading songs… 1 / 3")).toBeInTheDocument();
    return () => act(async () => release());
  }

  it("hands the keyboard on to the button that comes in the pressed one's place", async () => {
    serveGig(mocked);
    serveInstead(mocked, "sC", async () => servedSong("sC", ""));
    renderFromGig();
    pressSave();
    const pressWithKeyboard = (name: string) => {
      const button = within(panel()).getByRole("button", { name });
      act(() => button.focus());
      fireEvent.click(button);
    };
    pressWithKeyboard("Save stage PDF");
    expect(within(panel()).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await within(panel()).findByText(/Make the PDF anyway/);
    expect(within(panel()).getByRole("button", { name: "Cancel" })).toHaveFocus();
    pressWithKeyboard("Make PDF");
    expect(within(panel()).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await within(panel()).findByText("PDF saved.");
    expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toHaveFocus();
  });

  it("keeps making the PDF when another panel opens, and shows the result on coming back", async () => {
    const letThrough = await startSlowPdf();
    press("Colours");
    await letThrough();
    await waitFor(() => expect(saved()).toHaveLength(1));
    pressSave();
    expect(within(panel()).getByText("PDF saved.")).toBeInTheDocument();
  });

  it("shows how far it has got, with a Cancel that stops it", async () => {
    const letThrough = await startSlowPdf();
    fireEvent.click(within(panel()).getByRole("button", { name: "Cancel" }));
    await letThrough();
    expect(within(panel()).getByRole("button", { name: "Save stage PDF" })).toBeInTheDocument();
    expect(within(panel()).queryByText(/PDF saved/)).not.toBeInTheDocument();
    expect(saved()).toHaveLength(0);
  });
});
