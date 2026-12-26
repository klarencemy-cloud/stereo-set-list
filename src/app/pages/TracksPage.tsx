import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { changeList, useList, withRowIfThere, withoutRow } from "../listCache";
import { explain, failureOf } from "../noSignal";
import { askToDelete } from "../questions";
import { downloadTrack, titleFromFileName, uploadTrack } from "../upload";
import type { Track } from "../../shared/types";
import { useHere } from "../components/useHere";
import { usePageTitle } from "../components/usePageTitle";
import { useDeleting } from "../components/useDeleting";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useSend } from "../components/useSend";
import { useNowPlaying } from "../components/NowPlaying";
import { useQuestion } from "../components/useQuestion";
import { TracksSkeleton } from "../components/Skeleton";
import { DownloadIcon, MoreIcon, PlayIcon, UploadIcon } from "../components/Icons";
import DeleteButton from "../components/DeleteButton";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

export default function TracksPage() {
  usePageTitle("Original Songs");
  const { list: tracks, error: loadError, reload } = useList("tracks");
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const { busy: uploading, error: uploadError, send } = useSend();
  const [loadingId, setLoadingId] = useState("");
  const [openingId, setOpeningId] = useState("");
  const { deletingCount, isDeleting, whileDeleting } = useDeleting();
  // A deleted song's row takes its buttons along.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnceGone(deletingCount, heading);
  const [renamingId, setRenamingId] = useState("");
  const [draft, setDraft] = useState("");
  // The upload form opens from Upload recording; it stays open while an upload runs or has failed.
  const [showUpload, setShowUpload] = useState(false);
  const [menuId, setMenuId] = useState("");
  const navigate = useNavigate();
  const here = useHere();
  const player = useNowPlaying();
  const question = useQuestion();
  const fileInput = useRef<HTMLInputElement>(null);
  // The title we filled in from a file name; only that (or an empty title) may be replaced by a later pick.
  const autoTitle = useRef("");

  const onUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim() || uploading) return;
    setProgress(0);
    void send({
      toDo: "upload a recording",
      explain,
      work: async () => {
        const track = await uploadTrack(file, title.trim(), setProgress);
        setTitle("");
        setFile(null);
        autoTitle.current = "";
        if (fileInput.current) fileInput.current.value = "";
        changeList("tracks", (rows) => [track, ...withoutRow(rows, track.id)]);
        await reload();
      },
    });
  };

  const onPlay = (t: Track) => {
    setError("");
    player.play(t);
  };

  /** Resolves whether `work` worked, and says so when it didn't. Not `useSend`: a slow download would hold up the rest. */
  const attempt = async (toDo: string, work: () => Promise<void>): Promise<boolean> => {
    setError("");
    try {
      await work();
      return true;
    } catch (err) {
      setError(failureOf(err, toDo));
      return false;
    }
  };

  const onDownload = async (t: Track) => {
    setLoadingId(t.id);
    await attempt("download a recording", () => downloadTrack(t));
    setLoadingId("");
  };

  const onRename = async (t: Track) => {
    if (!draft.trim()) {
      setError("Enter a title.");
      return;
    }
    await attempt("rename a song", async () => {
      const updated = await api.updateTrack(t.id, draft.trim());
      changeList("tracks", (rows) => withRowIfThere(rows, updated));
      player.retitle(t.id, updated.title);
      setRenamingId("");
    });
  };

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
    whileDeleting(t.id, async () => {
      await attempt("delete a song", async () => {
        await api.deleteTrack(t.id);
        if (player.now?.trackId === t.id) player.stop();
        changeList("tracks", (rows) => withoutRow(rows, t.id));
        await reload();
      });
    });

  /** On a phone the row's buttons close as one is pressed: the focus goes to what opened them, not away with them. */
  const closeMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (!menuId || !(e.target as Element).closest("button")) return;
    setMenuId("");
    e.currentTarget.closest("li")?.querySelector<HTMLElement>(".track-more-btn")?.focus({ preventScroll: true });
  };

  const shownError = error || loadError;

  const stateOf = (t: Track) => (
    <>
      <small role="status">{loadingId === t.id && "Loading…"}</small>
      {player.now?.trackId === t.id && <small>Now playing</small>}
    </>
  );

  // A bandmate can delete the recording being renamed.
  const renaming = !!tracks?.some((t) => t.id === renamingId);
  const uploadOpen = showUpload || uploading || uploadError !== "";

  return (
    <main className="page tracks-page">
      <div className="row">
        <h1 ref={heading} tabIndex={-1}>Original Songs</h1>
        <button
          type="button"
          className={uploadOpen || renaming ? "btn" : "btn primary"}
          aria-expanded={uploadOpen}
          aria-controls="upload-form"
          disabled={uploading}
          onClick={() => setShowUpload((v) => !(v || uploadError !== ""))}
        >
          <UploadIcon size={18} />
          Upload recording
        </button>
      </div>
      <OfflineNote loaded={!loadError} />
      {uploadOpen && (
        <form id="upload-form" className="card upload-card" onSubmit={onUpload}>
          <label className="field">
            Title
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={uploading} />
          </label>
          <label className="field">
            mp3 file (max 25 MB)
            <input
              ref={fileInput}
              className="input"
              type="file"
              accept="audio/mpeg,.mp3"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setFile(f);
                if (f && (title.trim() === "" || title === autoTitle.current)) {
                  autoTitle.current = titleFromFileName(f.name);
                  setTitle(autoTitle.current);
                }
              }}
            />
          </label>
          {uploading && <progress className="upload-progress" value={progress} max={1} aria-label="Upload progress" />}
          <Note kind="bad">{uploadError}</Note>
          <button className="btn primary" type="submit" disabled={uploading || !file || !title.trim()}>
            {uploading ? "Uploading…" : uploadError ? "Retry upload" : "Upload"}
          </button>
        </form>
      )}

      <Note kind="bad">{shownError}</Note>
      {tracks === null && !shownError && <TracksSkeleton />}
      {tracks !== null && tracks.length === 0 && <p className="muted">No songs yet. Upload the first one.</p>}
      <ul className="list">
        {(tracks ?? []).map((t) => (
          <li key={t.id} className={player.now?.trackId === t.id ? "list-row track-card playing" : "list-row track-card"}>
            <button
              type="button"
              className="track-play"
              onClick={() => onPlay(t)}
              disabled={loadingId === t.id}
              aria-label={`Play ${t.title}`}
            >
              <PlayIcon size={18} />
            </button>
            {renamingId === t.id ? (
              <form
                className="grow rename-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void onRename(t);
                }}
              >
                <input
                  className="input grow"
                  aria-label={`Title for ${t.title}`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button type="button" className="btn" onClick={() => { setRenamingId(""); setError(""); }}>Cancel</button>
                <button type="submit" className={uploadOpen ? "btn" : "btn primary"}>Save</button>
                {stateOf(t)}
              </form>
            ) : (
              <span className="grow track-title">
                {t.songId ? (
                  <Link className="plain-link" to={`/songs/${t.songId}`}><strong>{t.title}</strong></Link>
                ) : (
                  <button
                    type="button"
                    className="link-button"
                    aria-label={`Open ${t.title}`}
                    disabled={openingId === t.id}
                    onClick={() => onOpen(t)}
                  >
                    <strong>{t.title}</strong>
                  </button>
                )}
                {stateOf(t)}
              </span>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => onDownload(t)}
              disabled={loadingId === t.id}
              aria-label={`Download ${t.title}`}
            >
              <DownloadIcon size={20} />
            </button>
            <button
              type="button"
              className="icon-btn track-more-btn"
              aria-label={`More for ${t.title}`}
              aria-expanded={menuId === t.id}
              aria-controls={`track-menu-${t.id}`}
              onClick={() => setMenuId((m) => (m === t.id ? "" : t.id))}
            >
              <MoreIcon size={20} />
            </button>
            <div
              id={`track-menu-${t.id}`}
              className={menuId === t.id ? "track-menu open" : "track-menu"}
              onClickCapture={closeMenu}
            >
              {renamingId !== t.id && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => { setDraft(t.title); setError(""); setRenamingId(t.id); }}
                  aria-label={`Rename ${t.title}`}
                >
                  Rename
                </button>
              )}
              <DeleteButton className="btn danger" label="Delete" what={t.title} deleting={isDeleting(t.id)} onAsk={() => askToDeleteTrack(t)} />
            </div>
          </li>
        ))}
      </ul>
      {question.sheet}
    </main>
  );
}
