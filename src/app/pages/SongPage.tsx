import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { loadSetlist, loadSong, peekSong, prefetchSong, rememberSong } from "../songCache";
import { showThenRefresh } from "../cache";
import type { Song, SongInput } from "../../shared/types";
import { transposeContent } from "../../shared/sheet";
import { spellKey, transposeKey, usesFlats } from "../../shared/transpose";
import { useSpelling } from "../components/useSpelling";
import ChordSheet from "../components/ChordSheet";
import TrackPlayer from "../components/TrackPlayer";
import ExternalLink from "../components/ExternalLink";
import OriginalRecording from "../components/OriginalRecording";
import ReferenceVideos from "../components/ReferenceVideos";
import TransposeControl from "../components/TransposeControl";
import SaveNotice from "../components/SaveNotice";
import { useAutoscroll } from "../components/useAutoscroll";
import { useWakeLock } from "../components/useWakeLock";
import { useSongSpeed } from "../components/useSongSpeed";
import { useStageMode } from "../components/useStageMode";
import { useFontSize } from "../components/useFontSize";
import { useVersionedRecord } from "../components/useVersionedRecord";
import { useSwipe } from "../components/useSwipe";
import { useShowChords } from "../components/useShowChords";
import { PrintLyricsChoice, usePrintLyrics } from "../components/PrintLyrics";
import PrintEditor from "../components/PrintEditor";
import type { PrintJob } from "../components/PrintEditor";
import SongMetronome from "../components/SongMetronome";
import StageView from "../components/StageView";
import type { MetroSession } from "../../shared/metronome";
import { songTempo } from "../../shared/song";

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
}
const NO_NEIGHBOURS: Neighbours = { prev: null, next: null, breaks: [], title: null, place: null };

/** Navigation state asking stage to open the song on its last slide (moving back from the song after it). */
interface StageState {
  stageAt?: "end";
}

export default function SongPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const gigId = searchParams.get("gig");
  const [neighbours, setNeighbours] = useState<Neighbours>(NO_NEIGHBOURS);
  const [setlistNote, setSetlistNote] = useState<string | null>(null);
  // The key change and the metronome's tempo save both save through this one copy.
  const songSave = useVersionedRecord<Song, Partial<SongInput>>(api.updateSong, { onStored: rememberSong });
  const song = songSave.record;
  // Loading the song, or a key that can't be transposed. Save errors (and any conflict) are songSave's own.
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const speed = useSongSpeed(id);
  const stage = useStageMode();
  const [showTranspose, setShowTranspose] = useState(false);
  const chords = useShowChords();
  const printer = usePrintLyrics();
  const [choosingPrint, setChoosingPrint] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [showMetronome, setShowMetronome] = useState(false);
  // For the pill's live dot: checked once when the song opens, then kept up to date by the open panel.
  const [metroSession, setMetroSession] = useState<MetroSession | null>(null);

  useEffect(() => {
    let alive = true;
    // Moving between songs reuses this component: start each one fresh, at the top.
    songSave.load(null);
    setError(null);
    setRunning(false);
    setShowTranspose(false);
    setChoosingPrint(false);
    setPrintJob(null);
    setShowMetronome(false);
    setMetroSession(null);
    window.scrollTo?.(0, 0);
    api.getMetronome(id).then(
      (a) => alive && setMetroSession(a.session),
      () => {
        // Only the live dot depends on this; the panel checks again when opened.
      },
    );
    // A song fetched before (even long ago) shows straight away, with no loading screen;
    // loadSong then brings a newer copy if this one is old.
    const stopLoading = showThenRefresh(
      peekSong(id),
      () => loadSong(id),
      songSave.load,
      (e) => setError(e instanceof ApiError ? e.message : "Could not load this song."),
    );
    return () => {
      alive = false;
      stopLoading();
    };
  }, [id]);

  // Opened from a gig's setlist: work out the neighbouring songs.
  useEffect(() => {
    setNeighbours(NO_NEIGHBOURS);
    setSetlistNote(null);
    if (!gigId) return;
    let alive = true;
    loadSetlist(gigId).then(
      ({ ids, notes, breaksAfter, titles }) => {
        if (!alive) return;
        const i = ids.indexOf(id);
        if (i === -1) return;
        setSetlistNote(notes[id] ?? null);
        const prev = ids[i - 1] ?? null;
        const next = ids[i + 1] ?? null;
        setNeighbours({
          prev,
          next,
          breaks: breaksAfter[id] ?? [],
          title: titles[id] ?? null,
          place: { at: i + 1, of: ids.length },
        });
        // Fetch the neighbours now so Next and Previous open instantly.
        if (next) prefetchSong(next);
        if (prev) prefetchSong(prev);
      },
      () => {
        // Navigation is a convenience; the song itself still works without it.
      },
    );
    return () => {
      alive = false;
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

  // Autoscroll moves the page, which stage covers: stop it on the way in.
  useEffect(() => {
    if (stage.on) setRunning(false);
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

  let content = song.content;
  let keyUnknown = false;
  try {
    content = transposeContent(song.content, song.originalKey, song.bandKey, spelling);
  } catch {
    // A stored key we can't read: show the sheet as written rather than crash.
    keyUnknown = true;
  }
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

  return (
    <main className="page song-page">
      {exitStage}
      <h1 className="song-title">{song.title}</h1>
      {song.artist && (
        <p className="song-by">
          <span className="muted">by</span> <strong>{song.artist}</strong>
        </p>
      )}
      <div className="pill-row">
        <button type="button" className="pill pill-yellow" onClick={() => setRunning((r) => !r)}>
          <span aria-hidden="true">{running ? "\u23f8" : "\u25b6"}</span> Autoscroll
        </button>
        <button type="button" className="pill" onClick={speed.cycle}>
          {`Speed: ${speed.speed}`}
        </button>
        <div className="pill pill-split" role="group" aria-label="Text size">
          <button type="button" aria-label="Smaller text" disabled={!font.canShrink} onClick={font.smaller}>
            {"A−"}
          </button>
          <button type="button" aria-label="Bigger text" disabled={!font.canGrow} onClick={font.bigger}>
            A+
          </button>
        </div>
        <button type="button" className="pill" aria-expanded={showTranspose} onClick={() => setShowTranspose((v) => !v)}>
          Transpose
        </button>
        {/* Shows this phone's spelling for the song; only this phone changes, so it never saves. */}
        <button
          type="button"
          className="pill"
          aria-label={showsFlats ? "Show sharps" : "Show flats"}
          onClick={toggleSpelling}
        >
          {showsFlats ? "♭" : "♯"}
        </button>
        <button type="button" className="pill" aria-pressed={!chords.on} onClick={chords.toggle}>
          {chords.on ? "Chords: on" : "Chords: off"}
        </button>
        <button type="button" className="pill" aria-pressed={stage.on} onClick={stage.toggle}>
          Stage
        </button>
        <button type="button" className="pill" aria-expanded={choosingPrint} onClick={() => setChoosingPrint((v) => !v)}>
          Print lyrics
        </button>
        <button
          type="button"
          className="pill"
          aria-expanded={showMetronome}
          onClick={() => setShowMetronome((v) => !v)}
        >
          {metroSession?.running && <span className="live-dot" aria-hidden="true" />}
          Metronome
          {tempo.bpm !== null && ` · ${tempo.bpm}`}
          {metroSession?.running && <span className="sr-only"> (playing)</span>}
        </button>
        <Link className="pill" to={`/songs/${song.id}/edit${gigId ? `?gig=${encodeURIComponent(gigId)}` : ""}`}>Edit</Link>
      </div>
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
          onSession={setMetroSession}
          onSaveTempo={(tempo) => songSave.save(tempo, "Could not save the tempo.")}
          saving={songSave.saving}
        />
      )}
      {showTranspose && <TransposeControl bandKey={shownKey} onChange={transpose} busy={songSave.saving} />}
      {/* One save message for the song, whichever save failed (the key or the metronome's tempo). */}
      <SaveNotice error={songSave.error} conflict={songSave.conflict} onReload={songSave.reload} />
      {error && <p role="alert" className="error">{error}</p>}
      {setlistNote && <p className="setlist-note" role="note">{setlistNote}</p>}
      <p className="song-info">
        <span>Key: <strong>{shownKey}</strong></span>
        {" \u00b7 "}
        <span>{song.capo > 0 ? `Capo: ${song.capo}` : "No capo"}</span>
        {source && (
          <>
            {" \u00b7 "}
            <ExternalLink href={source}>Source</ExternalLink>
          </>
        )}
      </p>
      {keyUnknown && <p className="muted key-note">{KEY_UNKNOWN}</p>}
      {song.trackId && <TrackPlayer key={song.trackId} trackId={song.trackId} />}
      {/* Copies saved before links existed have no spotifyTrackId: no player, the same as "". */}
      {/* On stage only the chords show: neither player. */}
      {!stage.on && song.spotifyTrackId && (
        <OriginalRecording key={song.spotifyTrackId} spotifyTrackId={song.spotifyTrackId} />
      )}
      {/* Keyed by song, so the next song in a gig starts closed on its own first video. */}
      {!stage.on && song.referenceVideos && song.referenceVideos.length > 0 && (
        <ReferenceVideos key={song.id} videos={song.referenceVideos} />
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
      {(neighbours.prev || neighbours.next) && (
        <nav className="song-nav" aria-label="Setlist">
          {neighbours.prev ? (
            <Link className="pill" to={`/songs/${neighbours.prev}?gig=${gigId}`}>
              <span aria-hidden="true">{"←"}</span> Previous song
            </Link>
          ) : <span />}
          {neighbours.next ? (
            <Link className="pill pill-yellow" to={`/songs/${neighbours.next}?gig=${gigId}`}>
              Next song <span aria-hidden="true">{"→"}</span>
            </Link>
          ) : <span />}
        </nav>
      )}
      {printJob && <PrintEditor job={printJob} onClose={() => setPrintJob(null)} />}
    </main>
  );
}
