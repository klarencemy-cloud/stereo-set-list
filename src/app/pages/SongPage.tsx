import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { loadSong, peekSong, peekSongRow, rememberSong } from "../songCache";
import { capoText, chordsText, metronomeText, speedText, spellingText } from "../songTools";
import type { Song, SongInput } from "../../shared/types";
import { keyText, spellKey, transposeKey, usesFlats } from "../../shared/transpose";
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
  HeadphonesIcon,
  MonitorIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
} from "../components/Icons";
import { usePageTitle } from "../components/usePageTitle";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useFontSize } from "../components/useFontSize";
import { useShownRecord } from "../components/useShownRecord";
import { useOtherHq } from "../components/useOtherHq";
import { usePanelFocus } from "../components/usePanelFocus";
import { THROW_AWAY_PRINT } from "../questions";
import { useQuestion } from "../components/useQuestion";
import { useSwipe } from "../components/useSwipe";
import { useShowChords } from "../components/useShowChords";
import { PrintLyricsChoice, usePrintLyrics } from "../components/PrintLyrics";
import { usePrintEditor } from "../components/usePrintEditor";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import BottomSheetTitle from "../components/BottomSheetTitle";
import SongMetronome from "../components/SongMetronome";
import StageView from "../components/StageView";
import { fillMissingFields, hasListen, shownSheet } from "../../shared/song";
import { KeyBox } from "../components/KeyChip";
import { webLinkFrom } from "../../shared/webLink";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

const KEY_UNKNOWN = "Key unknown \u2014 fix it in Edit";

/** One list, not a new one per draw: stage cuts its slides again when it is handed a new list. */
const NO_BREAKS: string[] = [];

const pageClass = (hasBar: boolean) => (hasBar ? "page song-page has-song-bar" : "page song-page");

export default function SongPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const gigId = gigIdFrom(searchParams);
  const { place, waiting } = useSongPlace(id, gigId);
  const question = useQuestion(id);
  // The key change and the metronome's tempo save both save through this one copy.
  const shown = useShownRecord<Song, Partial<SongInput>>(id, {
    peek: peekSong,
    load: loadSong,
    save: api.updateSong,
    remember: rememberSong,
    held: question.open,
    loadFailed: "Could not load this song.",
    elsewhere: useOtherHq("songs"),
  });
  const song = shown.record;
  usePageTitle(song?.title ?? place?.title);
  // A key that can't be transposed. Load and save errors (and any conflict) are shown's own.
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const speed = useSongSpeed(id);
  const stage = useStageMode();
  const [stageToolsOpen, setStageToolsOpen] = useState(false);
  const nowPlaying = useNowPlaying();
  // The Listen sheet: closed by hiding it, so a playing preview keeps playing.
  const [listening, setListening] = useState(false);
  const listenRef = useRef<HTMLElement>(null);
  usePanelFocus(listenRef, listening, () => setListening(false));
  // Opened from a gig, the bar is expected (most songs in a gig have one before or after), so the controls start there.
  const lastHadBar = useRef(!!gigId);
  const chords = useShowChords();
  const printer = usePrintLyrics();
  const [choosingPrint, setChoosingPrint] = useState(false);
  const printing = usePrintEditor(id, question);
  // The choice that opened it is gone by the time it closes.
  const printButton = useRef<HTMLButtonElement>(null);
  useFocusOnceGone(printing.isOpen, printButton);
  useUnsavedChanges(printing.changed, question.ask, THROW_AWAY_PRINT);
  const [showMetronome, setShowMetronome] = useState(false);
  // For the pill's live dot: the open panel is playing.
  const [metroPlaying, setMetroPlaying] = useState(false);

  useEffect(() => {
    // Moving between songs reuses this component: start each one fresh. (App's ScrollRestoration does the scrolling.)
    setError(null);
    setRunning(false);
    setListening(false);
    setChoosingPrint(false);
    setShowMetronome(false);
    setMetroPlaying(false);
  }, [id]);

  useAutoscroll(speed.speed, running);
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

  // Stage tools start closed each time stage is opened.
  useEffect(() => {
    setStageToolsOpen(false);
  }, [stage.on]);

  // Autoscroll moves the page, which stage covers: stop it on the way in. A band recording playing in the
  // Now playing card stops too: the stage is for playing live.
  useEffect(() => {
    if (!stage.on) return;
    setRunning(false);
    nowPlaying.stop();
  }, [stage.on]);

  // The floating bar: only when opened from a gig and there is a song before or after (as the old Previous / Next row).
  // While this song's place is waited for, the bar keeps its last answer, so the controls don't jump about.
  const hasBar = waiting ? lastHadBar.current : !!(prev || next);
  lastHadBar.current = hasBar;

  const goNext = next ? () => navigate(next.to) : null;
  const goPrev = prev ? () => navigate(prev.to, { state: { stageAt: "end" } satisfies StageState }) : null;

  const backLink = (
    <Link className="back-link" to={gigId ? `/gigs/${gigId}` : "/songs"}>
      <ChevronLeftIcon />
      {gigId ? "Back to gig" : "All songs"}
    </Link>
  );

  const stageProps = {
    gigId,
    breaks,
    startAtEnd: stageAt === "end",
    onNextSong: goNext,
    onPrevSong: goPrev,
    onExit: stage.toggle,
    toolsStartOpen: stageToolsOpen,
    onToolsOpen: setStageToolsOpen,
  };

  if (!song) {
    // In stage the clicker must keep working, so the player can go on (or back) partway through a gig.
    // Keyed apart from the loaded song's stage, so the song opens at its start once it arrives.
    if (stage.on) {
      return (
        <StageView
          key={`${id}:unavailable`}
          songId={id}
          title={place?.title ?? null}
          content=""
          {...stageProps}
          unavailable={{ error: shown.loadError, place }}
        />
      );
    }
    return (
      <main className={pageClass(hasBar && !shown.loadError)}>
        <div className="page-bar">{backLink}</div>
        <OfflineNote loaded={!shown.loadError} />
        {shown.loadError ? (
          <Note kind="bad">{shown.loadError}</Note>
        ) : (
          <SongSkeleton
            known={peekSongRow(id)}
            hasBar={hasBar}
            hasNote={!!place?.note}
            fontSize={font.size}
            speed={speed.speed}
            spelling={spelling}
            showsChords={chords.on}
          />
        )}
      </main>
    );
  }

  const { content, keyUnknown } = shownSheet(song, spelling);
  const bandKey = spellKey(song.bandKey, song.originalKey, spelling);
  const shownKey = keyText(bandKey);
  const showsFlats = usesFlats(spelling);
  const source = webLinkFrom(song.sourceUrl ?? "");
  // An older copy may lack these: that reads as not filled in, so no tempo and no players.
  const { bpm, spotifyTrackId, referenceVideos } = fillMissingFields(song);

  if (stage.on) {
    return (
      <StageView
        key={song.id}
        songId={song.id}
        title={song.title}
        content={content}
        {...stageProps}
      />
    );
  }

  const canListen = hasListen(song);
  // The next song's key, from the songs list its title came from: this phone's copy of the song itself may be older.
  const nextSong = next && peekSongRow(next.id);
  const nextKey = nextSong ? keyText(shownBandKey(nextSong)) : "";

  const autoscroll = (
    <button type="button" className={hasBar ? "bar-play" : "tool-btn tool-yellow"} aria-label="Autoscroll" aria-pressed={running} onClick={() => setRunning((r) => !r)}>
      {running ? <PauseIcon size={hasBar ? 22 : 16} /> : <PlayIcon size={hasBar ? 22 : 16} />}
      {!hasBar && <span aria-hidden="true">Autoscroll</span>}
    </button>
  );
  const speedButton = (
    <button type="button" className={hasBar ? "bar-speed" : "tool-btn"} onClick={speed.cycle}>
      {speedText(speed.speed)}
    </button>
  );

  return (
    <main className={pageClass(hasBar)}>
      <div className="page-bar song-bar-top">
        {backLink}
        {place && <span className="song-place muted">{`${place.at} of ${place.of}`}</span>}
        <Link className="icon-btn" aria-label="Edit" to={editSongPath(song.id, gigId)}>
          <PencilIcon size={20} />
        </Link>
      </div>
      <OfflineNote />
      <h1 className="song-title">{song.title}</h1>
      {song.artist && (
        <p className="song-by">
          <span className="muted">by</span> <strong>{song.artist}</strong>
        </p>
      )}
      <p className="song-info">
        <KeyBox bandKey={bandKey}>Key: <strong>{shownKey}</strong></KeyBox>
        <span className="info-chip">{capoText(song.capo)}</span>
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
            {spellingText(spelling)}
          </button>
          <button type="button" className={chords.on ? "tool-btn tool-on" : "tool-btn"} aria-pressed={!chords.on} onClick={chords.toggle}>
            {chordsText(chords.on)}
          </button>
          {canListen && (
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
            {metronomeText(bpm)}
            {metroPlaying && <span className="sr-only"> (playing)</span>}
          </button>
          <button type="button" className="tool-btn" aria-pressed={stage.on} onClick={stage.toggle}>
            <MonitorIcon size={16} />
            Stage
          </button>
          <button type="button" ref={printButton} className="tool-btn" aria-expanded={choosingPrint} onClick={() => setChoosingPrint((v) => !v)}>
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
            printing.open({ kind: "lyrics", file: { kind: "songLyrics", name: current.title }, withChords, songs: loaded }, id);
          }}
        />
      )}
      <Note kind="bad">{printer.error}</Note>
      {showMetronome && (
        <SongMetronome
          song={song}
          ask={question.ask}
          onRunning={setMetroPlaying}
          onSaveTempo={(tempo) => shown.save(tempo, "Could not save the tempo.")}
          saving={shown.saving}
        />
      )}
      {/* One save message for the song, whichever save failed (the key or the metronome's tempo). */}
      <SaveNotice error={shown.error} conflict={shown.conflict} onReload={shown.reload} />
      <Note kind="bad">{error}</Note>
      {song.trackId && <TrackPlayer key={song.trackId} trackId={song.trackId} />}
      {/* The players live in the Listen sheet, mounted while the song is open (closing only hides it, so a preview
          keeps playing). On stage only the chords show: neither player (stage returns before this). */}
      {canListen && (
        <>
          {listening && <div className="sheet-backdrop" onClick={() => setListening(false)} />}
          <section
            id="listen-sheet"
            ref={listenRef}
            tabIndex={-1}
            className={listening ? "listen-sheet bottom-sheet" : "listen-sheet"}
            role="region"
            aria-label="Listen"
          >
            <BottomSheetTitle title="Listen" onClose={() => setListening(false)} />
            {spotifyTrackId && <OriginalRecording key={spotifyTrackId} spotifyTrackId={spotifyTrackId} />}
            {/* Keyed by song, so the next song in a gig starts closed on its own first video. */}
            {referenceVideos.length > 0 && <ReferenceVideos key={song.id} videos={referenceVideos} />}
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
                <span className="bar-next-title">{next.title}</span>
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
      {printing.editor}
      {question.sheet}
    </main>
  );
}
