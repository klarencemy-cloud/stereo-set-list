import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { loadSong, peekSong, rememberSong } from "../songCache";
import { peekList } from "../listCache";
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
import { SongSkeleton } from "../components/Skeleton";
import SaveNotice from "../components/SaveNotice";
import { useAutoscroll } from "../components/useAutoscroll";
import { useWakeLock } from "../components/useWakeLock";
import { useSongSpeed } from "../components/useSongSpeed";
import { useStageMode } from "../components/useStageMode";
import { editSongPath, gigIdFrom, useSongPlace } from "../components/songInGig";
import type { StageState } from "../components/songInGig";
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
import { useShownRecord } from "../components/useShownRecord";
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

/** One list, not a new one per draw: stage cuts its slides again when it is handed a new list. */
const NO_BREAKS: string[] = [];

export default function SongPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const gigId = gigIdFrom(searchParams);
  const { place, waiting } = useSongPlace(id, gigId);
  // The key change and the metronome's tempo save both save through this one copy.
  const shown = useShownRecord<Song, Partial<SongInput>>(id, {
    peek: peekSong,
    load: loadSong,
    save: api.updateSong,
    remember: rememberSong,
    loadFailed: "Could not load this song.",
  });
  const song = shown.record;
  usePageTitle(song?.title ?? place?.title);
  // A key that can't be transposed. Load and save errors (and any conflict) are shown's own.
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
  const chords = useShowChords();
  const printer = usePrintLyrics();
  const [choosingPrint, setChoosingPrint] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [showMetronome, setShowMetronome] = useState(false);
  // For the pill's live dot: the open panel is playing.
  const [metroPlaying, setMetroPlaying] = useState(false);

  useEffect(() => {
    // Moving between songs reuses this component: start each one fresh. (App's ScrollRestoration does the scrolling.)
    setError(null);
    setRunning(false);
    setListening(false);
    setChoosingPrint(false);
    setPrintJob(null);
    setShowMetronome(false);
    setMetroPlaying(false);
  }, [id]);

  useAutoscroll(speed.speed, running);
  // Keep the phone from dimming or locking for as long as a song is open.
  useWakeLock(true);
  const font = useFontSize();
  const { spelling, toggle: toggleSpelling } = useSpelling(id);
  const navigate = useNavigate();
  const location = useLocation();
  const sheetRef = useRef<HTMLDivElement>(null);
  const prev = place?.prev;
  const next = place?.next;
  const breaks = place?.breaks ?? NO_BREAKS;
  useSwipe(sheetRef, {
    onLeft: next ? () => navigate(next.to) : undefined,
    onRight: prev ? () => navigate(prev.to) : undefined,
  });

  async function transpose(semitones: number) {
    if (!song || shown.saving) return;
    let next: string;
    try {
      next = transposeKey(song.bandKey, semitones);
    } catch {
      setError(KEY_UNKNOWN);
      return;
    }
    setError(null);
    await shown.save({ bandKey: next }, "Could not save the new key.");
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

  const goNext = next ? () => navigate(next.to) : null;
  // Back from the next song opens on the last slide.
  const goPrev = prev ? () => navigate(prev.to, { state: { stageAt: "end" } satisfies StageState }) : null;

  const backLink = (
    <Link className="back-link" to={gigId ? `/gigs/${gigId}` : "/songs"}>
      <ChevronLeftIcon />
      {gigId ? "Back to gig" : "All songs"}
    </Link>
  );

  if (!song) {
    // In stage the clicker must keep working, so the player can go on (or back) partway through a gig.
    // Keyed apart from the loaded song's stage, so the song opens at its start once it arrives.
    if (stage.on) {
      return (
        <StageView
          key={`${id}:unavailable`}
          songId={id}
          title={place?.title ?? null}
          gigId={gigId}
          content=""
          breaks={breaks}
          startAtEnd={stageAt === "end"}
          onNextSong={goNext}
          onPrevSong={goPrev}
          onExit={stage.toggle}
          unavailable={{ error: shown.loadError, place }}
        />
      );
    }
    return (
      <main className="page song-page">
        {exitStage}
        <div className="page-bar">{backLink}</div>
        {shown.loadError ? <p role="alert" className="error">{shown.loadError}</p> : <SongSkeleton />}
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
        breaks={breaks}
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
  const hasBar = gigId ? (waiting ? lastHadBar.current : !!(prev || next)) : false;
  lastHadBar.current = hasBar;
  // The next song's key, from the songs list its title came from: this phone's copy of the song itself may be older.
  const nextSong = peekList("songs")?.find((s) => s.id === next?.id);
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
        {backLink}
        {place && <span className="song-place muted">{`${place.at} of ${place.of}`}</span>}
        <Link className="icon-btn" aria-label="Edit" to={editSongPath(song.id, gigId)}>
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
      {place?.note && <p className="setlist-note" role="note">{place.note}</p>}
      <div className="tool-scroll">
        <div className="tool-row" role="toolbar" aria-label="Song tools">
          {!hasBar && autoscroll}
          {!hasBar && speedButton}
          <TransposeControl bandKey={shownKey} onChange={transpose} busy={shown.saving} />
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
          onSaveTempo={(tempo) => shown.save(tempo, "Could not save the tempo.")}
          saving={shown.saving}
        />
      )}
      {/* One save message for the song, whichever save failed (the key or the metronome's tempo). */}
      <SaveNotice error={shown.error} conflict={shown.conflict} onReload={shown.reload} />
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
          {prev ? (
            <Link className="bar-prev" to={prev.to}>
              <ChevronLeftIcon size={20} />
              Previous song
            </Link>
          ) : waiting ? (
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
          {next ? (
            <Link className="bar-next" to={next.to}>
              <span className="bar-next-text">
                <span className="bar-next-cap">{nextKey ? `Next song · ${nextKey}` : "Next song"}</span>
                {next.title && <span className="bar-next-title">{next.title}</span>}
              </span>
              <ChevronRightIcon />
            </Link>
          ) : waiting ? (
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
