import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { formatGigDate } from "../formatDate";
import SetlistEditor from "../components/SetlistEditor";
import PlaylistImport from "../components/PlaylistImport";
import { CoverButtons, GigCover, gigCoverSrc } from "../components/GigCover";
import { GigSkeleton } from "../components/Skeleton";
import SaveNotice from "../components/SaveNotice";
import { PrintLyricsChoice, usePrintLyrics } from "../components/PrintLyrics";
import PrintEditor from "../components/PrintEditor";
import type { PrintJob } from "../components/PrintEditor";
import { loadGigAndSongs, loadSong, peekGig, rememberGig } from "../songCache";
import { peekList, refreshList } from "../listCache";
import { showThenRefresh } from "../cache";
import { setlistOf, songIdsOf } from "../../shared/setlist";
import { usePanelFocus } from "../components/usePanelFocus";
import { usePageTitle } from "../components/usePageTitle";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import { useVersionedRecord } from "../components/useVersionedRecord";
import type { PlaylistTrack } from "../../shared/playlist";
import { toSongSummary } from "../../shared/song";
import type { Gig, GigInput, SetlistItem, Song, SongSummary } from "../../shared/types";
import { shownBandKey } from "../components/useSpelling";
import { useSaveForOffline } from "../components/useSaveForOffline";
import StageDownload from "../components/StageDownload";
import { songCountText, stageEntry } from "../components/gigSongs";
import { ChevronLeftIcon, DownloadIcon, MonitorIcon, MoreIcon } from "../components/Icons";

export default function GigPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  // The setlist and the details both save through this one copy.
  const gigSave = useVersionedRecord<Gig, Partial<GigInput>>(api.updateGig, {
    onStored: rememberGig,
    // Without the songs the setlist would look empty.
    initial: () => (peekList("songs") ? peekGig(id) : undefined),
  });
  const gig = gigSave.record;
  usePageTitle(gig?.name);
  const [songs, setSongs] = useState<SongSummary[]>(() => peekList("songs") ?? []);
  // Loading, importing, deleting, or a details form left blank. Save errors (and any conflict) are gigSave's own.
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  // While editing the setlist: the changes not saved yet (null = none, the editor shows the gig's setlist).
  const [draft, setDraft] = useState<SetlistItem[] | null>(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const offline = useSaveForOffline(gig?.id ?? null);
  const [importing, setImporting] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [ticked, setTicked] = useState<PlaylistTrack[]>([]);
  const [playlistCover, setPlaylistCover] = useState("");
  const [coverBusy, setCoverBusy] = useState(false);
  // A picked cover photo whose upload or save failed, for Try again.
  const [unsavedPhoto, setUnsavedPhoto] = useState<Blob | null>(null);
  const printer = usePrintLyrics();
  const [choosingLyrics, setChoosingLyrics] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  // The More menu (a bottom sheet on phones; always showing as a side column on wide screens).
  const [menuOpen, setMenuOpen] = useState(false);
  const [stagePdfOpen, setStagePdfOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const stagePdfRef = useRef<HTMLDivElement>(null);
  usePanelFocus(menuRef, menuOpen, () => setMenuOpen(false));
  usePanelFocus(stagePdfRef, stagePdfOpen, () => setStagePdfOpen(false));

  // The whole setlist, which is what edits start from and what is saved. The page shows only the songs this phone knows;
  // any other is one its songs list hasn't caught up with (the server takes deleted songs out), so it is never dropped.
  const setlist = gig ? setlistOf(gig) : [];
  const setlistChanged = draft !== null && JSON.stringify(draft) !== JSON.stringify(setlist);
  const detailsChanged = editingDetails && gig !== null && (name !== gig.name || date !== gig.date);
  const { allowNavigation } = useUnsavedChanges(setlistChanged || detailsChanged);

  // While something made from the copy on show waits to be saved, that copy stays, with its version: a newer one arriving
  // underneath would let the save pass for up to date and undo a bandmate's change instead of reporting a conflict.
  const holding = useRef<string | null>(null);
  holding.current = gig && (editing || editingDetails || importBusy) ? gig.id : null;
  const showNewer = useRef(gigSave.refresh);
  showNewer.current = gigSave.refresh;

  useEffect(() => {
    // A gig seen before (here, or in the Gigs list) shows straight away, with no loading screen,
    // as long as the songs are known too (without them the setlist would look empty);
    // loadGigAndSongs then brings newer copies if these are old.
    const seenGig = peekGig(id);
    const seenSongs = peekList("songs");
    return showThenRefresh<[Gig, SongSummary[]]>(
      seenGig && seenSongs ? [seenGig, seenSongs] : undefined,
      () => loadGigAndSongs(id),
      ([g, s]) => {
        if (holding.current !== g.id) showNewer.current(g);
        setSongs(s);
      },
      (e) => setError(e instanceof ApiError ? e.message : "Could not load this gig."),
    );
  }, [id]);

  /** Shows the newer copy that arrived during an edit, if one did, now that the edit is over. */
  function catchUp() {
    const newer = peekGig(id);
    if (newer) gigSave.refresh(newer);
  }
  // After an import that saved nothing. A save that failed keeps its message, and the gig it is about, until the next one.
  useEffect(() => {
    if (gig && !importBusy && !editing && !editingDetails && !gigSave.error) catchUp();
  }, [importBusy]);

  const backLink = (
    <Link className="back-link" to="/">
      <ChevronLeftIcon />
      All gigs
    </Link>
  );

  if (!gig) {
    return (
      <main className="page gig-page">
        <div className="page-bar">{backLink}</div>
        {error ? <p role="alert" className="error">{error}</p> : <GigSkeleton />}
      </main>
    );
  }

  const byId = new Map(songs.map((s) => [s.id, s]));
  const items = setlist.filter((item) => item.type === "break" || byId.has(item.songId));
  const ids = songIdsOf(items);

  // The editor works on a draft: nothing is saved until Save setlist, and Cancel throws the draft away.
  const editorItems = draft ?? setlist;

  function startEditing() {
    setDraft(null);
    setEditing(true);
  }

  /** Saves the edited setlist; the editor (and the draft) stay until the save went through. */
  async function saveSetlist() {
    if (gigSave.saving) return;
    if (!setlistChanged) {
      setDraft(null);
      setEditing(false);
      if (!editingDetails) catchUp();
      return;
    }
    setError("");
    if (await gigSave.save({ setlist: draft! }, "Could not save the setlist.")) {
      setDraft(null);
      setEditing(false);
    }
  }

  function cancelEditing() {
    if (setlistChanged && !window.confirm("Throw away your changes to the setlist?")) return;
    setDraft(null);
    setEditing(false);
    if (!editingDetails) catchUp();
  }

  /** Adds the ticked playlist tracks to the end of the setlist; the panel stays open until it saved. */
  async function addFromPlaylist() {
    if (ticked.length === 0 || importBusy || gigSave.saving) return;
    setImportBusy(true);
    setError("");
    try {
      let added: Song[];
      try {
        added = await api.importSongs(ticked);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Could not import the playlist.");
        return;
      }
      setSongs((prev) => {
        const known = new Set(prev.map((s) => s.id));
        return [...prev, ...added.filter((s) => !known.has(s.id)).map(toSongSummary)];
      });
      const present = songIdsOf(setlist);
      const fresh = added.filter((s) => !present.includes(s.id));
      const next: SetlistItem[] = [...setlist, ...fresh.map((s) => ({ type: "song" as const, songId: s.id }))];
      setError("");
      // The server uses the playlist's cover only for a gig that has none; it never replaces one.
      const offer = playlistCover ? { spotifyCover: playlistCover } : {};
      if (await gigSave.save({ setlist: next, ...offer }, "Could not save the setlist.")) {
        setImporting(false);
        setTicked([]);
      }
    } finally {
      setImportBusy(false);
    }
  }

  /**
   * Changing the cover photo is a gig save: a bandmate's newer change is a conflict, as for the setlist. A photo
   * that didn't save is kept for Try again (also after Reload) until another photo is picked, Remove photo, or
   * the page closes.
   */
  async function changeCover(photo: Blob | null) {
    if (coverBusy || gigSave.saving) return;
    setCoverBusy(true);
    setUnsavedPhoto(null);
    setError("");
    try {
      let cover = "";
      if (photo) {
        try {
          // Uploaded again on each try: the server throws away the photo of a save that failed.
          cover = await api.uploadCover(photo);
        } catch (e) {
          setError(e instanceof ApiError ? e.message : "Could not upload the photo.");
          setUnsavedPhoto(photo);
          return;
        }
      }
      const saved = await gigSave.save({ cover }, photo ? "Could not save the cover photo." : "Could not remove the cover photo.");
      if (!saved && photo) setUnsavedPhoto(photo);
    } finally {
      setCoverBusy(false);
    }
  }

  function startEditDetails() {
    if (!gig) return;
    setName(gig.name);
    setDate(gig.date);
    setError("");
    setEditingDetails(true);
  }

  function cancelDetails() {
    setEditingDetails(false);
    setError("");
    gigSave.dismiss();
    if (!editing) catchUp();
  }

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!gig || gigSave.saving) return;
    if (!name.trim() || !date) {
      setError("Enter a name and a date.");
      return;
    }
    setError("");
    // The form stays open, with what was typed, until the save went through.
    if (await gigSave.save({ name: name.trim(), date }, "Could not save the gig.")) setEditingDetails(false);
  }

  /** Reload after a conflict: the bandmate's gig replaces the form too. */
  function reload() {
    gigSave.reload();
    setError("");
    setEditingDetails(false);
    // Their setlist replaces the one being edited.
    setDraft(null);
    // Their setlist may have songs this page hasn't loaded yet.
    refreshList("songs").then(setSongs, () => {});
  }

  async function removeGig() {
    if (!gig || !window.confirm(`Delete "${gig.name}"? This cannot be undone.`)) return;
    try {
      await api.deleteGig(gig.id);
      allowNavigation();
      navigate("/");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not delete the gig.");
    }
  }

  const stage = stageEntry({ id: gig.id, setlist: items });
  /** Any button in the menu does its job and closes it (picking a photo closes it once the photo is picked). */
  function closeMenuAfter(e: MouseEvent) {
    if ((e.target as Element).closest("button")) setMenuOpen(false);
  }

  return (
    <main className="page gig-page">
      <div className="page-bar">
        {backLink}
        <button
          type="button"
          className="icon-btn more-btn"
          aria-label="More actions"
          aria-expanded={menuOpen}
          aria-controls="gig-actions"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <MoreIcon />
        </button>
      </div>
      <div className="gig-main">
      {editingDetails ? (
        <form onSubmit={saveDetails}>
          <label className="field">
            Name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            Date
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <div className="row">
            <button type="button" className="btn" onClick={cancelDetails}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={gigSave.saving}>Save</button>
          </div>
        </form>
      ) : (
        <div className="gig-head">
          <GigCover src={gigCoverSrc(gig)} size={84} />
          <div className="grow">
            <h1>{gig.name}</h1>
            <p className="muted">
              <span>{formatGigDate(gig.date)}</span>
              {" · "}
              <span>{songCountText(ids.length)}</span>
            </p>
          </div>
        </div>
      )}
      {!editing && (stage || offline.available) && (
        <div className="gig-primary">
          {stage && (
            <Link className="btn primary" to={stage.to} state={stage.state}>
              <MonitorIcon size={18} />
              Stage mode
            </Link>
          )}
          {offline.available && (
            <button type="button" className="btn" disabled={offline.saving} onClick={offline.save}>
              <DownloadIcon size={18} />
              {offline.saving ? "Saving…" : "Save for offline"}
            </button>
          )}
        </div>
      )}
      <div className={editing ? "setlist-head editing" : "setlist-head"}>
        {editing && (
          <button type="button" className="btn small quiet" aria-label="Cancel setlist changes" onClick={cancelEditing}>
            Cancel
          </button>
        )}
        <h2>{editing ? "Edit setlist" : "Setlist"}</h2>
        {editing ? (
          <button
            type="button"
            className="btn small primary"
            aria-label="Save setlist"
            disabled={gigSave.saving}
            onClick={() => void saveSetlist()}
          >
            Save
          </button>
        ) : (
          <button type="button" className="btn small" onClick={startEditing}>
            Edit setlist
          </button>
        )}
      </div>
      {editing && <p className="muted edit-hint">Drag the handle to reorder. Nothing changes until Save works.</p>}
      {!editing && importing && (
        <section className="playlist-panel" aria-label="Import Playlist">
          <PlaylistImport
            songs={songs}
            inSetlist={new Set(ids)}
            onTicked={setTicked}
            onCover={setPlaylistCover}
            disabled={importBusy || gigSave.saving}
          />
          <div className="row">
            <button type="button" className="btn" disabled={importBusy} onClick={() => setImporting(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={importBusy || gigSave.saving || ticked.length === 0}
              onClick={addFromPlaylist}
            >
              {ticked.length === 0 ? "Add songs" : `Add ${ticked.length} ${ticked.length === 1 ? "song" : "songs"}`}
            </button>
          </div>
        </section>
      )}
      {!editing && ids.length > 0 && choosingLyrics && (
        <PrintLyricsChoice
          busy={printer.busy}
          onPick={async (withChords) => {
            // Songs only, in setlist order: breaks and notes don't print.
            const order = [...ids];
            const name = gig.name;
            const loaded = await printer.load(() => Promise.all(order.map((sid) => loadSong(sid))), withChords);
            if (!loaded) return;
            setChoosingLyrics(false);
            setPrintJob({ kind: "lyrics", file: { kind: "gigLyrics", name }, withChords, songs: loaded });
          }}
        />
      )}
      {printer.error && <p role="alert" className="error">{printer.error}</p>}
      {offline.report &&
        (offline.report.ok ? (
          <p role="status" className="muted">{offline.report.text}</p>
        ) : (
          <p role="alert" className="error">{offline.report.text}</p>
        ))}
      <SaveNotice error={gigSave.error} conflict={gigSave.conflict} onReload={reload} />
      {error && <p role="alert" className="error">{error}</p>}
      {unsavedPhoto && (
        <p className="row">
          <span className="muted">Your new cover photo isn't saved.</span>
          <button
            type="button"
            className="btn"
            disabled={coverBusy || gigSave.saving}
            onClick={() => void changeCover(unsavedPhoto)}
          >
            Try again
          </button>
        </p>
      )}
      {!editing && ids.length === 0 && <p className="muted">No songs in the setlist yet.</p>}
      {editing ? (
        <SetlistEditor
          items={editorItems}
          songs={byId}
          busy={gigSave.saving}
          onChange={async (next) => {
            setDraft(next);
            return true;
          }}
        />
      ) : (
        <>
          <ul className="list">
            {(() => {
              let n = 0;
              return items.map((item) => {
                if (item.type === "break") {
                  return (
                    <li key={`break:${item.id}`} className="setlist-break">
                      {item.label}
                    </li>
                  );
                }
                const s = byId.get(item.songId)!;
                n++;
                return (
                  <li key={`song:${item.songId}`}>
                    <Link className="list-row setlist-row" to={`/songs/${s.id}?gig=${gig.id}`}>
                      <span className="grow">
                        {/* Read as "1. Title — Key: A"; the key shows as a chip. */}
                        <span className="setlist-line">
                          <span className="setlist-num">{`${n}.`}</span>{" "}
                          <span className="setlist-title">{s.title}</span>
                          {s.bandKey && (
                            <span className="key-chip">
                              <span className="sr-only"> — Key: </span>
                              {shownBandKey(s)}
                            </span>
                          )}
                        </span>
                        {item.note && <span className="setlist-note muted block">{item.note}</span>}
                      </span>
                      {s.hasChords === false && <span className="badge muted">No chords yet</span>}
                    </Link>
                  </li>
                );
              });
            })()}
          </ul>
        </>
      )}
      </div>
      {menuOpen && <div className="sheet-backdrop menu-backdrop" onClick={() => setMenuOpen(false)} />}
      <div
        id="gig-actions"
        ref={menuRef}
        tabIndex={-1}
        className={menuOpen ? "gig-actions open" : "gig-actions"}
        role="group"
        aria-label="More actions"
        onClick={closeMenuAfter}
      >
        {!editingDetails && (
          <section className="action-group">
            <h2 className="sheet-heading">Gig</h2>
            <button type="button" className="action" onClick={startEditDetails}>Edit details</button>
            <CoverButtons
              hasPhoto={!!gig.cover}
              busy={coverBusy || gigSave.saving}
              onPicked={(photo) => {
                setMenuOpen(false);
                void changeCover(photo);
              }}
              onRemove={() => void changeCover(null)}
              onError={setError}
            />
          </section>
        )}
        {!editing && (!importing || ids.length > 0) && (
          <section className="action-group">
            <h2 className="sheet-heading">Setlist</h2>
            {!importing && (
              <button type="button" className="action" onClick={() => setImporting(true)}>
                Import Playlist
              </button>
            )}
            {ids.length > 0 && (
              <button
                type="button"
                className="action"
                onClick={() =>
                  setPrintJob({
                    kind: "floor",
                    file: { kind: "floor", name: gig.name },
                    titles: ids.map((sid) => byId.get(sid)!.title.toUpperCase()),
                  })
                }
              >
                Print setlist
              </button>
            )}
            {ids.length > 0 && (
              <button type="button" className="action" aria-expanded={choosingLyrics} onClick={() => setChoosingLyrics((v) => !v)}>
                Print lyrics
              </button>
            )}
            {ids.length > 0 && (
              <button type="button" className="action" onClick={() => setStagePdfOpen(true)}>
                Save stage PDF
              </button>
            )}
          </section>
        )}
        <section className="action-group">
          <button type="button" className="action danger" onClick={removeGig}>Delete gig</button>
        </section>
        {menuOpen && (
          <button type="button" className="btn menu-cancel">
            Cancel
          </button>
        )}
      </div>
      {stagePdfOpen && ids.length > 0 && (
        <>
          {/* Opaque: the PDF's pages are drawn underneath while it is made. */}
          <div className="sheet-backdrop solid" onClick={() => setStagePdfOpen(false)} />
          <div ref={stagePdfRef} className="bottom-sheet stage-pdf-sheet" role="dialog" aria-modal="true" aria-label="Stage PDF" tabIndex={-1}>
            <div className="row">
              <h2>Stage PDF</h2>
              <button type="button" className="btn" onClick={() => setStagePdfOpen(false)}>Close</button>
            </div>
            <p className="muted">Every song in the setlist, as stage mode shows it on this phone.</p>
            <StageDownload hidden={false} gigId={gig.id} songId={ids[0]} title={gig.name} />
          </div>
        </>
      )}
      {printJob && <PrintEditor job={printJob} onClose={() => setPrintJob(null)} />}
      {ids.length > 0 && !printJob && (
        // For the browser's own Print (Ctrl+P): the floor sheet as it opens in the print editor. Invisible on
        // screen, the only thing on paper (see @media print in styles.css).
        <ol className="print-setlist" aria-hidden="true">
          {ids.map((sid) => (
            <li key={sid}>{byId.get(sid)!.title.toUpperCase()}</li>
          ))}
        </ol>
      )}
    </main>
  );
}
