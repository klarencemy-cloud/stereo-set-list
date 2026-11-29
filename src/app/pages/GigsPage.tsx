import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { formatGigDate, todayISO } from "../formatDate";
import { splitGigs } from "../gigList";
import { loadList, useList } from "../listCache";
import PlaylistImport from "../components/PlaylistImport";
import { CoverButtons, GigCover, gigCoverSrc } from "../components/GigCover";
import type { PlaylistTrack } from "../../shared/playlist";
import type { Gig, GigInput, SongSummary } from "../../shared/types";

export default function GigsPage() {
  const navigate = useNavigate();
  const { list: gigs, error } = useList("gigs");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  // The optional playlist: null until "Import Playlist" is opened.
  const [allSongs, setAllSongs] = useState<SongSummary[] | null>(null);
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [ticked, setTicked] = useState<PlaylistTrack[]>([]);
  // The gig cover photo: a photo added here wins over the loaded playlist's cover.
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [playlistCover, setPlaylistCover] = useState("");
  const [coverError, setCoverError] = useState("");
  const shownCover = photo?.url || (showPlaylist ? playlistCover : "");

  // The preview of an added photo is freed once it is replaced, removed or the page closes.
  useEffect(() => (photo ? () => URL.revokeObjectURL(photo.url) : undefined), [photo]);

  function openPlaylist() {
    setShowPlaylist(true);
    if (allSongs === null) {
      setAllSongs([]);
      loadList("songs").then(setAllSongs, () => {
        // Only the "in Songs" markers need it; the import itself still works and reuses songs.
      });
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!name.trim() || !date) {
      setFormError("Enter a name and a date.");
      return;
    }
    if (date < todayISO()) {
      setFormError("The date can't be in the past.");
      return;
    }
    setFormError("");
    setSaving(true);
    try {
      const tracks = showPlaylist ? ticked : [];
      // Reuses songs that already exist, so trying again after a failed save makes no copies.
      const songs = tracks.length > 0 ? await api.importSongs(tracks) : [];
      const setlist = songs.map((s) => ({ type: "song" as const, songId: s.id }));
      const input: GigInput = { name: name.trim(), date, setlist };
      // Uploaded on every try: the server throws away the photo of a save that failed.
      if (photo) input.cover = await api.uploadCover(photo.blob);
      // The server uses it only when no photo was added.
      if (showPlaylist && playlistCover) input.spotifyCover = playlistCover;
      const gig = await api.createGig(input);
      navigate(`/gigs/${gig.id}`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create the gig.");
      setSaving(false);
    }
  }

  const sections = splitGigs(gigs ?? [], todayISO());

  return (
    <main className="page">
      <div className="row">
        <h1>Gigs</h1>
        {!creating && (
          <button type="button" className="btn primary" onClick={() => setCreating(true)}>New gig</button>
        )}
      </div>
      {creating && (
        <form onSubmit={create} noValidate>
          <div className="gig-head">
            <GigCover src={shownCover} size={120} />
            <CoverButtons
              hasPhoto={!!photo}
              busy={saving}
              onPicked={(blob) => setPhoto({ blob, url: URL.createObjectURL(blob) })}
              onRemove={() => setPhoto(null)}
              onError={setCoverError}
            />
          </div>
          {coverError && <p className="error" role="alert">{coverError}</p>}
          <label className="field">
            Name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            Date
            <input className="input" type="date" min={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {showPlaylist ? (
            <PlaylistImport songs={allSongs ?? []} onTicked={setTicked} onCover={setPlaylistCover} disabled={saving} />
          ) : (
            <button type="button" className="btn" onClick={openPlaylist}>Import Playlist</button>
          )}
          {formError && <p className="error" role="alert">{formError}</p>}
          <div className="row">
            <button type="button" className="btn" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" className="btn primary" disabled={saving}>Create gig</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {gigs === null && !error && <p className="muted">Loading...</p>}
      {gigs !== null && gigs.length === 0 && <p className="muted">No gigs yet. Add the first one.</p>}
      {gigs !== null && gigs.length > 0 && (
        <>
          <section aria-labelledby="gigs-upcoming">
            <h2 id="gigs-upcoming">Upcoming</h2>
            {sections.upcoming.length === 0 ? (
              <p className="muted">No upcoming gigs.</p>
            ) : (
              <GigRows gigs={sections.upcoming} />
            )}
          </section>
          {sections.past.length > 0 && (
            <section aria-labelledby="gigs-past">
              <h2 id="gigs-past">Past</h2>
              <GigRows gigs={sections.past} />
            </section>
          )}
        </>
      )}
    </main>
  );
}

function GigRows({ gigs }: { gigs: Gig[] }) {
  return (
    <ul className="list">
      {gigs.map((g) => (
        <li key={g.id}>
          <Link className="list-row" to={`/gigs/${g.id}`}>
            <GigCover src={gigCoverSrc(g)} size={72} />
            <span className="grow">
              <strong>{g.name}</strong>
              <span className="muted block">{formatGigDate(g.date)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
