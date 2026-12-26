import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { saveGigWithoutSongs } from "../offline";
import { loadGig, loadSetlist } from "../songCache";
import { downloadStagePdf } from "../stagePdfBrowser";
import type { StagePdfJob, StagePdfProgress } from "../stagePdf";
import { WarnIcon } from "./Icons";
import { useSaveForOffline } from "./useSaveForOffline";

/** A list of titles as a sentence says it: "A", "A and B", "A, B and C". */
function titleList(titles: string[]): string {
  return titles.length < 2 ? titles.join("") : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
}

function progressText({ phase, done, total }: StagePdfProgress): string {
  return phase === "loading" ? `Loading songs… ${done} / ${total}` : `Making PDF… ${done} / ${total} songs`;
}

/** How saving went. */
function Report({ bad = false, text }: { bad?: boolean; text: string }) {
  return (
    <p className={`stage-report${bad ? " bad" : ""}`} role={bad ? "alert" : "status"}>
      {bad && <WarnIcon />}
      <span>{text}</span>
    </p>
  );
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
 * stage PDF of that song (opening it already kept a copy on this device).
 */
export default function StageDownload(props: { hidden: boolean; gigId: string | null; songId: string; title: string }) {
  const { hidden, gigId, songId, title } = props;
  const offline = useSaveForOffline(gigId);
  const [pdf, setPdf] = useState<PdfState>({ kind: "idle" });
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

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

  return (
    <div className="stage-panel stage-download" role="region" aria-label="Save" hidden={hidden}>
      {pdf.kind === "working" ? (
        <>
          <p role="status">{pdf.progress ? progressText(pdf.progress) : "Getting ready…"}</p>
          <button type="button" className="btn" onClick={cancel}>
            Cancel
          </button>
        </>
      ) : pdf.kind === "confirm" ? (
        <>
          <p>{`${titleList(pdf.titles)} ${pdf.titles.length === 1 ? "has" : "have"} no lyrics or chords yet. Make the PDF anyway?`}</p>
          <button type="button" className="btn" onClick={() => pdf.answer(false)}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={() => pdf.answer(true)}>
            Make PDF
          </button>
        </>
      ) : (
        <>
          {pdf.kind === "failed" && <Report bad text={pdf.text} />}
          {pdf.kind === "done" && <Report text={pdf.text} />}
          {offline.report && <Report bad={offline.report.kind === "bad"} text={offline.report.text} />}
          {gigId && offline.available && (
            <button type="button" className="btn" disabled={offline.saving} onClick={offline.save}>
              {offline.saving ? "Saving…" : "Save for offline"}
            </button>
          )}
          <button type="button" className="btn primary" onClick={makePdf}>
            {pdf.kind === "failed" ? "Try again" : "Save stage PDF"}
          </button>
        </>
      )}
    </div>
  );
}
