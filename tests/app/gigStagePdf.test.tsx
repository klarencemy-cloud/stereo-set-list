import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { getSong: vi.fn(), getGig: vi.fn(), listGigs: vi.fn(), listSongs: vi.fn() } };
});

vi.mock("../../src/app/offline", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/offline")>("../../src/app/offline");
  return { ...actual, canSaveOffline: () => true, saveGigForOffline: vi.fn(), saveGigWithoutSongs: vi.fn(async () => true) };
});

// Picturing a screen and writing the PDF need a real browser.
vi.mock("../../src/app/stagePdfFile", () => ({
  pictureOf: vi.fn(async (el: HTMLElement) => el.textContent),
  savePdf: vi.fn(async () => {}),
  loadPdfTools: vi.fn(async () => []),
}));

import { api, ApiError } from "../../src/app/api";
import { clearLists } from "../../src/app/listCache";
import { saveGigForOffline } from "../../src/app/offline";
import GigPage from "../../src/app/pages/GigPage";
import { clearSongCache } from "../../src/app/songCache";
import { pictureOf, savePdf } from "../../src/app/stagePdfFile";
import { later } from "./later";
import { serveGig, serveInstead, servedSong } from "./stageHelpers";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  localStorage.clear();
  clearSongCache();
  clearLists();
  Object.values(mocked).forEach((f) => f.mockReset());
  vi.mocked(savePdf).mockClear();
});

describe("a gig's Stage PDF sheet", () => {
  async function openSheet() {
    render(<RouterProvider router={createMemoryRouter([{ path: "/gigs/:id", element: <GigPage /> }], { initialEntries: ["/gigs/g1"] })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Save stage PDF" }));
    return within(screen.getByRole("dialog", { name: "Stage PDF" }));
  }
  type Sheet = Awaited<ReturnType<typeof openSheet>>;

  const buttons = (sheet: Sheet) => sheet.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
  /** Presses it as the keyboard does. */
  function press(sheet: Sheet, name: string) {
    const button = sheet.getByRole("button", { name });
    act(() => button.focus());
    fireEvent.click(button);
  }
  const makePdf = (sheet: Sheet) => press(sheet, "Save stage PDF");
  const percent = (sheet: Sheet) => sheet.getByRole("progressbar", { name: "Stage PDF progress" }).getAttribute("aria-valuenow");
  const withoutLyrics = (id: string) => serveInstead(mocked, id, async () => servedSong(id, ""));

  it("fills a ring: half while the songs load, the rest while the pages are made", async () => {
    const [song, page] = [later(), later()];
    serveGig(mocked);
    serveInstead(mocked, "s1", async (asBefore) => song.promise.then(asBefore));
    vi.mocked(pictureOf).mockReturnValueOnce(page.promise as Promise<string>);
    const sheet = await openSheet();
    makePdf(sheet);
    expect(percent(sheet)).toBe("0");
    expect((await sheet.findByText("Loading songs… 1 / 3")).closest("[role=status]")).not.toBeNull();
    expect(percent(sheet)).toBe("17");
    await song.answer(null);
    expect(await sheet.findByText("Making PDF… 0 / 3 songs")).toBeInTheDocument();
    expect(percent(sheet)).toBe("50");
    await page.answer("a page");
    expect(await sheet.findByText("PDF saved. Gig also saved for offline.")).toBeInTheDocument();
    expect(sheet.queryByRole("progressbar")).toBeNull();
  });

  it("names the songs with nothing to show and asks, which a screen reader hears too; Cancel makes no PDF and Make PDF does", async () => {
    serveGig(mocked);
    withoutLyrics("sA");
    withoutLyrics("sC");
    const sheet = await openSheet();
    makePdf(sheet);
    const words = "Song sA and Song sC have no lyrics or chords yet. Make the PDF anyway?";
    expect(await sheet.findByText(words)).toBeInTheDocument();
    expect(buttons(sheet)).toEqual(["Close", "Cancel", "Make PDF"]);
    expect(sheet.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(sheet.getByRole("button", { name: "Cancel" })).toHaveAccessibleDescription(words);
    press(sheet, "Cancel");
    expect(sheet.queryByText(words)).toBeNull();
    expect(sheet.getByRole("button", { name: "Save stage PDF" })).toHaveFocus();
    expect(savePdf).not.toHaveBeenCalled();
    makePdf(sheet);
    fireEvent.click(await sheet.findByRole("button", { name: "Make PDF" }));
    expect(await sheet.findByText("PDF saved. Gig also saved for offline.")).toBeInTheDocument();
  });

  it("goes on from half full after Make PDF: the ring never goes back", async () => {
    const page = later();
    serveGig(mocked);
    withoutLyrics("sC");
    vi.mocked(pictureOf).mockReturnValueOnce(page.promise as Promise<string>);
    const sheet = await openSheet();
    const seen: number[] = [];
    const ring = new MutationObserver(() => {
      const now = document.querySelector("[role=progressbar]")?.getAttribute("aria-valuenow");
      if (now) seen.push(Number(now));
    });
    ring.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-valuenow"] });
    makePdf(sheet);
    await sheet.findByRole("button", { name: "Make PDF" });
    press(sheet, "Make PDF");
    expect(percent(sheet)).toBe("50");
    expect(sheet.getByText("Making PDF… 0 / 3 songs")).toBeInTheDocument();
    await page.answer("a page");
    await sheet.findByText("PDF saved. Gig also saved for offline.");
    ring.disconnect();
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen).toContain(50);
  });

  it("says which songs couldn't load, until it is tried again", async () => {
    serveGig(mocked);
    let asked = 0;
    serveInstead(mocked, "sC", async (asBefore) => {
      if (++asked === 1) throw new ApiError(500, "down");
      return asBefore();
    });
    const sheet = await openSheet();
    makePdf(sheet);
    expect(await sheet.findByRole("alert")).toHaveTextContent("No PDF yet: 1 song couldn't load (Song sC). The rest are saved for offline. Try again with better signal.");
    expect(buttons(sheet)).toEqual(["Close", "Try again", "Save for offline"]);
    press(sheet, "Try again");
    expect(sheet.queryByRole("alert")).toBeNull();
    expect(await sheet.findByText("PDF saved. Gig also saved for offline.")).toBeInTheDocument();
  });

  it("stops when it is closed while the PDF is being made", async () => {
    const song = later();
    serveGig(mocked);
    serveInstead(mocked, "s1", async (asBefore) => song.promise.then(asBefore));
    const sheet = await openSheet();
    makePdf(sheet);
    await sheet.findByText("Loading songs… 1 / 3");
    press(sheet, "Close");
    await song.answer(null);
    expect(savePdf).not.toHaveBeenCalled();
    expect(mocked.getSong).not.toHaveBeenCalledWith("sC");
    expect(document.querySelector(".stage-view")).toBeNull();
  });

  it("Save for offline stays in place while it saves, and says how it went", async () => {
    const saved = later<Awaited<ReturnType<typeof saveGigForOffline>>>();
    vi.mocked(saveGigForOffline).mockReturnValue(saved.promise);
    serveGig(mocked);
    const sheet = await openSheet();
    expect(buttons(sheet)).toEqual(["Close", "Save stage PDF", "Save for offline"]);
    press(sheet, "Save for offline");
    const button = sheet.getByRole("button", { name: "Saving…" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    await saved.fail(new Error("no"));
    expect(await sheet.findByRole("alert")).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: "Save for offline" })).toHaveFocus();
  });
});
