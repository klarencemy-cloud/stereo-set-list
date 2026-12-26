import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, conflictOf, messageOf, saysNotFound } from "../api";
import { failureOf } from "../noSignal";
import {
  changesOf, contentOf, formOf, inputOf, isUnsaved, newForm, problemsOf, withImport, withOriginalKey,
  type SongForm, type SongFormBoxes,
} from "../songForm";
import { gigIdFrom, songPath } from "../components/songInGig";
import { useHere } from "../components/useHere";
import { usePageTitle } from "../components/usePageTitle";
import { useOtherHq } from "../components/useOtherHq";
import { useSend } from "../components/useSend";
import { useQuestion } from "../components/useQuestion";
import { askToDelete } from "../questions";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import { KEYS } from "../../shared/transpose";
import ChordSheet from "../components/ChordSheet";
import DeleteButton from "../components/DeleteButton";
import ConflictNotice from "../components/ConflictNotice";
import FieldError from "../components/FieldError";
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
  // Phones show one tab of the form at a time (all stay mounted); wide screens show all three columns.
  const [tab, setTab] = useState<"details" | "chords" | "links">("details");
  const [chordsView, setChordsView] = useState<"write" | "preview">("write");
  // The chords box's text size, for this visit only. It starts at 16: under that, an iPhone zooms in on the box.
  const [editorSize, setEditorSize] = useState(16);
  // A bandmate saved the song first: `theirs` is what is stored now, loaded into the form on Reload.
  const [conflict, setConflict] = useState<{ message: string; theirs: Song } | null>(null);
  // Raised by Try again, to load the song once more.
  const [attempt, setAttempt] = useState(0);
  const elsewhere = useOtherHq("songs");
  const here = useHere();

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

  /** Goes on to the song, unless the form was left meanwhile. */
  function goToSong(songId: string): "leaving" | void {
    if (!here.current) return;
    leaveSaved(songPath(songId, gigId));
    return "leaving";
  }

  function explain(e: unknown): string | null | undefined {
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

  const formBar = (
    <div className="form-bar">
      <Link className="btn quiet" to={id ? songPath(id, gigId) : "/songs"}>
        Cancel
      </Link>
      <h1>{editing ? "Edit song" : "Add song"}</h1>
      <button
        type="button"
        className="btn primary"
        disabled={!canSave}
        aria-describedby={needsTitle ? "song-needs-title" : undefined}
        onClick={save}
      >
        Save
      </button>
    </div>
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

  return (
    <main className="page song-form">
      {formBar}
      <OfflineNote loaded={false} />
      {dirty && <p className="unsaved-note">Not saved yet</p>}
      {needsTitle && <p id="song-needs-title" className="muted">To save, give the song a title.</p>}

      {conflict && (
        <ConflictNotice
          message={`${conflict.message} Reloading replaces what you typed here.`}
          // An import would land on their version.
          busy={sending.busy || importing.busy}
          onReload={() => {
            setForm(formOf(conflict.theirs));
            setConflict(null);
            sending.refuse("");
            importing.refuse("");
          }}
        />
      )}
      <Note kind="bad">{sending.error}</Note>
      <Note kind="bad">{importing.error}</Note>
      {videoLinkLeft && (
        <p className="muted">To save, clear the YouTube link box, or fix the link so its video is added.</p>
      )}

      <div className="form-tabs" role="tablist" aria-label="Song sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`song-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`song-panel-${t.key}`}
            className={t.needsFix ? "needs-fix" : ""}
            aria-label={t.needsFix ? `${t.label}, needs fixing` : undefined}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.needsFix && <span className="tab-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>

      <div className="song-form-grid">
        <section id="song-panel-details" role="tabpanel" aria-label="Details fields" className={panelClass("details", "panel-details")}>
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
          {editing && (
            <p className="danger-zone">
              <DeleteButton className="btn danger" label="Delete song" deleting={deleting} blocked={sending.busy} onAsk={askToDeleteSong} />
            </p>
          )}
        </section>

        <section id="song-panel-links" role="tabpanel" aria-label="Links fields" className={panelClass("links", "panel-links")}>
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
          <ReferenceVideosEditor
            videos={form.videos}
            onVideosChange={(videos) => change({ videos })}
            draft={form.videoLink}
            onDraftChange={(videoLink) => change({ videoLink })}
          />
        </section>

        <section id="song-panel-chords" role="tabpanel" aria-label="Chords fields" className={panelClass("chords", "panel-chords")}>
          <div className="chords-tools">
            {!editing && (
              <div className="seg" role="group" aria-label="How to add">
                <button type="button" aria-pressed={mode === "link"} onClick={() => setMode("link")}>
                  Import from link
                </button>
                <button type="button" aria-pressed={mode === "paste"} onClick={() => setMode("paste")}>
                  Paste chords
                </button>
              </div>
            )}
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
              {(mode === "link" || editing) && (
                <button type="button" className="btn" onClick={doImport} disabled={!form.link.trim() || importing.busy}>
                  {importing.busy ? "Importing..." : "Import"}
                </button>
              )}
            </div>
            {wrongLink && <FieldError id="song-link-error">Paste a web link, or leave this empty.</FieldError>}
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
                <div className="tool-group" role="group" aria-label="Editor text size">
                  <button
                    type="button"
                    aria-label="Smaller editor text"
                    disabled={editorSize <= 10}
                    onClick={() => setEditorSize((n) => Math.max(10, n - 2))}
                  >
                    {"A−"}
                  </button>
                  <button
                    type="button"
                    aria-label="Bigger editor text"
                    disabled={editorSize >= 26}
                    onClick={() => setEditorSize((n) => Math.min(26, n + 2))}
                  >
                    A+
                  </button>
                </div>
              </div>
            )}
          </div>
          {showsWrite && (
            <div className={chordsView === "write" ? "chords-write active" : "chords-write"}>
              <label className="field">
                Chords
                <textarea
                  className="input sheet-input"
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
          <div className={previewShown ? "chords-preview active" : "chords-preview"}>
            {content !== "" ? (
              <section>
                <h2>Preview</h2>
                <div data-testid="preview">
                  <ChordSheet content={content} full={false} />
                </div>
              </section>
            ) : (
              <p className="muted">The preview shows here once there are chords.</p>
            )}
          </div>
        </section>
      </div>
      {question.sheet}
    </main>
  );
}
