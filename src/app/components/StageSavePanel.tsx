import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import { pressUnless } from "../off";
import { saveGigWithoutSongs } from "../offline";
import { loadGig, loadSetlist } from "../songCache";
import { downloadStagePdf } from "../stagePdfBrowser";
import type { StagePdfJob, StagePdfProgress } from "../stagePdf";
import { BoltIcon, DownloadIcon } from "./Icons";
import Note, { Said } from "./Note";
import OfflineReport from "./OfflineReport";
import Ring from "./Ring";
import { useSaveForOffline } from "./useSaveForOffline";

/** A list of titles as a sentence says it: "A", "A and B", "A, B and C". */
function titleList(titles: string[]): string {
  return titles.length < 2 ? titles.join("") : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
}

function progressText({ phase, done, total }: StagePdfProgress): string {
  return phase === "loading" ? `Loading songs… ${done} / ${total}` : `Making PDF… ${done} / ${total} songs`;
}

/** From 0 to 1: the first half is the songs loading, the second the PDF being made. */
function progressMade(progress: StagePdfProgress | null): number {
  if (!progress) return 0;
  const half = progress.done / progress.total / 2;
  return progress.phase === "loading" ? half : 0.5 + half;
}

type PdfState =
  | { kind: "idle" }
  | { kind: "working"; progress: StagePdfProgress | null }
  | { kind: "confirm"; titles: string[]; answer: (yes: boolean) => void }
  | { kind: "done"; text: string }
  | { kind: "failed"; text: string };

/** The gig's whole setlist in order, or the one song. */
async function jobFor(gigId: string | null, songId: string, title: string): Promise<StagePdfJob> {
  if (!gigId) return { name: title, songs: [{ id: songId, title, breaks: [] }] };
  const [setlist, gig] = await Promise.all([loadSetlist(gigId), loadGig(gigId)]);
  return {
    name: gig.name,
    songs: setlist.ids.map((id) => ({ id, title: setlist.titles[id], breaks: setlist.breaksAfter[id] ?? [] })),
  };
}

/**
 * Stage's Save panel: from a gig, Save for offline and Save stage PDF (the whole setlist); for a song on its own, Save
 * stage PDF of that song (opening it already kept a copy on this device). `onGigPage` is the same panel in the gig's Stage PDF
 * sheet: a ring fills up while the PDF is made, and Save stage PDF, which the sheet is for, comes first.
 */
export default function StageSavePanel(props: { hidden: boolean; gigId: string | null; songId: string; title: string; onGigPage?: boolean }) {
  const { hidden, gigId, songId, title, onGigPage } = props;
  const question = useId();
  const offline = useSaveForOffline(gigId);
  const [pdf, setPdf] = useState<PdfState>({ kind: "idle" });
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  /** The button that comes in the place of the one just pressed. */
  const nextButton = useRef<HTMLButtonElement>(null);
  /** The question, or how it went. */
  const words = useRef<HTMLDivElement & HTMLParagraphElement>(null);
  const was = useRef(pdf.kind);
  useEffect(() => {
    // Not `focusIfLost`, which doesn't move the page: in a window zoomed in far, a long message pushes the button out of sight.
    if (was.current !== pdf.kind && !hidden && document.activeElement === document.body) nextButton.current?.focus();
    // With a long setlist they can be higher than the sheet: they are read from their start.
    if (was.current !== pdf.kind && onGigPage) words.current?.scrollIntoView?.({ block: "start" });
    was.current = pdf.kind;
  }, [pdf.kind]);

  async function makePdf() {
    stop.current?.abort();
    const controller = new AbortController();
    stop.current = controller;
    const live = () => !controller.signal.aborted;
    setPdf({ kind: "working", progress: null });
    try {
      const job = await jobFor(gigId, songId, title);
      const result = await downloadStagePdf(
        { job, gigId, loadSong: (id) => api.getSong(id), saveForOffline: gigId ? () => saveGigWithoutSongs(gigId) : undefined },
        {
          now: new Date(),
          signal: controller.signal,
          onProgress: (progress) => live() && setPdf({ kind: "working", progress }),
          confirmEmpty: (titles) =>
            new Promise<boolean>((resolve) =>
              setPdf({
                kind: "confirm",
                titles,
                answer: (yes) => {
                  // Every song has loaded by now.
                  setPdf(yes ? { kind: "working", progress: { phase: "drawing", done: 0, total: job.songs.length } } : { kind: "idle" });
                  resolve(yes);
                },
              }),
            ),
        },
      );
      if (!live() || result.kind === "cancelled") return;
      if (result.kind === "saved") {
        setPdf({ kind: "done", text: result.offline ? "PDF saved. Gig also saved for offline." : "PDF saved." });
        return;
      }
      const n = result.titles.length;
      setPdf({
        kind: "failed",
        text:
          `No PDF yet: ${n} ${n === 1 ? "song" : "songs"} couldn't load (${titleList(result.titles)}).` +
          `${result.offline ? " The rest are saved for offline." : ""} Try again with better signal.`,
      });
    } catch {
      if (live()) setPdf({ kind: "failed", text: "Could not make the PDF. Try again." });
    }
  }

  function cancel() {
    stop.current?.abort();
    setPdf({ kind: "idle" });
  }

  /** How Save for offline went, out of the way while a PDF is made. */
  const saved = pdf.kind === "working" || pdf.kind === "confirm" ? null : offline.report;
  const saveForOffline = gigId && offline.available && (
    <button type="button" className="btn" {...pressUnless(offline.saving, offline.save)}>
      {offline.saving ? "Saving…" : "Save for offline"}
    </button>
  );
  return (
    <div className="stage-panel stage-save" role="region" aria-label="Save" hidden={hidden}>
      <Said box={words}>{pdf.kind === "done" && pdf.text}</Said>
      <Note kind="bad" box={words}>{pdf.kind === "failed" && pdf.text}</Note>
      <OfflineReport report={saved} />
      {onGigPage && pdf.kind === "working" && (
        <Ring label="Stage PDF progress" progress={progressMade(pdf.progress)}>
          {() => <BoltIcon size={42} />}
        </Ring>
      )}
      <div role="status">{pdf.kind === "working" && <p>{pdf.progress ? progressText(pdf.progress) : "Getting ready…"}</p>}</div>
      {pdf.kind === "working" ? (
        <button type="button" ref={nextButton} className="btn" onClick={cancel}>
          Cancel
        </button>
      ) : pdf.kind === "confirm" ? (
        <>
          <p id={question} ref={words}>{`${titleList(pdf.titles)} ${pdf.titles.length === 1 ? "has" : "have"} no lyrics or chords yet. Make the PDF anyway?`}</p>
          <button type="button" ref={nextButton} className="btn" aria-describedby={question} onClick={() => pdf.answer(false)}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={() => pdf.answer(true)}>
            Make PDF
          </button>
        </>
      ) : (
        <>
          {!onGigPage && saveForOffline}
          <button type="button" ref={nextButton} className="btn primary" onClick={makePdf}>
            {onGigPage && pdf.kind !== "failed" && <DownloadIcon size={18} />}
            {pdf.kind === "failed" ? "Try again" : "Save stage PDF"}
          </button>
          {onGigPage && saveForOffline}
        </>
      )}
    </div>
  );
}
