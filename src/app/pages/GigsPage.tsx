import { useRef, useState } from "react";
import type { CSSProperties, FormEvent, RefObject } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { formatGigDate, todayISO } from "../formatDate";
import { splitGigs } from "../gigList";
import { loadList, useList } from "../listCache";
import { touchScreen } from "../media";
import { failureOf } from "../noSignal";
import { useFocusAlong } from "../components/useFocusAlong";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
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
import { BoltIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, MonitorIcon, PlusIcon } from "../components/Icons";
import Ring from "../components/Ring";
import { daysBetween } from "../../shared/calendar";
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
  const noGigs = gigs !== null && gigs.length === 0;
  // Once it is known that there are none, New gig moves into the box that says so.
  const newGigPlace = useFocusAlong<HTMLButtonElement>(noGigs);
  const form = useRef<HTMLFormElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const linkBox = useRef<HTMLInputElement>(null);
  /** Where the focus goes for one of the form's boxes: to the form itself where the box would open the keyboard. */
  const boxOrForm = (box: RefObject<HTMLElement>) => (touchScreen() ? form : box).current;
  // New gig makes way for the form.
  useFocusOnceGone(!creating, () => boxOrForm(nameBox));
  // Import Playlist makes way for the box for the link, which is lower down and can be out of sight.
  useFocusOnceGone(!showPlaylist, () => {
    linkBox.current?.scrollIntoView?.({ block: "nearest" });
    return boxOrForm(linkBox);
  });
  // Cancel, at the form's end, takes the form away: back to New gig, which can be out of sight by then.
  useFocusOnceGone(creating, () => {
    newGigPlace.ref.current?.scrollIntoView?.({ block: "nearest" });
    return newGigPlace.ref.current;
  });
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
  const newGig = !creating && (
    <button
      {...newGigPlace}
      type="button"
      className={next || loading ? "btn" : "btn primary"}
      onClick={() => setCreating(true)}
    >
      <PlusIcon size={18} />
      New gig
    </button>
  );

  return (
    <main className="page wide-page gigs-page">
      <div className="row page-head">
        <h1>Gigs</h1>
        {!noGigs && newGig}
      </div>
      <OfflineNote loaded={!error} />
      {creating && (
        <form ref={form} className="new-gig" tabIndex={-1} aria-label="New gig" onSubmit={create} noValidate>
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
            <input ref={nameBox} className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            Date
            <input className="input" type="date" min={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <GigTimePlaceFields value={timePlace} onChange={setTimePlace} />
          {showPlaylist ? (
            <PlaylistImport
              songs={allSongs ?? []}
              setlist={EMPTY_SETLIST}
              hasPhoto={!!photo}
              onTicked={setTicked}
              onCover={setPlaylistCover}
              disabled={saving}
              linkBox={linkBox}
            />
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
      {noGigs && (
        <div className="empty">
          <Ring><BoltIcon /></Ring>
          <p>No gigs yet. Add the first one.</p>
          {newGig}
        </div>
      )}
      {!!gigs?.length && (
        <>
          {next && <NextGig gig={next} today={today} primary={!creating} />}
          {(!next || later.length > 0) && (
            <section className="gigs-section" aria-labelledby="gigs-upcoming">
              <h2 id="gigs-upcoming">Upcoming</h2>
              {next ? <GigRows gigs={later} cards /> : <p className="muted">No upcoming gigs.</p>}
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
                {showPast ? <ChevronUpIcon size={18} /> : <ChevronDownIcon size={18} />}
                {showPast ? "Hide past gigs" : "Show past gigs"}
              </button>
              {showPast && (
                <section id="gigs-past-section" className="gigs-section" aria-labelledby="gigs-past">
                  <h2 id="gigs-past">Past</h2>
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

/** In the ring: "Today", "Tomorrow", or how many days it is until then. */
function DaysToGo({ date, today }: { date: string; today: string }) {
  const days = daysBetween(today, date);
  const word = ["Today", "Tomorrow"][days];
  const big = word ?? String(days);
  return (
    <Ring label={word ?? `${days} days to go`}>
      <b className={word && "word"} style={{ "--letters": big.length } as CSSProperties}>{big}</b>
      {!word && <small>days to go</small>}
    </Ring>
  );
}

/** `primary` unless the page's main action is somewhere else. */
function NextGig({ gig, today, primary }: { gig: Gig; today: string; primary: boolean }) {
  const stage = stageEntry(gig);
  return (
    <section className="next-gig deep" aria-labelledby="gigs-next">
      <GigCover key={gig.id} src={gigCoverSrc(gig)} />
      <div className="next-gig-text">
        <div className="next-gig-name">
          <h2 id="gigs-next">Next up</h2>
          <h3><Link to={`/gigs/${gig.id}`}>{gig.name}</Link></h3>
        </div>
        <DaysToGo date={gig.date} today={today} />
        <div className="next-gig-when">
          {formatGigDate(gig.date)} · {songCount(gig)}
          <GigTimePlaceLine gig={gig} />
        </div>
      </div>
      <div className="next-gig-actions">
        <Link className={primary ? "btn primary" : "btn"} to={`/gigs/${gig.id}`}>Open setlist</Link>
        {stage && (
          <Link className="btn" to={stage.to} state={stage.state}>
            <MonitorIcon size={18} />
            Stage mode
          </Link>
        )}
      </div>
    </section>
  );
}

/** `cards`: on a wide screen each has its photo large, over its name. */
function GigRows({ gigs, cards = false }: { gigs: Gig[]; cards?: boolean }) {
  return (
    <ul className={cards ? "list gig-list cards" : "list gig-list"}>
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
