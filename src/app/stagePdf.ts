import type { StageView } from "./components/stageCut";

/*
 * The stage PDF: stage's screens as pages, one per slide, in setlist order (GLOSSARY "Stage PDF",
 * docs/adr/0004-stage-pdf-is-built-in-the-app.md). This file holds the rules; loading, cutting, drawing and saving
 * are handed in, so the browser parts (stagePdfBrowser.tsx) stay out of the way of the tests.
 */

/** What goes into one stage PDF: a gig's setlist, or one song on its own. */
export interface StagePdfJob {
  /** The gig's name, or the song's title: the start of the file name. */
  name: string;
  songs: { id: string; title: string; breaks: string[] }[];
}

/** One page to draw: a screen of a song, numbered within its song as stage numbers it ("2 / 5"). */
export interface StagePdfPage<S> {
  song: S;
  title: string;
  view: StageView;
  at: number;
  of: number;
}

export interface StagePdfDeps<S, P = unknown> {
  /** Saves the gig for offline (everything but its songs, which loading saves); false when this device can't. */
  saveForOffline?: () => Promise<boolean>;
  loadSong: (id: string) => Promise<S>;
  /** The screens the song shows in stage on this device, then the breaks after it. */
  cut: (song: S, breaks: string[]) => StageView[];
  draw: (page: StagePdfPage<S>) => Promise<P>;
  save: (pictures: P[], fileName: string) => Promise<void>;
}

export interface StagePdfProgress {
  phase: "loading" | "drawing";
  /** Songs loaded, or drawn. */
  done: number;
  total: number;
}

export interface StagePdfOptions {
  /** The day the PDF is made, for its file name. */
  now: Date;
  /** Asked before a PDF with songs that have no lyrics or chords yet, with their titles: true makes it anyway. */
  confirmEmpty: (titles: string[]) => Promise<boolean>;
  onProgress?: (progress: StagePdfProgress) => void;
  signal?: AbortSignal;
}

/** `offline`: the gig was saved for offline on the way. */
export type StagePdfResult =
  | { kind: "saved"; offline: boolean }
  | { kind: "failed"; titles: string[]; offline: boolean }
  | { kind: "cancelled" };

const CANCELLED: StagePdfResult = { kind: "cancelled" };

/**
 * Makes and saves the stage PDF. Every song must load first: a PDF with a song missing would only be found out at the
 * gig, so when any fails nothing is made and the failed songs are named (the ones that loaded stay saved for offline).
 */
export async function makeStagePdf<S, P>(job: StagePdfJob, deps: StagePdfDeps<S, P>, opts: StagePdfOptions): Promise<StagePdfResult> {
  const { signal, onProgress } = opts;
  const total = job.songs.length;
  // Saving for offline is a bonus: a device that can't still gets its PDF.
  const offline = deps.saveForOffline ? await deps.saveForOffline().catch(() => false) : false;
  if (signal?.aborted) return CANCELLED;

  const loaded: S[] = [];
  const failed: string[] = [];
  onProgress?.({ phase: "loading", done: 0, total });
  // One at a time, since signal at a venue is often weak.
  for (const [i, { id, title }] of job.songs.entries()) {
    try {
      loaded.push(await deps.loadSong(id));
    } catch {
      failed.push(title);
    }
    if (signal?.aborted) return CANCELLED;
    onProgress?.({ phase: "loading", done: i + 1, total });
  }
  if (failed.length > 0) return { kind: "failed", titles: failed, offline };

  const screens = job.songs.map(({ breaks }, i) => deps.cut(loaded[i], breaks));
  const empty = job.songs.filter((_, i) => screens[i].some((v) => v.kind === "empty")).map((s) => s.title);
  // Cancelling (leaving stage, say) stops the wait too: nobody is left to answer the question.
  if (empty.length > 0 && !(await Promise.race([opts.confirmEmpty(empty), untilAborted(signal)]))) return CANCELLED;
  if (signal?.aborted) return CANCELLED;

  const pictures: P[] = [];
  onProgress?.({ phase: "drawing", done: 0, total });
  for (const [i, { title }] of job.songs.entries()) {
    const views = screens[i];
    for (const [j, view] of views.entries()) {
      pictures.push(await deps.draw({ song: loaded[i], title, view, at: j + 1, of: views.length }));
      if (signal?.aborted) return CANCELLED;
    }
    onProgress?.({ phase: "drawing", done: i + 1, total });
  }
  await deps.save(pictures, stagePdfFileName(job.name, opts.now));
  return { kind: "saved", offline };
}

/** Resolves false once `signal` aborts; never without one. */
function untilAborted(signal?: AbortSignal): Promise<false> {
  return new Promise((resolve) => {
    if (signal?.aborted) resolve(false);
    else signal?.addEventListener("abort", () => resolve(false), { once: true });
  });
}

/** `<gig or song> - stage - <YYYY-MM-DD>.pdf`: the date tells the newest copy apart. */
export function stagePdfFileName(name: string, now: Date): string {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const safe = name.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim() || "Stage";
  return `${safe} - stage - ${day}.pdf`;
}
