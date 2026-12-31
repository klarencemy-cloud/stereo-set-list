import { useEffect, useRef, useState } from "react";
import type { FormEvent, MouseEvent, ReactNode, RefObject } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api, messageOf } from "../api";
import { isOlder } from "../cache";
import { cameFromCalendar } from "../calendarPlace";
import { pressUnless } from "../off";
import { LEAVE, THROW_AWAY_DETAILS, THROW_AWAY_PRINT, THROW_AWAY_SETLIST, askToDelete, replaceAfterAsking } from "../questions";
import { randomId } from "../device";
import { formatGigDate } from "../formatDate";
import { PHONE_LAYOUT } from "../media";
import { giveFocus, leavePanel } from "../keepFocus";
import { NO_DETAILS, detailsOf, sameDetails, wrongDetails } from "../gigForm";
import SetlistEditor from "../components/SetlistEditor";
import NoSongsYet from "../components/NoSongsYet";
import { songsToAdd, tickedAmong, useTicks } from "../components/AddSongsPicker";
import PlaylistImport from "../components/PlaylistImport";
import { CoverButtons, GigCover, gigCoverSrc } from "../components/GigCover";
import GigFields from "../components/GigFields";
import { GigTimePlaceLine } from "../components/GigTimePlace";
import { GigSkeleton } from "../components/Skeleton";
import SaveBar from "../components/SaveBar";
import SaveNotice from "../components/SaveNotice";
import { useLastSaid } from "../components/useLastSaid";
import { PrintLyricsSheet } from "../components/PrintLyrics";
import DeleteButton, { DELETING } from "../components/DeleteButton";
import { useUnderway } from "../components/useUnderway";
import { usePrintEditor } from "../components/usePrintEditor";
import { loadGigAndSongs, loadSong, peekGig, peekGigAndSongs, rememberGig } from "../songCache";
import { peekList, refreshList } from "../listCache";
import { setlistOf, songIdsOf, songsOver } from "../../shared/setlist";
import { useMedia } from "../components/useMedia";
import { usePanelFocus } from "../components/usePanelFocus";
import { usePageTitle } from "../components/usePageTitle";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useQuestion } from "../components/useQuestion";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import { useShownRecord } from "../components/useShownRecord";
import { useOtherHq } from "../components/useOtherHq";
import type { PlaylistTrack } from "../../shared/playlist";
import { toSongSummary } from "../../shared/song";
import type { Gig, GigInput, SetlistItem, Song, SongSummary } from "../../shared/types";
import KeyChip from "../components/KeyChip";
import { useSaveForOffline } from "../components/useSaveForOffline";
import BottomSheet from "../components/BottomSheet";
import StageSavePanel from "../components/StageSavePanel";
import { songCountText } from "../components/gigSongs";
import { songPath, stageEntry } from "../components/songInGig";
import {
  BoltIcon,
  ChevronLeftIcon,
  CloseIcon,
  DownloadIcon,
  ImageIcon,
  ListIcon,
  MonitorIcon,
  MoreIcon,
  NoteIcon,
  PencilIcon,
  PrintIcon,
  TrashIcon,
} from "../components/Icons";
import Ring from "../components/Ring";
import Note, { Said } from "../components/Note";
import OfflineNote from "../components/OfflineNote";
import OfflineReport from "../components/OfflineReport";
import { useIntoSight } from "../components/useIntoSight";

/** Around a message, for the page to move to each time there is one. */
function IntoSight({ message, times, children }: { message: unknown; times?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useIntoSight([message], times, [box]);
  return <div ref={box}>{children}</div>;
}

/**
 * Finds `part` to give it the focus, once the page has moved to it, unless it is in sight already. For what closes: that
 * can happen by itself, and then the page may only move if the focus was lost.
 */
const inSight = (part: RefObject<HTMLElement>) => () => {
  part.current?.scrollIntoView?.({ block: "nearest" });
  return part.current;
};

const NO_PROBLEM = { error: "", times: 0 };

export default function GigPage() {
  const { id = "" } = useParams();
  const [songs, setSongs] = useState<SongSummary[]>(() => peekList("songs") ?? []);
  // Importing, uploading or deleting. Load and save errors (and any conflict) are shown's own.
  const [{ error, times: errors }, setProblem] = useState(NO_PROBLEM);
  const setError = (said: string) => setProblem(({ times }) => ({ error: said, times: times + 1 }));
  /** A box of the details left blank. */
  const [blank, setBlankProblem] = useState(NO_PROBLEM);
  const setBlank = (said: string) => setBlankProblem(({ times }) => ({ error: said, times: times + 1 }));
  const [editing, setEditing] = useState(false);
  // While editing the setlist: the changes not saved yet (null = none, the editor shows the gig's setlist).
  const [draft, setDraft] = useState<SetlistItem[] | null>(null);
  /** Save setlist was answered "Save without adding", and nothing is sent yet. */
  const [saveWanted, setSaveWanted] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [details, setDetails] = useState(NO_DETAILS);
  const [importing, setImporting] = useState(false);
  /** Names this opening of Import Playlist to the server, the same with every try. */
  const importId = useRef("");
  const [importBusy, setImportBusy] = useState(false);
  const [coverChange, setCoverChange] = useState<"" | "saving" | "removing">("");
  const coverBusy = coverChange !== "";
  /** The photo uploaded last, until it is in sight, can't be shown or is to be changed again. */
  const [coverToCome, setCoverToCome] = useState("");
  const deleting = useUnderway();
  const question = useQuestion(id);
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
    held: editing || editingDetails || importBusy || coverBusy || question.open,
    loadFailed: "Could not load this gig.",
    elsewhere: useOtherHq("gigs"),
  });
  const gig = shown.record;
  usePageTitle(gig?.name);
  const offline = useSaveForOffline(gig?.id ?? null);
  const [ticked, setTicked] = useState<PlaylistTrack[]>([]);
  /** What Add songs has ticked, while the setlist is edited. */
  const songTicks = useTicks();
  const [playlistCover, setPlaylistCover] = useState("");
  // The change to the cover photo that failed: the picked photo, null for Remove photo, and the gig's cover it was made over.
  const [unsavedCover, setUnsavedCover] = useState<{ photo: Blob | null; over: string } | null>(null);
  /** For Try again. Once a bandmate removed or changed the photo, there is nothing left to remove. */
  const coverToRetry = unsavedCover && (unsavedCover.photo || unsavedCover.over === shown.record?.cover) ? unsavedCover : null;
  /** The gig whose setlist or details are being saved: not its cover photo. */
  const [savingEditsOf, setSavingEditsOf] = useState("");
  // Each is said beside what didn't save.
  const { details: detailsFailed, cover } = shown.failures;
  const coverFailed = cover?.conflict || coverToRetry ? cover : undefined;
  // A bandmate's change that the details met is said here when their form doesn't: it is closed, or says that a box is
  // blank. It goes before the setlist's own failure, as it has Reload.
  const saidInForm = editingDetails && !(blank.error && detailsFailed?.conflict);
  // A bandmate's change can wait from Edit details after that form is gone, and the setlist then fail for another reason.
  const theirsWaiting = saidInForm ? undefined : detailsFailed;
  const setlistFailed = useLastSaid(shown.failures.setlist, editing && shown.saving && !shown.failures.setlist);
  const notSaved = [theirsWaiting, setlistFailed].filter((failure) => failure !== undefined);
  const saveSaid = useRef<HTMLDivElement>(null);
  // When the setlist didn't save, that is said beside its Save, in sight already: moving to it would make the page jump.
  useIntoSight([!editing && notSaved[0]?.error], Math.max(0, ...notSaved.map((failure) => failure.times)), [saveSaid]);
  /** The gig whose lyrics are to be printed, while the sheet asks how. */
  const [lyricsOf, setLyricsOf] = useState("");
  const printing = usePrintEditor(id, question);
  // The More menu (a bottom sheet on phones; always showing as a side column on wide screens).
  const [menuOpen, setMenuOpen] = useState(false);
  const [stagePdfOpen, setStagePdfOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  usePanelFocus(menuRef, menuOpen, () => setMenuOpen(false));
  // A phone turned with More open can be wide enough for the column: no menu then, which would hold the keyboard in it.
  const phone = useMedia(PHONE_LAYOUT);
  // While the setlist is edited, Add songs has the side and the menu is a sheet on a computer too.
  const besideSetlist = !phone && !editing;
  const moreButton = useRef<HTMLButtonElement>(null);
  /** Whether the column was the open menu before the phone was turned. */
  const wasMenu = useRef(false);
  useEffect(() => {
    // Turned back, the column is hidden, with what had the focus in it.
    if (!besideSetlist && wasMenu.current) leavePanel(menuRef.current, moreButton.current);
    wasMenu.current = besideSetlist && menuOpen;
    if (!wasMenu.current) return;
    giveFocus(menuRef.current);
    setMenuOpen(false);
  }, [besideSetlist]);
  /** What the menu's last action opens on the page: that gets the focus, instead of More as the menu closes. */
  const opens = useRef<RefObject<HTMLElement> | null>(null);
  useEffect(() => {
    if (menuOpen || !opens.current) return;
    giveFocus(opens.current.current);
    opens.current = null;
  }, [menuOpen]);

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
  const detailsChanged = editingDetails && gig !== null && !sameDetails(details, detailsOf(gig));
  // The editor works on a draft: nothing is saved until Save setlist, and Cancel throws the draft away.
  const editorItems = draft ?? setlist;
  const byId = new Map(songs.map((s) => [s.id, s]));
  /** Songs ticked in Add songs and not added: no part of the draft yet, and as easily lost. */
  const tickedLeft = editing ? tickedAmong(songTicks[0].picked, songsToAdd(byId, editorItems)).length : 0;
  // A save shows its change at once, so nothing seems changed until it fails.
  const editsUnsaved = setlistChanged || detailsChanged || tickedLeft > 0 || savingEditsOf === id;
  const { leaveAnyway } = useUnsavedChanges(
    editsUnsaved || printing.changed,
    question.ask,
    editsUnsaved ? LEAVE : THROW_AWAY_PRINT,
  );
  const setlistHeading = useRef<HTMLHeadingElement>(null);
  useFocusOnceGone(editing, setlistHeading);
  useFocusOnceGone(!editing, setlistHeading);
  useFocusOnceGone(coverToRetry !== null, setlistHeading);
  const gigHeading = useRef<HTMLHeadingElement>(null);
  // Safari doesn't focus what is pressed, so the focus isn't always lost: what opens comes into sight without that.
  useIntoSight([editingDetails], undefined, [gigHeading]);
  useFocusOnceGone(!editingDetails, gigHeading);
  // While the setlist is edited the gig's card isn't there, and the setlist's heading is the page's.
  useFocusOnceGone(editingDetails, inSight(editing ? setlistHeading : gigHeading));
  const importPanel = useRef<HTMLElement>(null);
  useIntoSight([importing], undefined, [importPanel]);
  useFocusOnceGone(!importing, importPanel);
  useFocusOnceGone(importing, inSight(setlistHeading));

  const fromCalendar = cameFromCalendar(useLocation().state);
  const backTo = fromCalendar ? "/calendar" : "/";
  const backLink = (
    <Link className="back-link" to={backTo}>
      <ChevronLeftIcon />
      {fromCalendar ? "Calendar" : "All gigs"}
    </Link>
  );

  // The answer may come while another save of the gig runs, a cover photo's say: it is saved once that one is through.
  useEffect(() => {
    if (!saveWanted || shown.saving) return;
    setSaveWanted(false);
    if (editing) void saveDraft();
  }, [saveWanted, shown.saving]);

  if (!gig) {
    return (
      <main className="page wide-page gig-page">
        <div className="page-bar">{backLink}</div>
        <OfflineNote loaded={!shown.loadError} />
        {shown.loadError ? (
          <div className="gig-notes">
            <h1 className="sr-only">Gig</h1>
            <Note kind="bad">{shown.loadError}</Note>
          </div>
        ) : (
          <GigSkeleton known={peekGig(id)} offline={offline.available} />
        )}
        {question.sheet}
      </main>
    );
  }

  const items = setlist.filter((item) => item.type === "break" || byId.has(item.songId));
  const ids = songIdsOf(items);
  const canAddTicked = ticked.length > 0 && songsOver(ticked.length, setlist) === 0;

  // What heads the page, as the gig's card and, small, over the setlist while that is edited.
  const headCover = (size: number) => (
    <GigCover
      key={gig.id}
      src={gigCoverSrc(gig)}
      size={size}
      onSettled={() => setCoverToCome((toCome) => (toCome === gig.cover ? "" : toCome))}
    />
  );
  const dateAndSongs = (
    <>
      <span>{formatGigDate(gig.date)}</span>
      {" · "}
      <span>{songCountText(ids.length)}</span>
    </>
  );

  function startEditing() {
    songTicks[1]({ query: "", picked: [] });
    setSaveWanted(false);
    setDraft(null);
    setEditing(true);
  }

  /** A bandmate's setlist may have songs this page hasn't loaded yet. */
  function refreshSongs() {
    refreshList("songs").then(setSongs, () => {});
  }

  /**
   * What every Cancel ends with: the message of what it cancels goes, and that of an import, an upload or Delete, and a
   * bandmate's version takes over if there is one. Cancel is off while a save runs: a failure answering after it would
   * bring the message, and the old gig, back. A cover photo's save can have begun while Cancel asked: its failure is
   * still to be said.
   */
  function finishCancel(what: "setlist" | "details") {
    setError("");
    const newest = peekGig(id);
    if (unknownSongs || (gig && newest && isOlder(gig, newest))) refreshSongs();
    shown.dismiss(what);
  }

  function closeEditor() {
    setDraft(null);
    setEditing(false);
    finishCancel("setlist");
  }

  async function saveEdits(patch: Partial<GigInput>, failMessage: string, what: "setlist" | "details"): Promise<boolean> {
    setSavingEditsOf(id);
    try {
      return await shown.save(patch, failMessage, what, true);
    } finally {
      setSavingEditsOf((now) => (now === id ? "" : now));
    }
  }

  /** Saves the edited setlist; the editor (and the draft) stay until the save went through. */
  async function saveSetlist() {
    if (shown.saving) return;
    if (!tickedLeft) return saveDraft();
    const text = tickedLeft === 1 ? "1 ticked song hasn't been added to the setlist." : `${tickedLeft} ticked songs haven't been added to the setlist.`;
    question.ask({ kind: "replace", title: "Save without the ticked songs?", text, yes: "Save without adding", onYes: () => setSaveWanted(true) });
  }

  async function saveDraft() {
    if (!setlistChanged) {
      closeEditor();
      return;
    }
    setError("");
    if (await saveEdits({ setlist: draft! }, "Could not save the setlist.", "setlist")) {
      setDraft(null);
      setEditing(false);
    }
  }

  function cancelEditing() {
    if (!setlistChanged && !tickedLeft) return closeEditor();
    question.ask({ ...THROW_AWAY_SETLIST, onYes: closeEditor });
  }

  function openImport() {
    importId.current = randomId();
    if (menuOpen) opens.current = importPanel;
    setImporting(true);
  }

  function cancelImport() {
    setImporting(false);
    finishCancel("setlist");
  }

  /** Adds the ticked playlist tracks to the end of the setlist; the panel stays open until it saved. */
  async function addFromPlaylist() {
    if (!canAddTicked || importBusy || shown.saving) return;
    setImportBusy(true);
    setError("");
    shown.retry("setlist");
    try {
      let added: Song[];
      try {
        added = await api.importSongs(ticked, importId.current);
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
      // The server uses it only if the gig still has no photo by then.
      const offer = playlistCover ? { spotifyCover: playlistCover } : {};
      if (await shown.save({ setlist: next, ...offer }, "Could not save the setlist.", "setlist")) {
        setImporting(false);
        setTicked([]);
      }
    } finally {
      setImportBusy(false);
    }
  }

  /**
   * Changing the cover photo is a gig save: a bandmate's newer change is a conflict, as for the setlist. A change
   * that didn't save is kept for Try again (also after Reload) until another photo is picked, Remove photo, or
   * the page closes.
   */
  async function changeCover(photo: Blob | null) {
    if (coverBusy || shown.saving) return;
    const over = gig?.cover ?? "";
    setCoverChange(photo ? "saving" : "removing");
    setUnsavedCover(null);
    setCoverToCome("");
    setError("");
    shown.retry("cover");
    try {
      let cover = "";
      if (photo) {
        try {
          // Uploaded again on each try: the server throws away the photo of a save that failed.
          cover = await api.uploadCover(photo);
          setCoverToCome(cover);
        } catch (e) {
          setError(messageOf(e, "Could not upload the photo."));
          setUnsavedCover({ photo, over });
          return;
        }
      }
      const saved = await shown.save({ cover }, photo ? "Could not save the cover photo." : "Could not remove the cover photo.", "cover");
      if (!saved) setUnsavedCover({ photo, over });
    } finally {
      setCoverChange("");
    }
  }

  /** Saves or removes the photo again, asking first if the gig's cover is no longer the one it was picked to replace. */
  function tryCoverAgain() {
    if (!coverToRetry) return;
    const { photo, over } = coverToRetry;
    replaceAfterAsking(question.ask, {
      what: "The cover photo",
      yes: "Replace photo",
      madeOver: over,
      onShow: gig?.cover ?? "",
      onReplace: () => void changeCover(photo),
    });
  }

  function startEditDetails() {
    if (!gig) return;
    setDetails(detailsOf(gig));
    setError("");
    if (menuOpen) opens.current = gigHeading;
    setEditingDetails(true);
  }

  function closeDetails() {
    setEditingDetails(false);
    setBlank("");
    finishCancel("details");
  }

  function cancelDetails() {
    if (!detailsChanged) return closeDetails();
    question.ask({ ...THROW_AWAY_DETAILS, onYes: closeDetails });
  }

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!gig || shown.saving) return;
    const wrong = wrongDetails(details);
    setBlank(wrong);
    if (wrong) return;
    setError("");
    // The form stays open, with what was typed, until the save went through.
    if (await saveEdits({ ...details, name: details.name.trim() }, "Could not save the gig.", "details")) setEditingDetails(false);
  }

  /** Reload after a conflict: the bandmate's gig replaces the form too. */
  function reload() {
    // A ticked song that is in the setlist taken here is added: taken out again, it isn't ticked.
    const theirs = songIdsOf(shown.conflict?.setlist ?? []);
    songTicks[1](({ query, picked }) => ({ query, picked: picked.filter((id) => !theirs.includes(id)) }));
    shown.reload();
    setError("");
    setBlank("");
    setEditingDetails(false);
    // Their setlist replaces the one being edited.
    setDraft(null);
    refreshSongs();
  }

  function askToDeleteGig(g: Gig) {
    askToDelete(question.ask, { name: g.name, text: "This cannot be undone.", yes: "Delete gig", onYes: () => void removeGig(g.id) });
  }

  const removeGig = (gigId: string) =>
    deleting.during(gigId, async () => {
      try {
        await api.deleteGig(gigId);
        if (!shown.stillOpen(gigId)) return;
        leaveAnyway(backTo);
      } catch (e) {
        if (shown.stillOpen(gigId)) setError(messageOf(e, "Could not delete the gig."));
      }
    });

  const stage = stageEntry({ id: gig.id, setlist: items });
  /** Any button in the menu does its job and closes it, unless it is off (picking a photo closes it once it is picked). */
  function closeMenuAfter(e: MouseEvent) {
    if ((e.target as Element).closest('button:not([aria-disabled="true"])')) setMenuOpen(false);
  }

  // No Reload during an import: its songs would be added to the setlist it started from, and saved over theirs.
  // Nor while a cover photo uploads: it would then be saved over theirs. Nor while anything is saved: a failure
  // answering later would bring the old gig back.
  const reloadOff = importBusy || coverBusy || shown.saving;
  // A new one each time, or a screen reader wouldn't say the same words again.
  const saveNotice = notSaved.map((failure) => (
    <SaveNotice key={failure.times} error={failure.error} conflict={failure.conflict} box={saveSaid} onReload={reload} busy={reloadOff} />
  ));

  // The page's one yellow button is what is being done; else Stage mode; else Edit setlist, while there are no songs.
  const busyElsewhere = editingDetails || importing;
  // Off during an import: its save would put the songs taken out here back, or be refused for being older.
  const editSetlist = (
    <button type="button" className={stage || busyElsewhere ? "btn" : "btn primary"} {...pressUnless(importBusy, startEditing)}>
      Edit setlist
    </button>
  );
  const isEmpty = items.length === 0 && !importing;
  /** More, with Delete in it, has closed by then. */
  const deletingHere = !besideSetlist && deleting.has(gig.id);
  // While the details are edited there is no photo to wait for.
  const waitsForCover = coverToCome !== "" && coverToCome === gig.cover && !editingDetails;
  const savingPhoto = coverChange === "saving" || (coverChange === "" && waitsForCover);

  return (
    <main className={editing ? "page wide-page gig-page editing-setlist" : "page wide-page gig-page"}>
      <div className="page-bar">
        {backLink}
        <button
          ref={moreButton}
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
      <OfflineNote />
      {(!editing || editingDetails) && (
      <section className={editingDetails ? undefined : "gig-head deep"}>
        {editingDetails ? (
          <form className="card gig-details" onSubmit={saveDetails} noValidate>
            <h1 ref={gigHeading} tabIndex={-1}>Edit details</h1>
            <GigFields
              value={details}
              onChange={setDetails}
              problem={blank.error ? blank : (detailsFailed ?? NO_PROBLEM)}
              conflict={!blank.error && detailsFailed?.conflict}
              onReload={reload}
              reloadOff={reloadOff}
              save="Save"
              saveOff={shown.saving}
              saving={shown.saving}
              onCancel={cancelDetails}
            />
          </form>
        ) : (
          <>
            {headCover(88)}
            <div className="gig-head-text">
              <h1 ref={gigHeading} tabIndex={-1}>{gig.name}</h1>
              <div className="gig-when">
                <p>{dateAndSongs}</p>
                <GigTimePlaceLine gig={gig} />
              </div>
            </div>
          </>
        )}
        {!editing && (stage || offline.available) && (
          <div className="gig-primary">
            {stage && (
              <Link className={busyElsewhere ? "btn" : "btn primary"} to={stage.to} state={stage.state}>
                <MonitorIcon size={18} />
                Stage mode
              </Link>
            )}
            {offline.available && (
              <button type="button" className="btn" {...pressUnless(offline.saving, offline.save)}>
                <DownloadIcon size={18} />
                {offline.saving ? "Saving…" : "Save for offline"}
              </button>
            )}
          </div>
        )}
        {!editingDetails && <Ring><BoltIcon /></Ring>}
      </section>
      )}
      <div className="gig-notes">
        <IntoSight message={offline.report}>
          <OfflineReport report={offline.report} />
        </IntoSight>
        {!editing && saveNotice}
        <IntoSight message={coverFailed}>
          {coverFailed && <SaveNotice error={coverFailed.error} conflict={coverFailed.conflict} onReload={reload} busy={reloadOff} />}
        </IntoSight>
        {/* On a computer Delete says it. */}
        <IntoSight message={deletingHere}>
          <Said kind="plain">{deletingHere && DELETING}</Said>
        </IntoSight>
        <IntoSight message={error} times={errors}>
          <Note kind="bad">{error}</Note>
        </IntoSight>
        {/* A photo that is removed goes at once. */}
        <IntoSight message={savingPhoto}>
          <Said kind="plain">{savingPhoto && "Saving the photo…"}</Said>
        </IntoSight>
        <IntoSight message={coverToRetry}>
          {coverToRetry && (
            <Note
              action={
                <button type="button" className="btn" {...pressUnless(coverBusy || shown.saving, tryCoverAgain)}>
                  Try again
                </button>
              }
            >
              {coverToRetry.photo ? "Your new cover photo isn't saved." : "The cover photo isn't removed."}
            </Note>
          )}
        </IntoSight>
      </div>
      <section className={editing ? "gig-setlist" : "gig-setlist card"}>
        {editing ? (
          <>
            <SaveBar
              heading={
                editingDetails ? (
                  <h2 ref={setlistHeading} tabIndex={-1}>Edit setlist</h2>
                ) : (
                  <div className="edit-lead">
                    {headCover(phone ? 60 : 72)}
                    <div>
                      <h1 ref={setlistHeading} tabIndex={-1}>Edit setlist</h1>
                      <p className="muted">
                        <span className="edit-lead-name">{gig.name}</span>
                        {dateAndSongs}
                        <GigTimePlaceLine gig={gig} />
                      </p>
                    </div>
                  </div>
                )
              }
              cancel={{ onPress: cancelEditing, label: "Cancel setlist changes", disabled: shown.saving }}
              save={{ onPress: () => void saveSetlist(), label: "Save setlist", disabled: shown.saving, plain: editingDetails }}
            >
              {saveNotice}
            </SaveBar>
            <SetlistEditor items={editorItems} songs={byId} busy={shown.saving} ticks={songTicks} onChange={setDraft} />
          </>
        ) : (
          <div className="setlist-head">
            <h2 ref={setlistHeading} tabIndex={-1}>Setlist</h2>
            {!isEmpty && editSetlist}
          </div>
        )}
        {!editing && importing && (
          <section className="playlist-panel" aria-label="Import Playlist" ref={importPanel} tabIndex={-1}>
            <PlaylistImport
              songs={songs}
              setlist={setlist}
              hasPhoto={!!gig.cover}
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
                className={editingDetails ? "btn" : "btn primary"}
                disabled={importBusy || shown.saving || !canAddTicked}
                onClick={addFromPlaylist}
              >
                {ticked.length === 0 ? "Add songs" : `Add ${ticked.length} ${ticked.length === 1 ? "song" : "songs"}`}
              </button>
            </div>
          </section>
        )}
        {!editing && ids.length === 0 && <NoSongsYet>{isEmpty && editSetlist}</NoSongsYet>}
        {!editing && (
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
                    {/* Read as "1. Title No chords yet Note — Key: A". The key, which shows as a chip, comes last, as at the end of the row. */}
                    <Link className="list-row setlist-row" to={songPath(s.id, gig.id)}>
                      <span className="setlist-num">{`${n}.`}</span>{" "}
                      <span className="setlist-text">
                        <span className="setlist-title">{s.title}</span>
                        {s.hasChords === false && <> <span className="badge missing">No chords yet</span></>}
                        {item.note && <> <span className="setlist-note muted">{item.note}</span></>}
                      </span>
                      <KeyChip song={s} />
                    </Link>
                  </li>
                );
              });
            })()}
          </ul>
        )}
      </section>
      {menuOpen && <div className="sheet-backdrop menu-backdrop" onClick={() => setMenuOpen(false)} />}
      <div
        id="gig-actions"
        ref={menuRef}
        tabIndex={-1}
        className={menuOpen ? "gig-actions bottom-sheet" : "gig-actions"}
        role="group"
        aria-label="More actions"
        onClick={closeMenuAfter}
      >
        {!editingDetails && (
          <section className="action-group">
            <h2>Gig</h2>
            <button type="button" className="action" onClick={startEditDetails}>
              <PencilIcon size={20} />
              Edit details
            </button>
            <CoverButtons
              hasPhoto={!!gig.cover}
              icon={<ImageIcon size={20} />}
              removeIcon={<CloseIcon size={20} />}
              busy={coverBusy || shown.saving}
              onPicked={(photo) => {
                setMenuOpen(false);
                void changeCover(photo);
              }}
              onRemove={() => void changeCover(null)}
              onError={(problem) => {
                setError(problem);
                // It is said on the page, which the menu lies over.
                if (problem) setMenuOpen(false);
              }}
            />
          </section>
        )}
        {!editing && (!importing || ids.length > 0) && (
          <section className="action-group">
            <h2>Setlist</h2>
            {!importing && (
              <button type="button" className="action" onClick={openImport}>
                <ListIcon size={20} />
                Import Playlist
              </button>
            )}
            {ids.length > 0 && (
              <button
                type="button"
                className="action"
                onClick={() =>
                  printing.open(
                    {
                      kind: "floor",
                      file: { kind: "floor", name: gig.name },
                      titles: ids.map((sid) => byId.get(sid)!.title.toUpperCase()),
                    },
                    id,
                  )
                }
              >
                <PrintIcon size={20} />
                Print setlist
              </button>
            )}
            {ids.length > 0 && (
              <button type="button" className="action" onClick={() => setLyricsOf(gig.id)}>
                <NoteIcon size={20} />
                Print lyrics
              </button>
            )}
            {ids.length > 0 && (
              <button type="button" className="action" onClick={() => setStagePdfOpen(true)}>
                <DownloadIcon size={20} />
                Save stage PDF
              </button>
            )}
          </section>
        )}
        <section className="action-group">
          <DeleteButton
            className="action danger"
            icon={<TrashIcon size={20} />}
            label="Delete gig"
            deleting={deleting.has(gig.id)}
            onAsk={() => askToDeleteGig(gig)}
          />
        </section>
        {menuOpen && (
          <button type="button" className="btn menu-cancel">
            Cancel
          </button>
        )}
      </div>
      {stagePdfOpen && ids.length > 0 && (
        // Solid: the PDF's pages are drawn underneath while it is made.
        <BottomSheet title="Stage PDF" className="stage-pdf-sheet" solid onClose={() => setStagePdfOpen(false)}>
          <p className="muted">Every song in the setlist, as stage mode shows it on this phone.</p>
          <StageSavePanel onGigPage hidden={false} gigId={gig.id} songId={ids[0]} title={gig.name} />
        </BottomSheet>
      )}
      {lyricsOf === id && ids.length > 0 && !editing && (
        <PrintLyricsSheet
          // Songs only, in setlist order: breaks and notes don't print.
          songs={() => Promise.all(ids.map((sid) => loadSong(sid)))}
          onLoaded={(loaded, withChords) => {
            setLyricsOf("");
            printing.open({ kind: "lyrics", file: { kind: "gigLyrics", name: gig.name }, withChords, songs: loaded }, id);
          }}
          onClose={() => setLyricsOf("")}
        />
      )}
      {printing.editor}
      {question.sheet}
      {ids.length > 0 && !printing.isOpen && (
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
