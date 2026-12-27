import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { formatGigDate, todayISO } from "../formatDate";
import { splitGigs } from "../gigList";
import { loadList, useList } from "../listCache";
import { failureOf } from "../noSignal";
import { useHere } from "../components/useHere";
import { usePageTitle } from "../components/usePageTitle";
import PlaylistImport from "../components/PlaylistImport";
import { GigsSkeleton } from "../components/Skeleton";
import { CoverButtons, GigCover, gigCoverSrc } from "../components/GigCover";
import { GigTimePlaceFields, GigTimePlaceLine } from "../components/GigTimePlace";
import { NO_TIME_PLACE } from "../timePlace";
import { usePickedPhoto } from "../components/usePickedPhoto";
import { gigSongIds, songCountText } from "../components/gigSongs";
import { stageEntry } from "../components/songInGig";
import { ChevronRightIcon, MonitorIcon, PlusIcon } from "../components/Icons";
import type { PlaylistTrack } from "../../shared/playlist";
import { songsOver } from "../../shared/setlist";
import type { Gig, GigInput, SetlistItem, SongSummary } from "../../shared/types";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

/** What the ticked songs have to fit in: a new gig has nothing in its setlist yet. */
const EMPTY_SETLIST: SetlistItem[] = [];

export default function GigsPage() {
  usePageTitle("Gigs");
  const navigate = useNavigate();
  const here = useHere();
  const { list: gigs, error } = useList("gigs");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [timePlace, setTimePlace] = useState(NO_TIME_PLACE);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  // The optional playlist: null until "Import Playlist" is opened.
  const [allSongs, setAllSongs] = useState<SongSummary[] | null>(null);
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [ticked, setTicked] = useState<PlaylistTrack[]>([]);
  // The gig cover photo: a photo added here wins over the loaded playlist's cover.
  const { photo, pick, remove, reading, setReading } = usePickedPhoto();
  const [playlistCover, setPlaylistCover] = useState("");
  const [coverError, setCoverError] = useState("");
  const [showPast, setShowPast] = useState(false);
  const tooManyTicked = showPlaylist && songsOver(ticked.length, EMPTY_SETLIST) > 0;
  const shownCover = photo?.url || (showPlaylist ? playlistCover : "");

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
    if (saving || reading || tooManyTicked) return;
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
      const input: GigInput = { name: name.trim(), date, ...timePlace, setlist };
      // Uploaded on every try: the server throws away the photo of a save that failed.
      if (photo) input.cover = await api.uploadCover(photo.blob);
      // The server uses it only when no photo was added.
      if (showPlaylist && playlistCover) input.spotifyCover = playlistCover;
      const gig = await api.createGig(input);
      if (here.current) navigate(`/gigs/${gig.id}`);
    } catch (err) {
      setFormError(failureOf(err, "create a gig"));
      setSaving(false);
    }
  }

  const today = todayISO();
  const sections = splitGigs(gigs ?? [], today);
  const [next, ...later] = sections.upcoming;
  const loading = gigs === null && !error;

  return (
    <main className="page gigs-page">
      <div className="row">
        <h1>Gigs</h1>
        {!creating && (
          <button type="button" className={next || loading ? "btn" : "btn primary"} onClick={() => setCreating(true)}>
            <PlusIcon size={18} />
            New gig
          </button>
        )}
      </div>
      <OfflineNote loaded={!error} />
      {creating && (
        <form onSubmit={create} noValidate>
          <div className="gig-head">
            <GigCover src={shownCover} size={120} />
            <CoverButtons
              hasPhoto={!!photo}
              busy={saving || reading}
              onPicked={pick}
              onRemove={remove}
              onReading={setReading}
              onError={setCoverError}
            />
          </div>
          <Note kind="bad">{coverError}</Note>
          <label className="field">
            Name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            Date
            <input className="input" type="date" min={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <GigTimePlaceFields value={timePlace} onChange={setTimePlace} />
          {showPlaylist ? (
            <PlaylistImport songs={allSongs ?? []} setlist={EMPTY_SETLIST} onTicked={setTicked} onCover={setPlaylistCover} disabled={saving} />
          ) : (
            <button type="button" className="btn" onClick={openPlaylist}>Import Playlist</button>
          )}
          <Note kind="bad">{formError}</Note>
          <div className="row">
            <button type="button" className="btn" disabled={saving} onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" className="btn primary" disabled={saving || reading || tooManyTicked}>Create gig</button>
          </div>
        </form>
      )}
      <Note kind="bad">{error}</Note>
      {gigs === null && !error && <GigsSkeleton />}
      {gigs !== null && gigs.length === 0 && <p className="muted">No gigs yet. Add the first one.</p>}
      {gigs !== null && gigs.length > 0 && (
        <>
          {next && (
            <section className="gigs-section" aria-labelledby="gigs-next">
              <h2 id="gigs-next" className="section-label">Next up</h2>
              <NextGigCard gig={next} today={today} primary={!creating} />
            </section>
          )}
          {(!next || later.length > 0) && (
            <section className="gigs-section" aria-labelledby="gigs-upcoming">
              <h2 id="gigs-upcoming" className="section-label">Upcoming</h2>
              {next ? <GigRows gigs={later} /> : <p className="muted">No upcoming gigs.</p>}
            </section>
          )}
          {sections.past.length > 0 && (
            <>
              <button
                type="button"
                className="btn show-past"
                aria-expanded={showPast}
                aria-controls="gigs-past-section"
                onClick={() => setShowPast((v) => !v)}
              >
                {showPast ? "Hide past gigs" : "Show past gigs"}
              </button>
              {showPast && (
                <section id="gigs-past-section" className="gigs-section" aria-labelledby="gigs-past">
                  <h2 id="gigs-past" className="section-label">Past</h2>
                  <GigRows gigs={sections.past} />
                </section>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}

const songCount = (gig: Gig) => songCountText(gigSongIds(gig).length);

/** "Today", "Tomorrow" or "In N days", from two "YYYY-MM-DD" dates (whole calendar days, any timezone). */
function whenLabel(date: string, today: string): string {
  const day = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const days = Math.round((day(date) - day(today)) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** `primary` unless the page's main action is somewhere else. */
function NextGigCard({ gig, today, primary }: { gig: Gig; today: string; primary: boolean }) {
  const stage = stageEntry(gig);
  return (
    <article className="card next-gig">
      <Link className="next-gig-main" to={`/gigs/${gig.id}`}>
        <GigCover key={gig.id} src={gigCoverSrc(gig)} size={140} wide />
        <span className="next-gig-text">
          <span className="badge">{whenLabel(gig.date, today)}</span>
          <h3>{gig.name}</h3>
          <span className="muted">{formatGigDate(gig.date)} · {songCount(gig)}</span>
          <GigTimePlaceLine gig={gig} />
        </span>
      </Link>
      <div className="next-gig-actions">
        <Link className={primary ? "btn primary" : "btn"} to={`/gigs/${gig.id}`}>Open setlist</Link>
        {stage && (
          <Link className="btn" to={stage.to} state={stage.state}>
            <MonitorIcon size={18} />
            Stage mode
          </Link>
        )}
      </div>
    </article>
  );
}

function GigRows({ gigs }: { gigs: Gig[] }) {
  return (
    <ul className="list">
      {gigs.map((g) => (
        <li key={g.id}>
          <Link className="list-row" to={`/gigs/${g.id}`}>
            <GigCover src={gigCoverSrc(g)} size={56} />
            <span className="grow">
              <strong>{g.name}</strong>
              <span className="muted block">{formatGigDate(g.date)} · {songCount(g)}</span>
              <GigTimePlaceLine gig={g} />
            </span>
            <ChevronRightIcon />
          </Link>
        </li>
      ))}
    </ul>
  );
}
