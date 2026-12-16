import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { offlineSaveReport, saveGigForOffline, saveGigWithoutSongs } from "../offline";
import { loadGig, loadSetlist } from "../songCache";
import { downloadStagePdf } from "../stagePdfBrowser";
import type { StagePdfJob, StagePdfProgress } from "../stagePdf";

/** A list of titles as a sentence says it: "A", "A and B", "A, B and C". */
function titleList(titles: string[]): string {
  return titles.length < 2 ? titles.join("") : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
}

function progressText({ phase, done, total }: StagePdfProgress): string {
  return phase === "loading" ? `Loading songs… ${done} / ${total}` : `Making PDF… ${done} / ${total} songs`;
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
 * Stage's Download panel: from a gig, Save for offline and Download PDF (the whole setlist); for a song on its own,
 * Download PDF of that song (opening it already kept a copy on this device).
 */
export default function StageDownload(props: { hidden: boolean; gigId: string | null; songId: string; title: string }) {
  const { hidden, gigId, songId, title } = props;
  const [offline, setOffline] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingOffline, setSavingOffline] = useState(false);
  const [pdf, setPdf] = useState<PdfState>({ kind: "idle" });
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  async function saveOffline() {
    if (!gigId || savingOffline) return;
    setSavingOffline(true);
    setOffline(null);
    try {
      setOffline(offlineSaveReport(await saveGigForOffline(gigId)));
    } catch (error) {
      setOffline(offlineSaveReport({ error }));
    } finally {
      setSavingOffline(false);
    }
  }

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
                  setPdf(yes ? { kind: "working", progress: null } : { kind: "idle" });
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
          `No PDF yet: ${n} ${n === 1 ? "song" : "songs"} couldn't load (${result.titles.join(", ")}).` +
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

  const busy = pdf.kind === "working" || pdf.kind === "confirm";
  return (
    <div className="stage-panel stage-download" role="region" aria-label="Download" hidden={hidden}>
      {pdf.kind === "working" ? (
        <>
          <p role="status">{pdf.progress ? progressText(pdf.progress) : "Getting ready…"}</p>
          <button type="button" className="pill" onClick={cancel}>
            Cancel
          </button>
        </>
      ) : pdf.kind === "confirm" ? (
        <>
          <p>{`${titleList(pdf.titles)} ${pdf.titles.length === 1 ? "has" : "have"} no lyrics or chords yet. Make the PDF anyway?`}</p>
          <button type="button" className="pill" onClick={() => pdf.answer(false)}>
            Cancel
          </button>
          <button type="button" className="pill pill-yellow" onClick={() => pdf.answer(true)}>
            Make PDF
          </button>
        </>
      ) : (
        <>
          {gigId && (
            <button type="button" className="pill" disabled={savingOffline} onClick={saveOffline}>
              {savingOffline ? "Saving…" : "Save for offline"}
            </button>
          )}
          {pdf.kind === "failed" ? (
            <button type="button" className="pill pill-yellow" onClick={makePdf}>
              Try again
            </button>
          ) : (
            <button type="button" className="pill pill-yellow" onClick={makePdf}>
              Download PDF
            </button>
          )}
        </>
      )}
      {!busy && offline && (offline.ok ? <p role="status">{offline.text}</p> : <p role="alert">{offline.text}</p>)}
      {pdf.kind === "done" && <p role="status">{pdf.text}</p>}
      {pdf.kind === "failed" && <p role="alert">{pdf.text}</p>}
    </div>
  );
}
