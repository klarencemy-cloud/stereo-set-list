import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { loadSetlist, loadSong, peekSetlist, peekSong, prefetchSong, rememberSong } from "../songCache";
import type { LoadedSetlist } from "../songCache";
import { showThenRefresh } from "../cache";
import type { Song, SongInput } from "../../shared/types";
import { spellKey, transposeKey, usesFlats } from "../../shared/transpose";
import { shownBandKey, useSpelling } from "../components/useSpelling";
import ChordSheet from "../components/ChordSheet";
import TrackPlayer from "../components/TrackPlayer";
import { useNowPlaying } from "../components/NowPlaying";
import ExternalLink from "../components/ExternalLink";
import OriginalRecording from "../components/OriginalRecording";
import ReferenceVideos from "../components/ReferenceVideos";
import TransposeControl from "../components/TransposeControl";
import SaveNotice from "../components/SaveNotice";
import { useAutoscroll } from "../components/useAutoscroll";
import { useWakeLock } from "../components/useWakeLock";
import { useSongSpeed } from "../components/useSongSpeed";
import { useStageMode } from "../components/useStageMode";
import type { StageState } from "../components/gigSongs";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  HeadphonesIcon,
  MonitorIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
} from "../components/Icons";
import { usePageTitle } from "../components/usePageTitle";
import { useFontSize } from "../components/useFontSize";
import { useVersionedRecord } from "../components/useVersionedRecord";
import { usePanelFocus } from "../components/usePanelFocus";
import { useSwipe } from "../components/useSwipe";
import { useShowChords } from "../components/useShowChords";
import { PrintLyricsChoice, usePrintLyrics } from "../components/PrintLyrics";
import PrintEditor from "../components/PrintEditor";
import type { PrintJob } from "../components/PrintEditor";
import SongMetronome from "../components/SongMetronome";
import StageView from "../components/StageView";
import { shownSheet, songTempo } from "../../shared/song";

const KEY_UNKNOWN = "Key unknown \u2014 fix it in Edit";

/** Where this song sits in the gig it was opened from. */
interface Neighbours {
  prev: string | null;
  next: string | null;
  /** The breaks between this song and the next. */
  breaks: string[];
  /** This song's title and place in the setlist, for stage to show when the song itself can't load. */
  title: string | null;
  place: { at: number; of: number } | null;
  /** The next song's title, for the floating bar. */
  nextTitle: string | null;
  /** The gig's note for this song. */
  note: string | null;
  /** No answer yet about this song's place: the bar stays, but says nothing about the start or end of the set. */
  waiting: boolean;
}
const NO_NEIGHBOURS: Neighbours = {
  prev: null, next: null, breaks: [], title: null, place: null, nextTitle: null, note: null, waiting: false,
};
const WAITING: Neighbours = { ...NO_NEIGHBOURS, waiting: true };


export default function SongPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const gigId = searchParams.get("gig");
  const [neighbours, setNeighbours] = useState<Neighbours>(gigId ? WAITING : NO_NEIGHBOURS);
  // The key change and the metronome's tempo save both save through this one copy.
  const songSave = useVersionedRecord<Song, Partial<SongInput>>(api.updateSong, { onStored: rememberSong });
  const song = songSave.record;
  usePageTitle(song?.title ?? neighbours.title);
  // The latest one, for a copy that arrives long after the effect that asked for it ran.
  const refreshSong = useRef(songSave.refresh);
  refreshSong.current = songSave.refresh;
  // Loading the song, or a key that can't be transposed. Save errors (and any conflict) are songSave's own.
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const speed = useSongSpeed(id);
  const stage = useStageMode();
  const nowPlaying = useNowPlaying();
  // The Listen sheet: closed by hiding it, so a playing preview keeps playing.
  const [listening, setListening] = useState(false);
  const listenRef = useRef<HTMLElement>(null);
  usePanelFocus(listenRef, listening, () => setListening(false));
  // Opened from a gig, the bar is expected (most songs in a gig have a neighbour), so the controls start there.
  const lastHadBar = useRef(!!gigId);
  // Re-renders once the next song is on this phone, for its key in the bar (the value itself is read from the cache).
  const [, setNextLoaded] = useState<string | null>(null);
  const chords = useShowChords();
  const printer = usePrintLyrics();
  const [choosingPrint, setChoosingPrint] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [showMetronome, setShowMetronome] = useState(false);
  // For the pill's live dot: the open panel is playing.
  const [metroPlaying, setMetroPlaying] = useState(false);

  useEffect(() => {
    // Moving between songs reuses this component: start each one fresh, at the top.
    songSave.load(null);
    setError(null);
    setRunning(false);
    setListening(false);
    setChoosingPrint(false);
    setPrintJob(null);
    setShowMetronome(false);
    setMetroPlaying(false);
    window.scrollTo?.(0, 0);
    // A song fetched before (even long ago) shows straight away, with no loading screen;
    // loadSong then brings a newer copy if this one is old.
    const stopLoading = showThenRefresh(
      peekSong(id),
      () => loadSong(id),
      (s) => refreshSong.current(s),
      (e) => setError(e instanceof ApiError ? e.message : "Could not load this song."),
    );
    return stopLoading;
  }, [id]);

  // Opened from a gig's setlist: work out the neighbouring songs. A setlist already on this phone (however old)
  // answers at once, and a failed fetch (a weak signal at the gig) leaves that answer in place. With none here yet
  // the bar waits, saying nothing about the start or end of the set; if the fetch fails too, the bar goes.
  useEffect(() => {
    if (!gigId) {
      setNeighbours(NO_NEIGHBOURS);
      return;
    }
    // showThenRefresh ignores a setlist that arrives after this song is left; this also covers the next song's
    // prefetch, which ends later.
    let alive = true;
    const show = ({ ids, notes, breaksAfter, titles }: LoadedSetlist) => {
      const i = ids.indexOf(id);
      if (i === -1) {
        setNeighbours(NO_NEIGHBOURS);
        return;
      }
      const prev = ids[i - 1] ?? null;
      const next = ids[i + 1] ?? null;
      setNeighbours({
        prev,
        next,
        breaks: breaksAfter[id] ?? [],
        title: titles[id] ?? null,
        place: { at: i + 1, of: ids.length },
        nextTitle: next ? titles[next] ?? null : null,
        note: notes[id] ?? null,
        waiting: false,
      });
      // Fetch the neighbours now so Next and Previous open instantly. Once the next song is here, the floating bar can
      // show its key.
      if (next) void prefetchSong(next).then((here) => here && alive && setNextLoaded(next));
      if (prev) void prefetchSong(prev);
    };
    const seen = peekSetlist(gigId);
    if (!seen) setNeighbours(WAITING);
    // Navigation is a convenience: if the setlist can't load, the song itself still works without it.
    const stop = showThenRefresh(seen, () => loadSetlist(gigId), show, () => setNeighbours(NO_NEIGHBOURS));
    return () => {
      alive = false;
      stop();
    };
  }, [id, gigId]);

  useAutoscroll(speed.speed, running);
  // Keep the phone from dimming or locking for as long as a song is open.
  useWakeLock(true);
  const font = useFontSize();
  const { spelling, toggle: toggleSpelling } = useSpelling(id);
  const navigate = useNavigate();
  const location = useLocation();
  const sheetRef = useRef<HTMLDivElement>(null);
  const { prev, next } = neighbours;
  useSwipe(sheetRef, {
    onLeft: next ? () => navigate(`/songs/${next}?gig=${gigId}`) : undefined,
    onRight: prev ? () => navigate(`/songs/${prev}?gig=${gigId}`) : undefined,
  });

  async function transpose(semitones: number) {
    if (!song || songSave.saving) return;
    let next: string;
    try {
      next = transposeKey(song.bandKey, semitones);
    } catch {
      setError(KEY_UNKNOWN);
      return;
    }
    setError(null);
    await songSave.save({ bandKey: next }, "Could not save the new key.");
  }

  // "Open on the last slide" is for the one arrival from the next song: once stage has opened there, forget it, so
  // leaving stage and opening it again starts at the top.
  const stageAt = (location.state as StageState | null)?.stageAt;
  useEffect(() => {
    if (stageAt && song?.id === id) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [stageAt, song?.id, id]);

  // Sent here by a gig's "Stage mode" button: open in stage once, then forget it, so leaving stage stays left.
  const openStage = (location.state as StageState | null)?.openStage;
  useEffect(() => {
    if (!openStage) return;
    if (!stage.on) stage.toggle();
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [openStage]);

  // Autoscroll moves the page, which stage covers: stop it on the way in. A band recording playing in the
  // Now playing card stops too: the stage is for playing live.
  useEffect(() => {
    if (!stage.on) return;
    setRunning(false);
    nowPlaying.stop();
  }, [stage.on]);

  // Also shown while a song loads or fails to load: the top bar is hidden in stage mode, so this is the way out.
  const exitStage = stage.on && (
    <button type="button" className="stage-exit" onClick={stage.toggle}>
      Exit stage
    </button>
  );

  const goNext = next ? () => navigate(`/songs/${next}?gig=${gigId}`) : null;
  // Back from the next song opens on the last slide.
  const goPrev = prev
    ? () => navigate(`/songs/${prev}?gig=${gigId}`, { state: { stageAt: "end" } satisfies StageState })
    : null;

  if (!song) {
    // In stage the clicker must keep working, so the player can go on (or back) partway through a gig.
    // Keyed apart from the loaded song's stage, so the song opens at its start once it arrives.
    if (stage.on) {
      return (
        <StageView
          key={`${id}:unavailable`}
          songId={id}
          title={neighbours.title}
          gigId={gigId}
          content=""
          breaks={neighbours.breaks}
          startAtEnd={stageAt === "end"}
          onNextSong={goNext}
          onPrevSong={goPrev}
          onExit={stage.toggle}
          unavailable={{ error, place: neighbours.place }}
        />
      );
    }
    return (
      <main className="page">
        {exitStage}
        {error ? <p role="alert" className="error">{error}</p> : <p className="muted">Loading...</p>}
      </main>
    );
  }

  const { content, keyUnknown } = shownSheet(song, spelling);
  const shownKey = spellKey(song.bandKey, song.originalKey, spelling) || "?";
  const showsFlats = usesFlats(spelling);
  const source = song.sourceUrl && /^https?:\/\//i.test(song.sourceUrl) ? song.sourceUrl : null;
  // Older offline copies have no tempo fields: that reads as unknown, shown as no number.
  const tempo = songTempo(song);

  if (stage.on) {
    return (
      <StageView
        key={song.id}
        songId={song.id}
        title={song.title}
        gigId={gigId}
        content={content}
        breaks={neighbours.breaks}
        startAtEnd={stageAt === "end"}
        onNextSong={goNext}
        onPrevSong={goPrev}
        onExit={stage.toggle}
      />
    );
  }

  const hasListen = !!song.spotifyTrackId || (song.referenceVideos?.length ?? 0) > 0;
  // The floating bar: only when opened from a gig and the song has a neighbour (as the old Previous / Next row).
  // While this song's place is waited for, the bar keeps its last answer, so the controls don't jump about.
  const hasBar = gigId ? (neighbours.waiting ? lastHadBar.current : !!(neighbours.prev || neighbours.next)) : false;
  lastHadBar.current = hasBar;
  // The next song's key, only if this phone already holds that song (it is fetched ahead): never fetched for it.
  const nextSong = neighbours.next ? peekSong(neighbours.next) : undefined;
  const nextKey = nextSong ? shownBandKey(nextSong) : "";

  const autoscroll = (
    <button type="button" className={hasBar ? "bar-play" : "tool-btn tool-yellow"} aria-label="Autoscroll" aria-pressed={running} onClick={() => setRunning((r) => !r)}>
      {running ? <PauseIcon size={hasBar ? 22 : 16} /> : <PlayIcon size={hasBar ? 22 : 16} />}
      {!hasBar && <span aria-hidden="true">Autoscroll</span>}
    </button>
  );
  const speedButton = (
    <button type="button" className={hasBar ? "bar-speed" : "tool-btn"} onClick={speed.cycle}>
      {`Speed: ${speed.speed}`}
    </button>
  );

  return (
    <main className={hasBar ? "page song-page has-song-bar" : "page song-page"}>
      {exitStage}
      <div className="page-bar song-bar-top">
        {gigId ? (
          <Link className="back-link" to={`/gigs/${gigId}`}>
            <ChevronLeftIcon />
            Back to gig
          </Link>
        ) : (
          <Link className="back-link" to="/songs">
            <ChevronLeftIcon />
            All songs
          </Link>
        )}
        {neighbours.place && <span className="song-place muted">{`${neighbours.place.at} of ${neighbours.place.of}`}</span>}
        <Link
          className="icon-btn"
          aria-label="Edit"
          to={`/songs/${song.id}/edit${gigId ? `?gig=${encodeURIComponent(gigId)}` : ""}`}
        >
          <PencilIcon size={20} />
        </Link>
      </div>
      <h1 className="song-title">{song.title}</h1>
      {song.artist && (
        <p className="song-by">
          <span className="muted">by</span> <strong>{song.artist}</strong>
        </p>
      )}
      <p className="song-info">
        <span className="key-chip info-chip">Key: <strong>{shownKey}</strong></span>
        <span className="info-chip">{song.capo > 0 ? `Capo: ${song.capo}` : "No capo"}</span>
        {source && <ExternalLink href={source}>Source</ExternalLink>}
      </p>
      {keyUnknown && <p className="muted key-note">{KEY_UNKNOWN}</p>}
      {neighbours.note && <p className="setlist-note" role="note">{neighbours.note}</p>}
      <div className="tool-scroll">
        <div className="tool-row" role="toolbar" aria-label="Song tools">
          {!hasBar && autoscroll}
          {!hasBar && speedButton}
          <TransposeControl bandKey={shownKey} onChange={transpose} busy={songSave.saving} />
          <div className="tool-group" role="group" aria-label="Text size">
            <button type="button" aria-label="Smaller text" disabled={!font.canShrink} onClick={font.smaller}>
              {"A−"}
            </button>
            <button type="button" aria-label="Bigger text" disabled={!font.canGrow} onClick={font.bigger}>
              A+
            </button>
          </div>
          {/* Shows this phone's spelling for the song; only this phone changes, so it never saves. */}
          <button
            type="button"
            className="tool-btn"
            aria-label={showsFlats ? "Show sharps" : "Show flats"}
            onClick={toggleSpelling}
          >
            {showsFlats ? "♭" : "♯"}
          </button>
          <button type="button" className={chords.on ? "tool-btn tool-on" : "tool-btn"} aria-pressed={!chords.on} onClick={chords.toggle}>
            {chords.on ? "Chords: on" : "Chords: off"}
          </button>
          {hasListen && (
            <button
              type="button"
              className="tool-btn"
              aria-expanded={listening}
              aria-controls="listen-sheet"
              onClick={() => setListening((v) => !v)}
            >
              <HeadphonesIcon size={16} />
              Listen
            </button>
          )}
          <button
            type="button"
            className="tool-btn"
            aria-expanded={showMetronome}
            onClick={() => setShowMetronome((v) => !v)}
          >
            {metroPlaying && <span className="live-dot" aria-hidden="true" />}
            Metronome
            {tempo.bpm !== null && ` · ${tempo.bpm}`}
            {metroPlaying && <span className="sr-only"> (playing)</span>}
          </button>
          <button type="button" className="tool-btn" aria-pressed={stage.on} onClick={stage.toggle}>
            <MonitorIcon size={16} />
            Stage
          </button>
          <button type="button" className="tool-btn" aria-expanded={choosingPrint} onClick={() => setChoosingPrint((v) => !v)}>
            Print lyrics
          </button>
        </div>
      </div>
      <p className="muted transpose-note">Changes the key for the whole band.</p>
      {choosingPrint && (
        <PrintLyricsChoice
          busy={printer.busy}
          onPick={async (withChords) => {
            const current = song;
            const loaded = await printer.load(async () => [current], withChords);
            if (!loaded) return;
            setChoosingPrint(false);
            setPrintJob({ kind: "lyrics", file: { kind: "songLyrics", name: current.title }, withChords, songs: loaded });
          }}
        />
      )}
      {printer.error && <p role="alert" className="error">{printer.error}</p>}
      {showMetronome && (
        <SongMetronome
          song={song}
          onRunning={setMetroPlaying}
          onSaveTempo={(tempo) => songSave.save(tempo, "Could not save the tempo.")}
          saving={songSave.saving}
        />
      )}
      {/* One save message for the song, whichever save failed (the key or the metronome's tempo). */}
      <SaveNotice error={songSave.error} conflict={songSave.conflict} onReload={songSave.reload} />
      {error && <p role="alert" className="error">{error}</p>}
      {song.trackId && <TrackPlayer key={song.trackId} trackId={song.trackId} />}
      {/* The players live in the Listen sheet, mounted while the song is open (closing only hides it, so a preview
          keeps playing). On stage only the chords show: neither player (stage returns before this). */}
      {hasListen && (
        <>
          {listening && <div className="sheet-backdrop" onClick={() => setListening(false)} />}
          <section
            id="listen-sheet"
            ref={listenRef}
            tabIndex={-1}
            className={listening ? "listen-sheet open" : "listen-sheet"}
            role="region"
            aria-label="Listen"
          >
            <div className="row">
              <h2>Listen</h2>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => setListening(false)}>
                <CloseIcon size={20} />
              </button>
            </div>
            {/* Copies saved before links existed have no spotifyTrackId: no player, the same as "". */}
            {song.spotifyTrackId && (
              <OriginalRecording key={song.spotifyTrackId} spotifyTrackId={song.spotifyTrackId} />
            )}
            {/* Keyed by song, so the next song in a gig starts closed on its own first video. */}
            {song.referenceVideos && song.referenceVideos.length > 0 && (
              <ReferenceVideos key={song.id} videos={song.referenceVideos} />
            )}
          </section>
        </>
      )}
      {song.content.trim() === "" ? (
        <p className="muted">No lyrics or chords yet {"—"} tap Edit to add them.</p>
      ) : (
        <ChordSheet
          content={content}
          chords={chords.on}
          sheetRef={sheetRef}
          fontSize={font.size}
          onTap={() => setRunning(false)}
        />
      )}
      {hasBar && (
        <nav className="song-bar" aria-label="Setlist">
          {neighbours.prev ? (
            <Link className="bar-prev" to={`/songs/${neighbours.prev}?gig=${gigId}`}>
              <ChevronLeftIcon size={20} />
              Previous song
            </Link>
          ) : neighbours.waiting ? (
            <span className="bar-prev" />
          ) : (
            <span className="bar-prev bar-end">
              <ChevronLeftIcon size={20} />
              Start of set
            </span>
          )}
          <span className="bar-middle">
            {autoscroll}
            {speedButton}
          </span>
          {neighbours.next ? (
            <Link className="bar-next" to={`/songs/${neighbours.next}?gig=${gigId}`}>
              <span className="bar-next-text">
                <span className="bar-next-cap">{nextKey ? `Next song · ${nextKey}` : "Next song"}</span>
                {neighbours.nextTitle && <span className="bar-next-title">{neighbours.nextTitle}</span>}
              </span>
              <ChevronRightIcon />
            </Link>
          ) : neighbours.waiting ? (
            <span className="bar-next" />
          ) : (
            <span className="bar-next bar-end">
              End of set
              <ChevronRightIcon />
            </span>
          )}
        </nav>
      )}
      {printJob && <PrintEditor job={printJob} onClose={() => setPrintJob(null)} />}
    </main>
  );
}
