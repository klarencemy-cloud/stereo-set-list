import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useList } from "../listCache";
import { downloadFileName, loadTrackUrl, titleFromFileName, uploadTrack } from "../upload";
import type { Track } from "../../shared/types";
import { DownloadIcon, MoreIcon, PlayIcon, UploadIcon } from "../components/Icons";

export default function TracksPage() {
  const { list: tracks, setList: setTracks, error: loadError, reload } = useList("tracks");
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  const [loadingId, setLoadingId] = useState("");
  const [openingId, setOpeningId] = useState("");
  const [renamingId, setRenamingId] = useState("");
  const [draft, setDraft] = useState("");
  // The upload form opens from Upload mp3; it stays open while an upload runs or has failed.
  const [showUpload, setShowUpload] = useState(false);
  // The track whose More menu (Rename, Delete) is open.
  const [menuId, setMenuId] = useState("");
  const navigate = useNavigate();
  const urlRef = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The title we filled in from a file name; only that (or an empty title) may be replaced by a later pick.
  const autoTitle = useRef("");

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const stopPlaying = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPlaying(null);
  };

  const onUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim() || uploading) return;
    setUploadError("");
    setUploading(true);
    setProgress(0);
    try {
      await uploadTrack(file, title.trim(), setProgress);
      setTitle("");
      setFile(null);
      autoTitle.current = "";
      if (fileInput.current) fileInput.current.value = "";
      await reload();
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const onPlay = async (t: Track) => {
    setError("");
    setLoadingId(t.id);
    try {
      const url = await loadTrackUrl(t);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setPlaying({ id: t.id, url });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingId("");
    }
  };

  const onDownload = async (t: Track) => {
    setError("");
    setLoadingId(t.id);
    try {
      const url = await loadTrackUrl(t);
      const a = document.createElement("a");
      a.href = url;
      a.download = downloadFileName(t.title);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingId("");
    }
  };

  const onRename = async (t: Track) => {
    if (!draft.trim()) {
      setError("Enter a title.");
      return;
    }
    setError("");
    try {
      const updated = await api.updateTrack(t.id, draft.trim());
      setTracks((list) => (list ?? []).map((x) => (x.id === t.id ? { ...x, title: updated.title } : x)));
      setRenamingId("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // Tracks uploaded before songs were linked get their song page the first time they are opened.
  const onOpen = async (t: Track) => {
    setError("");
    setOpeningId(t.id);
    try {
      const song = await api.linkTrackSong(t.id);
      navigate(`/songs/${song.id}`);
    } catch (err) {
      setError((err as Error).message);
      setOpeningId("");
    }
  };

  const onDelete = async (t: Track) => {
    if (!window.confirm(`Delete "${t.title}"? This also deletes its song page, lyrics and chords.`)) return;
    try {
      await api.deleteTrack(t.id);
      if (playing?.id === t.id) stopPlaying();
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // What went wrong with the last action here, else why the list couldn't be loaded.
  const shownError = error || loadError;

  const playingTrack = playing ? (tracks ?? []).find((t) => t.id === playing.id) : undefined;
  const uploadOpen = showUpload || uploading || uploadError !== "";

  return (
    <main className={playing ? "page tracks-page has-player" : "page tracks-page"}>
      <div className="row">
        <h1>Original Songs</h1>
        <button
          type="button"
          className="btn primary"
          aria-expanded={uploadOpen}
          aria-controls="upload-form"
          disabled={uploading}
          onClick={() => setShowUpload((v) => !(v || uploadError !== ""))}
        >
          <UploadIcon size={18} />
          Upload mp3
        </button>
      </div>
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
          {uploadError && <p className="error" role="alert">{uploadError}</p>}
          <button className="btn primary" type="submit" disabled={uploading || !file || !title.trim()}>
            {uploading ? "Uploading…" : uploadError ? "Retry upload" : "Upload"}
          </button>
        </form>
      )}

      {shownError && <p className="error" role="alert">{shownError}</p>}
      {tracks === null && !shownError && <p className="muted">Loading…</p>}
      {tracks !== null && tracks.length === 0 && <p className="muted">No songs yet. Upload the first one.</p>}
      <ul className="track-list">
        {(tracks ?? []).map((t) => (
          <li key={t.id} className={playing?.id === t.id ? "track-card card playing" : "track-card card"}>
            <button
              type="button"
              className="track-play"
              onClick={() => onPlay(t)}
              disabled={loadingId === t.id}
              aria-label={`Play ${t.title}`}
            >
              {loadingId === t.id ? <span className="track-loading">Loading…</span> : <PlayIcon size={18} />}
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
                <button type="submit" className="btn primary">Save</button>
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
              onClick={(e) => (e.target as Element).closest("button") && setMenuId("")}
            >
              {renamingId !== t.id && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => { setDraft(t.title); setError(""); setRenamingId(t.id); }}
                  aria-label={`Rename ${t.title}`}
                >
                  Rename
                </button>
              )}
              <button type="button" className="btn small danger" onClick={() => onDelete(t)} aria-label={`Delete ${t.title}`}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {playing && (
        <section className="docked-player" role="region" aria-label="Now playing">
          <strong className="docked-title">{playingTrack?.title ?? ""}</strong>
          <audio controls autoPlay src={playing.url} />
        </section>
      )}
    </main>
  );
}
