import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, messageOf } from "../api";
import { isOlder } from "../cache";
import { cameFromCalendar } from "../calendarPlace";
import { confirmReplace } from "../confirmReplace";
import { formatGigDate } from "../formatDate";
import SetlistEditor from "../components/SetlistEditor";
import PlaylistImport from "../components/PlaylistImport";
import { CoverButtons, GigCover, gigCoverSrc } from "../components/GigCover";
import { GigTimePlaceFields, GigTimePlaceLine } from "../components/GigTimePlace";
import { NO_TIME_PLACE, sameTimePlace, timePlaceOf } from "../timePlace";
import { GigSkeleton } from "../components/Skeleton";
import SaveNotice from "../components/SaveNotice";
import { PrintLyricsChoice, usePrintLyrics } from "../components/PrintLyrics";
import PrintEditor from "../components/PrintEditor";
import type { PrintJob } from "../components/PrintEditor";
import { loadGigAndSongs, loadSong, peekGig, peekGigAndSongs, rememberGig } from "../songCache";
import { peekList, refreshList } from "../listCache";
import { setlistOf, songIdsOf } from "../../shared/setlist";
import { usePanelFocus } from "../components/usePanelFocus";
import { useHere } from "../components/useHere";
import { usePageTitle } from "../components/usePageTitle";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import { useShownRecord } from "../components/useShownRecord";
import { useOtherHq } from "../components/useOtherHq";
import type { PlaylistTrack } from "../../shared/playlist";
import { toSongSummary } from "../../shared/song";
import type { Gig, GigInput, SetlistItem, Song, SongSummary } from "../../shared/types";
import { shownBandKey } from "../components/useSpelling";
import { useSaveForOffline } from "../components/useSaveForOffline";
import StageDownload from "../components/StageDownload";
import { songCountText } from "../components/gigSongs";
import { songPath, stageEntry } from "../components/songInGig";
import { ChevronLeftIcon, DownloadIcon, MonitorIcon, MoreIcon } from "../components/Icons";

export default function GigPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const here = useHere();
  // Another gig can open on this same page.
  const openId = useRef(id);
  openId.current = id;
  const [songs, setSongs] = useState<SongSummary[]>(() => peekList("songs") ?? []);
  // Importing, deleting, or a details form left blank. Load and save errors (and any conflict) are shown's own.
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  // While editing the setlist: the changes not saved yet (null = none, the editor shows the gig's setlist).
  const [draft, setDraft] = useState<SetlistItem[] | null>(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [timePlace, setTimePlace] = useState(NO_TIME_PLACE);
  const [importing, setImporting] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  // The setlist, the details, the cover photo and Import Playlist all save through this one copy.
  const shown = useShownRecord<Gig, Partial<GigInput>>(id, {
    peek: (gigId) => peekGigAndSongs(gigId)?.[0],
    load: async (gigId) => {
      const [g, s] = await loadGigAndSongs(gigId);
      setSongs(s);
      return g;
    },
    save: api.updateGig,
    remember: rememberGig,
    held: editing || editingDetails || importBusy || coverBusy,
    loadFailed: "Could not load this gig.",
    elsewhere: useOtherHq("gigs"),
  });
  const gig = shown.record;
  usePageTitle(gig?.name);
  const offline = useSaveForOffline(gig?.id ?? null);
  const [ticked, setTicked] = useState<PlaylistTrack[]>([]);
  const [playlistCover, setPlaylistCover] = useState("");
  // A picked cover photo whose upload or save failed, for Try again, and the gig's cover it was picked to replace.
  const [unsavedPhoto, setUnsavedPhoto] = useState<{ photo: Blob; over: string } | null>(null);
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
  // Songs a bandmate's setlist names that this page doesn't know yet.
  const unknownSongs = songIdsOf(setlist).some((songId) => !songs.some((s) => s.id === songId));
  // Their version can also show by itself, after a save that failed, without the songs list that a load brings.
  useEffect(() => {
    if (unknownSongs) refreshSongs();
  }, [gig?.updatedAt]);
  const setlistChanged = draft !== null && JSON.stringify(draft) !== JSON.stringify(setlist);
  const detailsChanged =
    editingDetails &&
    gig !== null &&
    (name !== gig.name || date !== gig.date || !sameTimePlace(timePlace, timePlaceOf(gig)));
  const { allowNavigation } = useUnsavedChanges(setlistChanged || detailsChanged);

  const fromCalendar = cameFromCalendar(useLocation().state);
  const backTo = fromCalendar ? "/calendar" : "/";
  const backLink = (
    <Link className="back-link" to={backTo}>
      <ChevronLeftIcon />
      {fromCalendar ? "Calendar" : "All gigs"}
    </Link>
  );

  if (!gig) {
    return (
      <main className="page gig-page">
        <div className="page-bar">{backLink}</div>
        {shown.loadError ? <p role="alert" className="error">{shown.loadError}</p> : <GigSkeleton />}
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

  /** A bandmate's setlist may have songs this page hasn't loaded yet. */
  function refreshSongs() {
    refreshList("songs").then(setSongs, () => {});
  }

  /**
   * What every Cancel ends with: any message goes, and a bandmate's version takes over if there is one. Cancel is off
   * while a save runs: a failure answering after it would bring the message, and the old gig, back.
   */
  function finishCancel() {
    setError("");
    const newest = peekGig(id);
    if (unknownSongs || (gig && newest && isOlder(gig, newest))) refreshSongs();
    shown.dismiss();
  }

  function closeEditor() {
    setDraft(null);
    setEditing(false);
    finishCancel();
  }

  /** Saves the edited setlist; the editor (and the draft) stay until the save went through. */
  async function saveSetlist() {
    if (shown.saving) return;
    if (!setlistChanged) {
      closeEditor();
      return;
    }
    setError("");
    if (await shown.save({ setlist: draft! }, "Could not save the setlist.")) {
      setDraft(null);
      setEditing(false);
    }
  }

  function cancelEditing() {
    if (setlistChanged && !window.confirm("Throw away your changes to the setlist?")) return;
    closeEditor();
  }

  function cancelImport() {
    setImporting(false);
    finishCancel();
  }

  /** Adds the ticked playlist tracks to the end of the setlist; the panel stays open until it saved. */
  async function addFromPlaylist() {
    if (ticked.length === 0 || importBusy || shown.saving) return;
    setImportBusy(true);
    setError("");
    try {
      let added: Song[];
      try {
        added = await api.importSongs(ticked);
      } catch (e) {
        setError(messageOf(e, "Could not import the playlist."));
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
      if (await shown.save({ setlist: next, ...offer }, "Could not save the setlist.")) {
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
    if (coverBusy || shown.saving) return;
    const over = gig?.cover ?? "";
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
          setError(messageOf(e, "Could not upload the photo."));
          setUnsavedPhoto({ photo, over });
          return;
        }
      }
      const saved = await shown.save({ cover }, photo ? "Could not save the cover photo." : "Could not remove the cover photo.");
      if (!saved && photo) setUnsavedPhoto({ photo, over });
    } finally {
      setCoverBusy(false);
    }
  }

  /** Saves the photo that failed, asking first if the gig's cover is no longer the one it was picked to replace. */
  function tryCoverAgain() {
    if (!unsavedPhoto || !confirmReplace("The cover photo", unsavedPhoto.over, gig?.cover ?? "")) return;
    void changeCover(unsavedPhoto.photo);
  }

  function startEditDetails() {
    if (!gig) return;
    setName(gig.name);
    setDate(gig.date);
    setTimePlace(timePlaceOf(gig));
    setError("");
    setEditingDetails(true);
  }

  function cancelDetails() {
    setEditingDetails(false);
    finishCancel();
  }

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!gig || shown.saving) return;
    if (!name.trim() || !date) {
      setError("Enter a name and a date.");
      return;
    }
    setError("");
    // The form stays open, with what was typed, until the save went through.
    if (await shown.save({ name: name.trim(), date, ...timePlace }, "Could not save the gig.")) setEditingDetails(false);
  }

  /** Reload after a conflict: the bandmate's gig replaces the form too. */
  function reload() {
    shown.reload();
    setError("");
    setEditingDetails(false);
    // Their setlist replaces the one being edited.
    setDraft(null);
    refreshSongs();
  }

  async function removeGig() {
    if (!gig || !window.confirm(`Delete "${gig.name}"? This cannot be undone.`)) return;
    const left = () => !here.current || openId.current !== gig.id;
    try {
      await api.deleteGig(gig.id);
      if (left()) return;
      allowNavigation();
      navigate(backTo);
    } catch (e) {
      if (!left()) setError(messageOf(e, "Could not delete the gig."));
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
          <GigTimePlaceFields value={timePlace} onChange={setTimePlace} />
          <div className="row">
            <button type="button" className="btn" disabled={shown.saving} onClick={cancelDetails}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={shown.saving}>Save</button>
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
            <GigTimePlaceLine gig={gig} />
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
          <button
            type="button"
            className="btn small quiet"
            aria-label="Cancel setlist changes"
            disabled={shown.saving}
            onClick={cancelEditing}
          >
            Cancel
          </button>
        )}
        <h2>{editing ? "Edit setlist" : "Setlist"}</h2>
        {editing ? (
          <button
            type="button"
            className="btn small primary"
            aria-label="Save setlist"
            disabled={shown.saving}
            onClick={() => void saveSetlist()}
          >
            Save
          </button>
        ) : (
          // Off during an import: its save would put the songs taken out here back, or be refused for being older.
          <button type="button" className="btn small" disabled={importBusy} onClick={startEditing}>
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
            disabled={importBusy || shown.saving}
          />
          <div className="row">
            <button type="button" className="btn" disabled={importBusy || shown.saving} onClick={cancelImport}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={importBusy || shown.saving || ticked.length === 0}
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
      {/* No Reload during an import: its songs would be added to the setlist it started from, and saved over theirs.
          Nor while a cover photo uploads: it would then be saved over theirs. */}
      <SaveNotice error={shown.error} conflict={shown.conflict} onReload={reload} busy={importBusy || coverBusy} />
      {error && <p role="alert" className="error">{error}</p>}
      {unsavedPhoto && (
        <p className="row">
          <span className="muted">Your new cover photo isn't saved.</span>
          <button
            type="button"
            className="btn"
            disabled={coverBusy || shown.saving}
            onClick={tryCoverAgain}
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
          busy={shown.saving}
          onChange={setDraft}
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
                    <Link className="list-row setlist-row" to={songPath(s.id, gig.id)}>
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
              busy={coverBusy || shown.saving}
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
