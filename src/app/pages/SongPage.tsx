import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { loadSong, peekSong, peekSongRow, rememberSong } from "../songCache";
import { capoText, KEY_UNKNOWN } from "../songTools";
import type { Song, SongInput } from "../../shared/types";
import { keyText, spellKey, transposeKey } from "../../shared/transpose";
import { shownBandKey, useSpelling } from "../components/useSpelling";
import ChordSheet from "../components/ChordSheet";
import TrackPlayer from "../components/TrackPlayer";
import { useNowPlaying } from "../components/NowPlaying";
import ExternalLink from "../components/ExternalLink";
import OriginalRecording from "../components/OriginalRecording";
import ReferenceVideos from "../components/ReferenceVideos";
import SongTools, { SongPads } from "../components/SongTools";
import { SongSkeleton, SongToolsSkeleton } from "../components/Skeleton";
import SaveNotice from "../components/SaveNotice";
import { useAutoscroll } from "../components/useAutoscroll";
import { useWakeLock } from "../components/useWakeLock";
import { useSongSpeed } from "../components/useSongSpeed";
import { useStageMode } from "../components/useStageMode";
import { editSongPath, gigIdFrom, useSongPlace } from "../components/songInGig";
import type { SongFormState, StageState } from "../components/songInGig";
import { ChevronLeftIcon, PencilIcon } from "../components/Icons";
import { usePageTitle } from "../components/usePageTitle";
import { giveFocus } from "../keepFocus";
import { PHONE_LAYOUT } from "../media";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useFolding } from "../components/useFolding";
import { useFontSize } from "../components/useFontSize";
import { useMedia } from "../components/useMedia";
import { useIntoSight } from "../components/useIntoSight";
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

/** One list, not a new one per draw: stage cuts its slides again when it is handed a new list. */
const NO_BREAKS: string[] = [];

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
  // Transposing a key that can't be. Load and save errors (and any conflict) are shown's own.
  // How often that was tried, so each try says so again.
  const [keyTries, setKeyTries] = useState(0);
  const speed = useSongSpeed(id);
  const stage = useStageMode();
  const [stageToolsOpen, setStageToolsOpen] = useState(false);
  const nowPlaying = useNowPlaying();
  // The Listen sheet: closed by hiding it, so a playing preview keeps playing.
  const [listening, setListening] = useState(false);
  const listenRef = useRef<HTMLElement>(null);
  // Opened from a gig, they are expected (most songs in a gig have one before or after), so the tools start with their places.
  const lastInSet = useRef(!!gigId);
  const chords = useShowChords();
  const printer = usePrintLyrics();
  const [choosingPrint, setChoosingPrint] = useState(false);
  const printing = usePrintEditor(id, question);
  const [running, setRunning] = useState(false);
  const stands = !useMedia(PHONE_LAYOUT);
  const folding = useFolding(running, stands);
  usePanelFocus(listenRef, listening, () => setListening(false), folding.handle);
  const printButton = useRef<HTMLButtonElement>(null);
  // The choice that opened it is gone by the time it closes, and on a phone the tools are folded.
  useFocusOnceGone(printing.isOpen, () => (stands ? printButton : folding.handle).current);
  useUnsavedChanges(printing.changed, question.ask, THROW_AWAY_PRINT);
  const [showMetronome, setShowMetronome] = useState(false);
  // For the live dot on its button: the open panel is playing.
  const [metroPlaying, setMetroPlaying] = useState(false);
  // What a tool opens, and why one failed, is at the top of the song: the tools are at hand anywhere on it.
  const metronomeRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  useIntoSight([showMetronome], undefined, [metronomeRef]);
  useIntoSight([choosingPrint], undefined, [printRef]);
  useIntoSight([shown.error, printer.error], undefined, [messages]);
  useEffect(() => {
    folding.pageMoved();
    if (shown.error) setRunning(false);
  }, [shown.error]);
  useEffect(() => {
    if (showMetronome) giveFocus(metronomeRef.current);
  }, [showMetronome]);
  useEffect(() => {
    if (choosingPrint) giveFocus(printRef.current);
  }, [choosingPrint]);

  useEffect(() => {
    // Moving between songs reuses this component: start each one fresh. (App's ScrollRestoration does the scrolling.)
    setKeyTries(0);
    setRunning(false);
    folding.fold();
    setListening(false);
    setChoosingPrint(false);
    setShowMetronome(false);
    setMetroPlaying(false);
  }, [id]);

  useAutoscroll(speed.speed, running, () => setRunning(false));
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
      setKeyTries((n) => n + 1);
      return;
    }
    setKeyTries(0);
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
    folding.fold();
    nowPlaying.stop();
  }, [stage.on]);

  // The bar has the songs around it only when opened from a gig, with a song before or after. While this song's place is
  // waited for, it keeps its last answer, so the controls don't jump about.
  const inSet = waiting ? lastInSet.current : !!(prev || next);
  lastInSet.current = inSet;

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
      <main className={shown.loadError ? "page wide-page" : "page wide-page song-page"}>
        <div className="song-main">
          <div className="page-bar">{backLink}</div>
          <OfflineNote loaded={!shown.loadError} />
          {shown.loadError ? (
            <Note kind="bad">{shown.loadError}</Note>
          ) : (
            <SongSkeleton known={peekSongRow(id)} hasNote={!!place?.note} fontSize={font.size} />
          )}
        </div>
        {!shown.loadError && <SongToolsSkeleton stands={stands} inSet={inSet} />}
      </main>
    );
  }

  const { content, keyUnknown } = shownSheet(song, spelling);
  const bandKey = spellKey(song.bandKey, song.originalKey, spelling);
  const shownKey = keyText(bandKey);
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
  const nextKey = nextSong ? shownBandKey(nextSong) : "";

  /** Opens or closes what a tool has. Autoscroll would take the page away from it. */
  const openOrClose = (isOpen: boolean, set: (open: boolean) => void) => {
    if (!isOpen) setRunning(false);
    set(!isOpen);
  };
  /** The same for what is at the top of the song: on a phone the tools fold, so it can be seen. */
  const openAbove = (isOpen: boolean, set: (open: boolean) => void) => () => {
    folding.fold();
    openOrClose(isOpen, set);
  };

  return (
    <main className="page wide-page song-page">
      <div className="song-main">
        <div className="page-bar">
          {backLink}
          {place && <span className="song-place muted">{`${place.at} of ${place.of}`}</span>}
          <Link className="icon-btn" aria-label="Edit" to={editSongPath(song.id, gigId)}>
            <PencilIcon size={20} />
          </Link>
        </div>
        <OfflineNote />
        <div className="song-head">
          <div className="grow">
            <h1 className="song-title">{song.title}</h1>
            <p className="song-by">
              {song.artist && `by ${song.artist} · `}
              {capoText(song.capo)}
              {source && <>{" · "}<ExternalLink href={source}>Source</ExternalLink></>}
            </p>
          </div>
          <KeyBox bandKey={bandKey}>
            <span className="sr-only">{"Key: "}</span>
            {shownKey}
          </KeyBox>
        </div>
        <div className="song-messages" ref={messages}>
          {/* One save message for the song, whichever save failed (the key or the metronome's tempo). */}
          <SaveNotice error={shown.error} conflict={shown.conflict} onReload={shown.reload} />
          <Note kind="bad">{printer.error}</Note>
          {keyUnknown && <Note>{KEY_UNKNOWN}</Note>}
        </div>
        {place?.note && <p className="note setlist-note" role="note">{place.note}</p>}
        {choosingPrint && (
          <div ref={printRef} className="song-panel" tabIndex={-1}>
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
          </div>
        )}
        {showMetronome && (
          <div ref={metronomeRef} className="song-panel" tabIndex={-1}>
            <SongMetronome
              song={song}
              ask={question.ask}
              onRunning={setMetroPlaying}
              onSaveTempo={(tempo) => shown.save(tempo, "Could not save the tempo.")}
              saving={shown.saving}
            />
          </div>
        )}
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
          <div className="empty">
            <p>No lyrics or chords yet.</p>
            <Link className="btn primary" to={editSongPath(song.id, gigId)} state={{ tab: "chords" } satisfies SongFormState}>Add them in Edit</Link>
          </div>
        ) : (
          <ChordSheet
            content={content}
            chords={chords.on}
            sheetRef={sheetRef}
            fontSize={font.size}
            onTap={() => setRunning(false)}
          />
        )}
      </div>
      <SongTools
        folding={folding}
        around={inSet ? { prev: prev ?? null, next: next ?? null } : null}
        waiting={waiting}
        nextKey={nextKey}
        running={running}
        onRunning={setRunning}
        speed={speed.speed}
        onSpeed={speed.cycle}
      >
        <SongPads
          stands={stands}
          shownKey={shownKey}
          onTranspose={transpose}
          transposing={shown.saving}
          keyTries={keyTries}
          font={font}
          speed={speed.speed}
          onSpeed={speed.cycle}
          spelling={spelling}
          onSpelling={toggleSpelling}
          chords={chords.on}
          onChords={chords.toggle}
          listen={canListen ? { open: listening, onPress: () => openOrClose(listening, setListening) } : undefined}
          metronome={{ bpm, open: showMetronome, playing: metroPlaying, onPress: openAbove(showMetronome, setShowMetronome) }}
          onStage={stage.toggle}
          print={{ open: choosingPrint, onPress: openAbove(choosingPrint, setChoosingPrint), button: printButton }}
        />
      </SongTools>
      {printing.editor}
      {question.sheet}
    </main>
  );
}
