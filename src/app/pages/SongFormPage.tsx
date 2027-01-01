import { useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { api, conflictOf, messageOf, saysNotFound } from "../api";
import { PHONE_LAYOUT } from "../media";
import { failureOf } from "../noSignal";
import {
  changesOf, contentOf, formOf, inputOf, isUnsaved, newForm, problemsOf, withImport, withOriginalKey,
  type SongForm, type SongFormBoxes,
} from "../songForm";
import { gigIdFrom, songPath, type SongFormState } from "../components/songInGig";
import { useHere } from "../components/useHere";
import { usePageTitle } from "../components/usePageTitle";
import { useOtherHq } from "../components/useOtherHq";
import { useSend } from "../components/useSend";
import { useQuestion } from "../components/useQuestion";
import { askToDelete } from "../questions";
import { useLastSaid } from "../components/useLastSaid";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useMedia } from "../components/useMedia";
import { KEYS } from "../../shared/transpose";
import ChordSheet from "../components/ChordSheet";
import DeleteButton from "../components/DeleteButton";
import ConflictNotice from "../components/ConflictNotice";
import FieldError from "../components/FieldError";
import { WarnIcon } from "../components/Icons";
import SaveBar from "../components/SaveBar";
import StepButton from "../components/StepButton";
import ReferenceVideosEditor from "../components/ReferenceVideosEditor";
import { SongFormSkeleton } from "../components/Skeleton";
import { MAX_CAPO, type Song } from "../../shared/types";
import { BEATS_PER_BAR, MAX_BPM, MIN_BPM } from "../../shared/metronome";
import { isSpotifyShortLink } from "../../shared/spotify";
import { webLinkFrom } from "../../shared/webLink";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

const ALL_KEYS = KEYS.flatMap((k) => [k, `${k}m`]);

const SPOTIFY_LINK_HELP = "Paste one song's link from Spotify (Share, then Copy Song Link), not an album or playlist.";
const SPOTIFY_SHORT_LINK_HELP =
  "Short spotify.link links can't be read here. Open the song on open.spotify.com or in Spotify on a computer, " +
  "then Share, then Copy Song Link, and paste that.";

/** The chords box's text size, in px. It starts at 16: under that, an iPhone zooms in on the box. */
const EDITOR_SIZE = { start: 16, min: 10, max: 26, step: 2 };

const DELETED = "This song was deleted.";
// Not "deleted" for sure: a link to a song in an HQ they aren't in gets the same answer.
const NOT_FOUND = "This song wasn't found. It may have been deleted, or be in another HQ.";

/** One form for each song: an answer about the song before never lands on the next one's. */
export default function SongFormPage() {
  const { id } = useParams();
  return <SongFormFor key={id} id={id} />;
}

function SongFormFor({ id }: {
  /** Undefined adds one. */
  id: string | undefined;
}) {
  const editing = Boolean(id);
  usePageTitle(editing ? "Edit song" : "Add song");
  // Opened from a song in a gig's setlist: go back there with the gig kept, so Previous/Next still show.
  const [searchParams] = useSearchParams();
  const gigId = gigIdFrom(searchParams);

  const [mode, setMode] = useState<"link" | "paste">(editing ? "paste" : "link");
  // What the boxes hold and what they started from (see songForm.ts); null until the song to edit is here.
  const [form, setForm] = useState<SongForm | null>(() => (id ? null : newForm()));
  const [loadError, setLoadError] = useState("");
  // Save and Delete: never both at once. An import holds neither up.
  const sending = useSend();
  const importing = useSend();
  const [deleting, setDeleting] = useState(false);
  // Phones show one tab of the form at a time (all stay mounted); wide screens show all of it.
  const arrival = useLocation().state as SongFormState | null;
  const [tab, setTab] = useState(arrival?.tab ?? "details");
  const [chordsView, setChordsView] = useState<"write" | "preview">("write");
  // For this visit only.
  const [editorSize, setEditorSize] = useState(EDITOR_SIZE.start);
  const onPhone = useMedia(PHONE_LAYOUT);
  // A bandmate saved the song first: `theirs` is what is stored now, loaded into the form on Reload.
  const [conflict, setConflict] = useState<{ message: string; theirs: Song } | null>(null);
  // Raised by Try again, to load the song once more.
  const [attempt, setAttempt] = useState(0);
  const elsewhere = useOtherHq("songs");
  const here = useHere();
  const heading = useRef<HTMLHeadingElement>(null);
  const pasteButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!id) return;
    setLoadError("");
    let alive = true;
    async function failed(songId: string, e: unknown) {
      // The link may be from another HQ of theirs: then it opens there.
      const open = saysNotFound(e) ? await elsewhere(songId) : null;
      if (alive && !open?.()) setLoadError(saysNotFound(e) ? NOT_FOUND : failureOf(e, "change a song"));
    }
    // Fresh, not a saved offline copy: Save compares against it and sends its version.
    api.getSong(id, { fresh: true }).then(
      (s) => alive && setForm(formOf(s)),
      (e) => void failed(id, e),
    );
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  // Every change starts from the form as it is by then, not as last drawn: an import or a video's title can arrive
  // between the two, and would be lost.
  const change = (boxes: Partial<SongFormBoxes>) => setForm((now) => now && { ...now, ...boxes });

  function doImport() {
    if (!form) return;
    sending.refuse("");
    void importing.send({
      toDo: "import chords",
      work: async () => {
        // Text that isn't a link goes as typed: the server's answer says what it needs.
        const found = await api.importSong(webLinkFrom(form.link) ?? form.link.trim());
        // Nothing is stored until Save.
        setForm((now) => now && withImport(now, found, form));
      },
      explain: () => {
        showTop();
        if (!editing) setMode("paste");
        return undefined;
      },
    });
  }

  const dirty = form !== null && isUnsaved(form);
  const question = useQuestion();
  const { leaveAnyway, leaveSaved } = useUnsavedChanges(dirty, question.ask);
  const problems = form ? problemsOf(form) : [];
  const needsTitle = problems.includes("title");
  const wrongTempo = problems.includes("tempo");
  const wrongLink = problems.includes("link");
  const wrongSpotify = problems.includes("spotify");
  const videoLinkLeft = problems.includes("videoLink");
  const canSave = form !== null && problems.length === 0 && !sending.busy;

  // Said once the answer is in whole: the conflict comes a render before the count that a new notice goes by.
  const said = useLastSaid({ error: sending.error, conflict, times: sending.times }, sending.busy);

  /** Goes on to the song, unless the form was left meanwhile. */
  function goToSong(songId: string): "leaving" | void {
    if (!here.current) return;
    leaveSaved(songPath(songId, gigId));
    return "leaving";
  }

  /** Failures are said at the top of the form, while Save, Import and Delete song can be pressed from anywhere in it. */
  function showTop() {
    if (here.current) window.scrollTo(0, 0);
  }

  function explain(e: unknown): string | null | undefined {
    showTop();
    const theirs = conflictOf<Song>(e);
    if (!theirs) return id && saysNotFound(e) ? DELETED : undefined;
    // Everything typed stays in the form; Reload is the user's choice.
    setConflict({ message: messageOf(e, ""), theirs });
    return null;
  }

  function save() {
    if (!form) return;
    const changes = changesOf(form);
    if (id && Object.keys(changes).length === 0) {
      // Nothing changed: nothing to save (and nothing that could clash with a bandmate's edit).
      goToSong(id);
      return;
    }
    setConflict(null);
    importing.refuse("");
    void sending.send({
      toDo: "save a song",
      work: async () => {
        const song = id ? await api.updateSong(id, changes, form.loaded?.updatedAt) : await api.createSong(inputOf(form));
        return goToSong(song.id);
      },
      explain,
    });
  }

  function askToDeleteSong() {
    if (!id || !form) return;
    const isOriginal = Boolean(form.loaded?.trackId);
    askToDelete(question.ask, {
      name: form.title || "this song",
      text: `${isOriginal ? "This also deletes its recording. " : ""}This cannot be undone.`,
      yes: "Delete song",
      onYes: () => removeSong(id, isOriginal),
    });
  }

  function removeSong(songId: string, isOriginal: boolean) {
    setDeleting(true);
    importing.refuse("");
    void sending.send({
      toDo: "delete a song",
      work: async () => {
        await api.deleteSong(songId);
        if (!here.current) return;
        // Not to a link pressed meanwhile: that can be the deleted song's own page.
        leaveAnyway(isOriginal ? "/tracks" : "/songs");
        return "leaving";
      },
      explain: (e) => {
        setDeleting(false);
        return explain(e);
      },
    });
  }

  const TABS = [
    { key: "details", label: "Details", needsFix: wrongTempo },
    { key: "chords", label: "Chords", needsFix: wrongLink },
    { key: "links", label: "Links", needsFix: wrongSpotify || videoLinkLeft },
  ] as const;
  const panelClass = (key: typeof tab, extra: string) => `form-panel ${extra}${tab === key ? " active" : ""}`;
  // Pasted chords can be written or previewed; an imported sheet only has the preview.
  const showsWrite = mode === "paste";
  const previewShown = !showsWrite || chordsView === "preview";
  const canImport = editing || mode === "link";
  const resize = (by: number) => setEditorSize((n) => Math.min(EDITOR_SIZE.max, Math.max(EDITOR_SIZE.min, n + by)));

  // These go with the button that was pressed: Reload, Try again, and Import once a new song's has failed.
  useFocusOnceGone(said.conflict !== null, heading);
  useFocusOnceGone(loadError !== "", heading);
  useFocusOnceGone(canImport, pasteButton);

  function openTab(key: typeof tab) {
    setTab(key);
    // The tabs stay in sight, so the next one would open halfway down. Until the heading over them (60px) has scrolled
    // away they move with the page, and would go from under the finger.
    if (window.scrollY > 60) window.scrollTo(0, 0);
  }

  const formBar = (
    <SaveBar
      heading={<h1 ref={heading} tabIndex={-1}>{editing ? "Edit song" : "Add song"}</h1>}
      cancel={{ to: id ? songPath(id, gigId) : "/songs" }}
      save={{ onPress: save, disabled: !canSave }}
      unsaved={dirty}
      stops={[
        ...(needsTitle ? ["To save, give the song a title."] : []),
        ...(videoLinkLeft ? ["To save, clear the YouTube link box, or fix the link so its video is added."] : []),
      ]}
    />
  );

  // No fields until the song is here: it would replace anything typed, and saving blanks would write them over the song.
  if (!form) {
    return (
      <main className="page song-form">
        {formBar}
        <OfflineNote loaded={false} />
        {loadError ? (
          <Note kind="bad" action={<button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}>
            {loadError}
          </Note>
        ) : (
          <SongFormSkeleton />
        )}
      </main>
    );
  }

  const content = contentOf(form);

  const link = (
    <div key="link" className="chords-link">
      <div className="import-row">
        <label className="field grow">
          Link
          <input
            className="input"
            type="url"
            value={form.link}
            aria-invalid={wrongLink}
            aria-describedby={wrongLink ? "song-link-error" : undefined}
            onChange={(e) => change({ link: e.target.value })}
            placeholder="https://tabs.ultimate-guitar.com/..."
          />
        </label>
        {canImport && (
          <button type="button" className="btn" onClick={doImport} disabled={!form.link.trim() || importing.busy}>
            {importing.busy ? "Importing..." : "Import"}
          </button>
        )}
      </div>
      {wrongLink && <FieldError id="song-link-error">Paste a web link, or leave this empty.</FieldError>}
    </div>
  );
  const preview = (
    <div key="preview" className={previewShown ? "chords-preview active" : "chords-preview"}>
      {content !== "" ? (
        <>
          <h2>Preview</h2>
          {/* A song can be longer than its box: the arrow keys scroll it once it has the focus. */}
          <div data-testid="preview" className="chords-scroll" tabIndex={0} role="region" aria-label="Preview">
            <ChordSheet content={content} full={false} />
          </div>
        </>
      ) : (
        <div className="empty">
          <p>The preview shows here once there are chords.</p>
        </div>
      )}
    </div>
  );
  // On a phone the Preview stands in the text box's place, so the link comes after it, on the page as with the Tab key.
  const linkAfterPreview = onPhone && showsWrite && previewShown;

  return (
    <main className="page song-form">
      {formBar}
      <OfflineNote loaded={false} />
      {said.conflict && (
        <ConflictNotice
          key={`conflict-${said.times}`}
          message={`${said.conflict.message} Reloading replaces what you typed here.`}
          // An import would land on their version.
          busy={sending.busy || importing.busy}
          onReload={() => {
            setForm(formOf(said.conflict!.theirs));
            setConflict(null);
            sending.refuse("");
            importing.refuse("");
          }}
        />
      )}
      {/* A new one each time, or a screen reader wouldn't say the same words again. */}
      <Note key={`error-${said.times}`} kind="bad">{said.error}</Note>
      <Note kind="bad">{importing.error}</Note>

      <div className="form-tabs" role="tablist" aria-label="Song sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`song-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`song-panel-${t.key}`}
            aria-label={t.needsFix ? `${t.label}, needs fixing` : undefined}
            onClick={() => openTab(t.key)}
          >
            {t.label}
            {t.needsFix && <WarnIcon size={16} />}
          </button>
        ))}
      </div>

      <div className="song-form-grid">
        <div className="song-left">
          <section id="song-panel-details" role="tabpanel" aria-label="Details fields" className={panelClass("details", "panel-details")}>
            <h2>Details</h2>
            <label className="field">
              Title
              <input className="input" value={form.title} onChange={(e) => change({ title: e.target.value })} />
            </label>
            <label className="field">
              Artist
              <input className="input" value={form.artist} onChange={(e) => change({ artist: e.target.value })} />
            </label>
            <div className="field-row">
              <label className="field">
                Original key
                <select
                  className="input"
                  value={form.originalKey}
                  onChange={(e) => {
                    const key = e.target.value;
                    setForm((now) => now && withOriginalKey(now, key));
                  }}
                >
                  <option value="">Choose...</option>
                  {ALL_KEYS.map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                  {form.originalKey && !ALL_KEYS.includes(form.originalKey) && (
                    <option value={form.originalKey}>{form.originalKey}</option>
                  )}
                </select>
              </label>
              <label className="field">
                Capo
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={MAX_CAPO}
                  value={form.capo}
                  onChange={(e) => change({ capo: Math.max(0, Math.min(MAX_CAPO, Number(e.target.value) || 0)) })}
                />
              </label>
            </div>
            <div>
              <div className="field-row">
                <label className="field">
                  Tempo (BPM)
                  <input
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={MIN_BPM}
                    max={MAX_BPM}
                    step={1}
                    value={form.bpm}
                    placeholder="Not set"
                    aria-invalid={wrongTempo}
                    aria-describedby={wrongTempo ? "song-tempo-error" : undefined}
                    onChange={(e) => change({ bpm: e.target.value })}
                  />
                </label>
                <label className="field">
                  Beats per bar
                  <select className="input" value={form.beatsPerBar} onChange={(e) => change({ beatsPerBar: e.target.value })}>
                    <option value="">{"—"}</option>
                    {BEATS_PER_BAR.map((n) => (
                      <option key={n} value={String(n)}>{n}</option>
                    ))}
                  </select>
                </label>
              </div>
              {wrongTempo && (
                <FieldError id="song-tempo-error">{`Tempo must be a whole number from ${MIN_BPM} to ${MAX_BPM}.`}</FieldError>
              )}
            </div>
          </section>

          <section id="song-panel-links" role="tabpanel" aria-label="Links fields" className={panelClass("links", "panel-links")}>
            <h2>Links</h2>
            <div>
              <label className="field">
                Spotify link
                <input
                  className="input"
                  type="url"
                  value={form.spotify}
                  placeholder="https://open.spotify.com/track/..."
                  aria-invalid={wrongSpotify}
                  aria-describedby={wrongSpotify ? "song-spotify-error" : undefined}
                  onChange={(e) => change({ spotify: e.target.value })}
                />
              </label>
              {wrongSpotify && (
                <FieldError id="song-spotify-error">
                  {isSpotifyShortLink(form.spotify) ? SPOTIFY_SHORT_LINK_HELP : SPOTIFY_LINK_HELP}
                </FieldError>
              )}
            </div>
            <ReferenceVideosEditor
              videos={form.videos}
              onVideosChange={(videos) => change({ videos })}
              draft={form.videoLink}
              onDraftChange={(videoLink) => change({ videoLink })}
            />
          </section>

          {editing && (
            <p className={panelClass("details", "danger-zone")}>
              <DeleteButton className="btn danger" label="Delete song" deleting={deleting} blocked={sending.busy} onAsk={askToDeleteSong} />
            </p>
          )}
        </div>

        <section
          id="song-panel-chords"
          role="tabpanel"
          aria-label="Chords fields"
          className={panelClass("chords", showsWrite ? "panel-chords writes" : "panel-chords")}
        >
          <div className="chords-work">
            {!editing && (
              <div className="seg" role="group" aria-label="How to add">
                <button type="button" aria-pressed={mode === "link"} onClick={() => setMode("link")}>
                  Import from link
                </button>
                <button ref={pasteButton} type="button" aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>
                  Paste chords
                </button>
              </div>
            )}
            {showsWrite && (
              <div className="chords-switch">
                <div className="seg" role="group" aria-label="Chords view">
                  <button type="button" aria-pressed={chordsView === "write"} onClick={() => setChordsView("write")}>
                    Write
                  </button>
                  <button type="button" aria-pressed={chordsView === "preview"} onClick={() => setChordsView("preview")}>
                    Preview
                  </button>
                </div>
                <h2>Chords</h2>
                <div className="editor-size" role="group" aria-label="Editor text size">
                  <StepButton label="Smaller editor text" atLimit={editorSize <= EDITOR_SIZE.min} onStep={() => resize(-EDITOR_SIZE.step)}>
                    {"A−"}
                  </StepButton>
                  <StepButton label="Bigger editor text" atLimit={editorSize >= EDITOR_SIZE.max} onStep={() => resize(EDITOR_SIZE.step)}>
                    A+
                  </StepButton>
                </div>
              </div>
            )}
            {showsWrite && (
              <div className={chordsView === "write" ? "chords-write active" : "chords-write"}>
                <label className="field">
                  <span>Chords</span>
                  <textarea
                    className="input sheet-input"
                    // A wide screen has the heading instead of the words above the box.
                    aria-label="Chords"
                    rows={12}
                    wrap="off"
                    style={{ fontSize: `${editorSize}px` }}
                    value={form.chords}
                    onChange={(e) => change({ chords: e.target.value })}
                    placeholder={editing ? "Fix chords here. Leave empty to keep the current chords" : "Paste chords above the lyrics"}
                  />
                </label>
                <p className="muted chords-hint">Chords on their own line, above the words</p>
              </div>
            )}
          </div>
          {/* Beside each other with a key each, so a window that gets wider moves the link box and doesn't make a new one:
              it keeps the focus. */}
          {linkAfterPreview ? [preview, link] : [link, preview]}
        </section>
      </div>
      {question.sheet}
    </main>
  );
}
