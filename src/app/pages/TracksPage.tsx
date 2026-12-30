import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, saysNotFound } from "../api";
import { changeList, useList, withRowIfThere, withoutRow } from "../listCache";
import { PHONE_LAYOUT } from "../media";
import { explain, failureOf } from "../noSignal";
import { askToDelete } from "../questions";
import { downloadTrack, titleFromFileName, uploadTrack } from "../upload";
import type { Track } from "../../shared/types";
import { useHere } from "../components/useHere";
import { useMedia } from "../components/useMedia";
import { usePageSend, type PageSending } from "../components/usePageSend";
import { usePageTitle } from "../components/usePageTitle";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useSend } from "../components/useSend";
import { useUnderway } from "../components/useUnderway";
import { useNowPlaying } from "../components/NowPlaying";
import { useQuestion } from "../components/useQuestion";
import { TracksSkeleton } from "../components/Skeleton";
import { CloseIcon, DiscIcon, DownloadIcon, MoreIcon, NoteIcon, PencilIcon, PlayIcon, TrashIcon, UploadIcon } from "../components/Icons";
import ActionSheet from "../components/ActionSheet";
import BottomSheet from "../components/BottomSheet";
import { ChoiceButton } from "../components/ChoiceLink";
import DeleteButton, { DELETING } from "../components/DeleteButton";
import OfflineNote from "../components/OfflineNote";
import Outcome from "../components/Outcome";
import Ring from "../components/Ring";

type Sheet = { asks: "more" | "rename"; track: Track };

/** The links and buttons of a recording's row, always the same ones in the same order. */
const controlsOf = (row: Element) => [...row.querySelectorAll<HTMLElement>("a, button")];

export default function TracksPage() {
  usePageTitle("Original Songs");
  const { list: tracks, error: loadError, reload } = useList("tracks");
  const openButton = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // A deleted recording takes the buttons of its row along: the focus goes to the same one of the row that takes its place.
  // Before usePageSend, which would give the heading the focus of a sheet that closes with its recording.
  const list = useRef<HTMLUListElement>(null);
  const focused = useRef<{ row: Element; nth: number; control: number }>();
  const noteFocus = (e: React.FocusEvent<HTMLUListElement>) => {
    const row = e.target.closest("li")!;
    focused.current = { row, nth: [...e.currentTarget.children].indexOf(row), control: controlsOf(row).indexOf(e.target) };
  };
  useFocusOnceGone(tracks?.length ?? 0, () => {
    const had = focused.current;
    if (!had || had.row.isConnected) return null;
    const row = [...(list.current?.children ?? [])].slice(0, had.nth + 1).at(-1);
    return row ? controlsOf(row)[had.control] : (picker.current ?? openButton.current);
  });

  const { sending, tell, at, sheet, ask, closeSheet, heading } = usePageSend<"page", Sheet>({
    // A bandmate can delete the recording. More has nothing left to ask then; Rename stays, with what was typed.
    stillAsks: (open) => open.asks !== "more" || !!tracks?.some((t) => t.id === open.track.id),
  });
  const [openingId, setOpeningId] = useState("");
  const downloading = useUnderway();
  const deleting = useUnderway();
  const navigate = useNavigate();
  const here = useHere();
  const player = useNowPlaying();
  const question = useQuestion();

  // On a phone the upload form opens from Upload recording. Used on a wide screen, it is still open once that is a phone's.
  const onPhone = useMedia(PHONE_LAYOUT);
  const [showUpload, setShowUpload] = useState(false);
  const uploadOpen = showUpload || !onPhone;
  // Opening takes Upload recording away, so the focus goes to the file; closing takes the form away, so it goes back.
  useFocusOnceGone(!showUpload, picker);
  useFocusOnceGone(showUpload, openButton);

  /** Resolves whether `work` worked, and says so when it didn't. Not `send`: a slow download would hold up the rest. */
  const attempt = async (toDo: string, work: () => Promise<void>): Promise<boolean> => {
    tell("page", "");
    try {
      await work();
      return true;
    } catch (err) {
      tell("page", failureOf(err, toDo));
      return false;
    }
  };

  const onPlay = (t: Track) => {
    tell("page", "");
    player.play(t);
  };

  const onDownload = (t: Track) =>
    downloading.during(t.id, () => attempt("download a recording", () => downloadTrack(t)));

  // Tracks uploaded before songs were linked get their song page the first time they are opened.
  const onOpen = async (t: Track) => {
    setOpeningId(t.id);
    const opened = await attempt("open a song", async () => {
      const song = await api.linkTrackSong(t.id);
      if (here.current) navigate(`/songs/${song.id}`);
    });
    if (!opened) setOpeningId("");
  };

  const askToDeleteTrack = (t: Track) =>
    askToDelete(question.ask, {
      name: t.title,
      text: "This also deletes its song page, lyrics and chords.",
      yes: "Delete",
      onYes: () => void removeTrack(t),
    });

  const removeTrack = (t: Track) =>
    deleting.during(t.id, () =>
      attempt("delete a song", async () => {
        await api.deleteTrack(t.id);
        if (player.now?.trackId === t.id) player.stop();
        changeList("tracks", (rows) => withoutRow(rows, t.id));
        await reload();
      }),
    );

  const page = at("page");

  return (
    <main className="page wide-page tracks-page">
      <div className="row page-head">
        <h1 ref={heading} tabIndex={-1}>Original Songs</h1>
        {!uploadOpen && (
          <button
            ref={openButton}
            type="button"
            className="btn primary"
            onClick={() => setShowUpload(true)}
          >
            <UploadIcon size={18} />
            Upload recording
          </button>
        )}
      </div>
      <OfflineNote loaded={!loadError} />
      <div className="tracks-columns">
        <UploadForm
          open={uploadOpen}
          picker={picker}
          onUsed={() => setShowUpload(true)}
          onClose={() => setShowUpload(false)}
          onUploaded={(track) => {
            changeList("tracks", (rows) => [track, ...withoutRow(rows, track.id)]);
            void reload();
          }}
        />
        <section aria-label="Band recordings">
          <Outcome sending={{ ...page, error: page.error || loadError }} />
          {tracks === null && !loadError && <TracksSkeleton />}
          {tracks?.length === 0 && (
            <div className="empty">
              <DiscIcon size={44} />
              <p>No songs yet. Upload the first one.</p>
            </div>
          )}
          {!!tracks?.length && (
            <ul className="list" ref={list} onFocus={noteFocus}>
              {tracks.map((t) => {
                const playing = player.now?.trackId === t.id;
                const loading = downloading.has(t.id);
                return (
                  <li key={t.id} className={playing ? "list-row track-card playing" : "list-row track-card"}>
                    <button type="button" className="icon-btn track-play" onClick={() => onPlay(t)} disabled={loading} aria-label={`Play ${t.title}`}>
                      <PlayIcon size={20} />
                    </button>
                    <span className="grow track-title">
                      {t.songId ? (
                        <Link to={`/songs/${t.songId}`}>
                          <span>{t.title}</span>
                        </Link>
                      ) : (
                        <button type="button" aria-label={`Open ${t.title}`} disabled={openingId === t.id} onClick={() => onOpen(t)}>
                          <span>{t.title}</span>
                        </button>
                      )}
                      <span className="track-state">
                        {playing && <small>Now playing</small>}
                        {/* On a computer Delete says it. */}
                        <small role="status">{onPhone && deleting.has(t.id) ? DELETING : loading && "Loading…"}</small>
                      </span>
                    </span>
                    <button type="button" className="icon-btn" onClick={() => onDownload(t)} disabled={loading} aria-label={`Download ${t.title}`}>
                      <DownloadIcon size={20} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn track-more-btn"
                      aria-label={`More for ${t.title}`}
                      aria-haspopup="dialog"
                      onClick={() => ask("page", { asks: "more", track: t })}
                    >
                      <MoreIcon size={20} />
                    </button>
                    <span className="track-changes">
                      <button type="button" className="text-button" aria-label={`Rename ${t.title}`} onClick={() => ask("page", { asks: "rename", track: t })}>
                        Rename
                      </button>
                      <DeleteButton className="text-button danger" label="Delete" what={t.title} deleting={deleting.has(t.id)} onAsk={() => askToDeleteTrack(t)} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      {sheet?.asks === "more" && (
        <BottomSheet title={sheet.track.title} className="track-more" onClose={closeSheet}>
          <div className="choice-list">
            <ChoiceButton icon={<PencilIcon size={20} />} title="Rename" onClick={() => ask("page", { asks: "rename", track: sheet.track })} />
            <ChoiceButton
              icon={<TrashIcon size={20} />}
              title={deleting.has(sheet.track.id) ? DELETING : "Delete"}
              danger
              blocked={deleting.has(sheet.track.id)}
              onClick={() => {
                closeSheet();
                askToDeleteTrack(sheet.track);
              }}
            />
          </div>
        </BottomSheet>
      )}
      {sheet?.asks === "rename" && (
        <RenameSheet
          track={sheet.track}
          sending={sending}
          onRenamed={(updated) => {
            changeList("tracks", (rows) => withRowIfThere(rows, updated));
            player.retitle(updated.id, updated.title);
          }}
          onGone={() => void reload()}
          onClose={closeSheet}
        />
      )}
      {question.sheet}
    </main>
  );
}

function RenameSheet({ track, sending, onRenamed, onGone, onClose }: {
  track: Track;
  sending: PageSending;
  onRenamed: (updated: Track) => void;
  /** A bandmate deleted it: the list is out of date. */
  onGone: () => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(track.title);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.select(), []);

  function save() {
    if (!title.trim()) {
      sending.refuse("Enter a title.");
      box.current?.focus();
      return;
    }
    void sending.send({
      toDo: "rename a song",
      work: async () => onRenamed(await api.updateTrack(track.id, title.trim())),
      explain: (e) => {
        if (!saysNotFound(e)) return undefined;
        onGone();
        return "Someone else deleted this recording.";
      },
      failed: `Could not rename ${track.title}.`,
    });
  }

  return (
    <ActionSheet title="Rename" sending={sending} action={{ label: "Save", onSend: save }} onClose={onClose}>
      <label className="field">
        Title
        <input
          ref={box}
          className="input"
          autoComplete="off"
          data-first-focus
          aria-invalid={(sending.error !== "" && !title.trim()) || undefined}
          value={title}
          onChange={(e) => {
            sending.refuse("");
            setTitle(e.target.value);
          }}
        />
      </label>
    </ActionSheet>
  );
}

/** Keeps what was picked and typed while it is closed. */
function UploadForm({ open, picker, onUsed, onClose, onUploaded }: {
  open: boolean;
  picker: React.RefObject<HTMLInputElement>;
  onUsed: () => void;
  onClose: () => void;
  onUploaded: (track: Track) => void;
}) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const { busy: uploading, send, refuse, ...outcome } = useSend();
  // The title we filled in from a file name; only that (or an empty title) may be replaced by a later pick.
  const autoTitle = useRef("");
  const ready = file !== null && title.trim() !== "";
  const id = useId();

  // Upload makes way for the progress, which takes the focus, and comes back after it: the focus then goes back too,
  // unless it is elsewhere by then.
  const underway = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!uploading) return;
    underway.current?.focus({ preventScroll: true });
    underway.current?.scrollIntoView?.({ block: "nearest" });
  }, [uploading]);
  useFocusOnceGone(uploading, outcome.error ? button : picker);

  if (!open) return null;

  const onUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || uploading) return;
    setProgress(0);
    void send({
      toDo: "upload a recording",
      explain,
      work: async () => {
        const track = await uploadTrack(file, title.trim(), setProgress);
        setTitle("");
        setFile(null);
        autoTitle.current = "";
        if (picker.current) picker.current.value = "";
        onUploaded(track);
      },
    });
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    onUsed();
    refuse("");
    setFile(picked);
    if (title.trim() === "" || title === autoTitle.current) {
      autoTitle.current = titleFromFileName(picked.name);
      setTitle(autoTitle.current);
    }
  };

  return (
    <form
      className="card upload-form"
      aria-labelledby={`${id}-heading`}
      aria-describedby={outcome.error ? `${id}-error` : undefined}
      onSubmit={onUpload}
    >
      <div className="row upload-head">
        <h2 id={`${id}-heading`}>Upload recording</h2>
        {!uploading && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={() => {
              refuse("");
              onClose();
            }}
          >
            <CloseIcon size={20} />
          </button>
        )}
      </div>
      <div className="field">
        <span id={`${id}-file`}>mp3 file (max 25 MB)</span>
        <label className={uploading ? "input file-btn file-box disabled" : "input file-btn file-box"}>
          {file ? <NoteIcon size={20} /> : <UploadIcon size={20} />}
          <span id={`${id}-name`}>{file ? file.name : "Choose file"}</span>
          <input
            ref={picker}
            type="file"
            // Or Chrome says "No file chosen" over the box, which says what was chosen.
            title=""
            accept="audio/mpeg,.mp3"
            aria-labelledby={`${id}-file ${id}-name`}
            disabled={uploading}
            onChange={onPick}
          />
        </label>
      </div>
      <label className="field">
        Title
        <input
          className="input"
          autoComplete="off"
          value={title}
          disabled={uploading}
          onChange={(e) => {
            onUsed();
            setTitle(e.target.value);
          }}
        />
      </label>
      {uploading ? (
        <div ref={underway} className="deep upload-progress" role="group" aria-labelledby={`${id}-underway`} tabIndex={-1}>
          <Ring label="Upload progress" progress={progress}>
            {(percent) => `${percent}%`}
          </Ring>
          <span id={`${id}-underway`}>
            <b>Uploading…</b> <small>{file?.name}</small>
          </span>
        </div>
      ) : (
        <>
          <Outcome sending={outcome} errorId={`${id}-error`} under={button} />
          <button ref={button} className="btn primary big" type="submit" disabled={!ready}>
            {outcome.error ? "Retry upload" : "Upload"}
          </button>
        </>
      )}
    </form>
  );
}
