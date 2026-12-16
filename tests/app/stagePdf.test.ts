import { describe, it, expect, vi } from "vitest";
import { makeStagePdf, stagePdfFileName } from "../../src/app/stagePdf";
import type { StagePdfDeps, StagePdfJob, StagePdfPage } from "../../src/app/stagePdf";
import type { StageView } from "../../src/app/components/stageCut";

/** A song in these tests: its id and how many slides it cuts into (0 is a song with no lyrics or chords yet). */
interface FakeSong {
  id: string;
  slides: number;
}

const job = (songs: [string, string, string[]?][]): StagePdfJob => ({
  name: "Friday at the Pub",
  songs: songs.map(([id, title, breaks = []]) => ({ id, title, breaks })),
});

const slide = (n: number): StageView => ({ kind: "song", slide: { part: `p${n}`, columns: [[]], continued: false } });

/** Fakes for loading and drawing: a page's picture is a string naming what is on it. */
function deps(songs: Record<string, number>, over: Partial<StagePdfDeps<FakeSong>> = {}) {
  const saved: { pictures: string[]; fileName: string }[] = [];
  const d: StagePdfDeps<FakeSong> = {
    loadSong: async (id) => {
      if (!(id in songs)) throw new Error("offline");
      return { id, slides: songs[id] };
    },
    cut: (song, breaks) => {
      const views: StageView[] = Array.from({ length: song.slides }, (_, i) => slide(i));
      if (views.length === 0) views.push({ kind: "empty" });
      return [...views, ...breaks.map((label): StageView => ({ kind: "break", label }))];
    },
    draw: async (page: StagePdfPage<FakeSong>) => {
      const what = page.view.kind === "break" ? `break ${page.view.label}` : page.view.kind;
      return `${page.title} ${page.at}/${page.of} ${what}`;
    },
    save: async (pictures, fileName) => {
      saved.push({ pictures: pictures as string[], fileName });
    },
    ...over,
  };
  return { d, saved };
}

const opts = { now: new Date(2026, 11, 19), confirmEmpty: async () => true };

describe("makeStagePdf", () => {
  it("makes one page per screen, in setlist order, breaks included, each counted within its song", async () => {
    const { d, saved } = deps({ a: 2, b: 1 });
    const result = await makeStagePdf(job([["a", "Alpha", ["Break"]], ["b", "Beta"]]), d, opts);
    expect(result.kind).toBe("saved");
    expect(saved).toHaveLength(1);
    expect(saved[0].pictures).toEqual(["Alpha 1/3 song", "Alpha 2/3 song", "Alpha 3/3 break Break", "Beta 1/1 song"]);
    expect(saved[0].fileName).toBe("Friday at the Pub - stage - 2026-12-19.pdf");
  });

  it("makes no PDF when any song fails to load, and names the songs that failed", async () => {
    const { d, saved } = deps({ a: 1 });
    const draw = vi.fn(d.draw);
    const result = await makeStagePdf(job([["a", "Alpha"], ["b", "Beta"], ["c", "Gamma"]]), { ...d, draw }, opts);
    expect(result).toEqual({ kind: "failed", titles: ["Beta", "Gamma"], offline: false });
    expect(saved).toHaveLength(0);
    expect(draw).not.toHaveBeenCalled();
  });

  it("asks before making a PDF with songs that have no lyrics or chords, naming them", async () => {
    const { d, saved } = deps({ a: 1, b: 0 });
    const confirmEmpty = vi.fn(async () => false);
    const result = await makeStagePdf(job([["a", "Alpha"], ["b", "Beta"]]), d, { ...opts, confirmEmpty });
    expect(confirmEmpty).toHaveBeenCalledWith(["Beta"]);
    expect(result.kind).toBe("cancelled");
    expect(saved).toHaveLength(0);
  });

  it("goes ahead when told to make it anyway, with the empty song's page as stage shows it", async () => {
    const { d, saved } = deps({ b: 0 });
    const result = await makeStagePdf(job([["b", "Beta"]]), d, opts);
    expect(result.kind).toBe("saved");
    expect(saved[0].pictures).toEqual(["Beta 1/1 empty"]);
  });

  it("doesn't ask when every song has a sheet", async () => {
    const { d } = deps({ a: 1 });
    const confirmEmpty = vi.fn(async () => true);
    await makeStagePdf(job([["a", "Alpha"]]), d, { ...opts, confirmEmpty });
    expect(confirmEmpty).not.toHaveBeenCalled();
  });

  it("reports progress: songs loaded, then songs drawn", async () => {
    const { d } = deps({ a: 1, b: 1 });
    const progress: string[] = [];
    await makeStagePdf(job([["a", "Alpha"], ["b", "Beta"]]), d, {
      ...opts,
      onProgress: (p) => progress.push(`${p.phase} ${p.done}/${p.total}`),
    });
    expect(progress).toEqual(["loading 0/2", "loading 1/2", "loading 2/2", "drawing 0/2", "drawing 1/2", "drawing 2/2"]);
  });

  it("stops when cancelled, without saving", async () => {
    const { d, saved } = deps({ a: 1, b: 1 });
    const stop = new AbortController();
    const loadSong = vi.fn(async (id: string) => {
      stop.abort();
      return d.loadSong(id);
    });
    const result = await makeStagePdf(job([["a", "Alpha"], ["b", "Beta"]]), { ...d, loadSong }, { ...opts, signal: stop.signal });
    expect(result.kind).toBe("cancelled");
    expect(loadSong).toHaveBeenCalledTimes(1);
    expect(saved).toHaveLength(0);
  });

  it("stops when cancelled while asking about songs with no lyrics or chords, though the question is never answered", async () => {
    const { d, saved } = deps({ a: 0 });
    const stop = new AbortController();
    const confirmEmpty = vi.fn(() => {
      stop.abort();
      return new Promise<boolean>(() => {});
    });
    const result = await makeStagePdf(job([["a", "Alpha"]]), d, { ...opts, confirmEmpty, signal: stop.signal });
    expect(result.kind).toBe("cancelled");
    expect(saved).toHaveLength(0);
  });

  it("saves the gig for offline first, and says whether it did, even when a song failed", async () => {
    const { d } = deps({ a: 1 });
    const saveForOffline = vi.fn(async () => true);
    const ok = await makeStagePdf(job([["a", "Alpha"]]), { ...d, saveForOffline }, opts);
    expect(ok).toEqual({ kind: "saved", offline: true });
    const failed = await makeStagePdf(job([["a", "Alpha"], ["x", "Missing"]]), { ...d, saveForOffline }, opts);
    expect(failed).toEqual({ kind: "failed", titles: ["Missing"], offline: true });
  });

  it("still makes the PDF when saving for offline isn't possible", async () => {
    const { d } = deps({ a: 1 });
    const result = await makeStagePdf(job([["a", "Alpha"]]), { ...d, saveForOffline: async () => false }, opts);
    expect(result).toEqual({ kind: "saved", offline: false });
  });
});

describe("stagePdfFileName", () => {
  it("is the gig or song name, then stage and the day it was made", () => {
    expect(stagePdfFileName("Wonderwall", new Date(2026, 0, 5))).toBe("Wonderwall - stage - 2026-01-05.pdf");
  });

  it("leaves out characters a file name can't hold", () => {
    expect(stagePdfFileName('AC/DC: "Live"?', new Date(2026, 0, 5))).toBe("ACDC Live - stage - 2026-01-05.pdf");
  });
});
