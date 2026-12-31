import { useEffect, useRef, useState } from "react";
import { printableSong } from "../../shared/print";
import type { PrintableSong, PrintSource } from "../../shared/print";
import BottomSheet from "./BottomSheet";
import Note from "./Note";
import { readSpelling } from "./useSpelling";

/** Loads the songs for lyric sheets, laid out with or without their chords, for the print editor to open. */
export function usePrintLyrics() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /** Resolves the laid-out songs, or null (with `error` set) when they couldn't load. */
  async function load(from: () => Promise<PrintSource[]>, withChords: boolean): Promise<PrintableSong[] | null> {
    if (busy) return null;
    setBusy(true);
    setError("");
    try {
      const list = await from();
      // Each song prints in this phone's spelling for it.
      return list.map((s) => printableSong(s, withChords, readSpelling(s.id)));
    } catch {
      setError("Could not load the lyrics to print. Check your connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, load };
}

/** Asks "Lyrics + chords" or "Lyrics only" before the print editor opens. Pressing Print lyrics again closes it. */
export function PrintLyricsChoice({ busy, onPick }: { busy: boolean; onPick: (withChords: boolean) => void }) {
  return (
    <div className="print-choice" role="group" aria-label="Print lyrics">
      <span className="print-choice-label">Print lyrics:</span>
      <button type="button" className="btn" disabled={busy} onClick={() => onPick(true)}>
        Lyrics + chords
      </button>
      <button type="button" className="btn" disabled={busy} onClick={() => onPick(false)}>
        Lyrics only
      </button>
      {busy && <span className="muted">Preparing…</span>}
    </div>
  );
}

/** The same question in a sheet, which also says why the lyrics couldn't load. Closing it lets go of what is still loading. */
export function PrintLyricsSheet({ songs, onLoaded, onClose }: {
  songs: () => Promise<PrintSource[]>;
  /** With the sheet still open: whoever opens the print editor closes it. */
  onLoaded: (songs: PrintableSong[], withChords: boolean) => void;
  onClose: () => void;
}) {
  const { busy, error, load } = usePrintLyrics();
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);

  async function pick(withChords: boolean) {
    const loaded = await load(songs, withChords);
    if (loaded && open.current) onLoaded(loaded, withChords);
  }

  return (
    <BottomSheet title="Print lyrics" className="action-sheet print-lyrics-sheet" onClose={onClose}>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void pick(true)}>
        Lyrics + chords
      </button>
      <button type="button" className="btn" disabled={busy} onClick={() => void pick(false)}>
        Lyrics only
      </button>
      <p className="muted" role="status">{busy && "Preparing…"}</p>
      <Note kind="bad">{error}</Note>
    </BottomSheet>
  );
}
