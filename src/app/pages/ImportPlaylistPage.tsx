import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { PlaylistTrack } from "../../shared/playlist";
import { songIdsOf, songsOver } from "../../shared/setlist";
import type { SetlistItem, Song } from "../../shared/types";
import { api, messageOf } from "../api";
import { randomId } from "../device";
import { giveFocus } from "../keepFocus";
import { touchScreen } from "../media";
import { LEAVE_SONGS } from "../questions";
import GigLead from "../components/GigLead";
import { SONGS_ADDED, songCountText } from "../components/gigSongs";
import { ChevronLeftIcon } from "../components/Icons";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";
import PlaylistImport from "../components/PlaylistImport";
import SaveBar from "../components/SaveBar";
import SaveNotice from "../components/SaveNotice";
import { GigLeadSkeleton, ImportPlaylistSkeleton } from "../components/Skeleton";
import TooManySongs from "../components/TooManySongs";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useHere } from "../components/useHere";
import { useLastSaid } from "../components/useLastSaid";
import { usePageTitle } from "../components/usePageTitle";
import { useQuestion } from "../components/useQuestion";
import { useShownGig } from "../components/useShownGig";
import { useUnsavedChanges } from "../components/useUnsavedChanges";

const TITLE = "Import Playlist";

/** Adds the songs of a playlist to the end of a gig's setlist. */
export default function ImportPlaylistPage() {
  const { id = "" } = useParams();
  return <ImportPlaylistFor key={id} id={id} />;
}

function ImportPlaylistFor({ id }: { id: string }) {
  usePageTitle(TITLE);
  /** Names this opening of the page to the server, the same with every try. */
  const [importId] = useState(randomId);
  const [ticked, setTicked] = useState<PlaylistTrack[]>([]);
  const [cover, setCover] = useState("");
  /** A list was pasted, or a tick changed. */
  const [chosen, setChosen] = useState(false);
  /** Add was pressed: from then on leaving asks while anything is ticked, until it worked. */
  const [tried, setTried] = useState(false);
  const [adding, setAdding] = useState(false);
  /** Why the songs themselves couldn't be made. Why the setlist didn't save is shown's own. */
  const [importFailed, setImportFailed] = useState({ error: "", times: 0 });
  const question = useQuestion(id);
  const { shown, gig, songs, setlist, items, refreshSongs, addSongs } = useShownGig(id, adding || question.open);
  const here = useHere();

  const heading = useRef<HTMLHeadingElement>(null);
  const linkBox = useRef<HTMLInputElement>(null);
  // In the box it would open a touch screen's keyboard over the page.
  const start = () => (touchScreen() ? heading.current : (linkBox.current ?? heading.current));
  useEffect(() => giveFocus(start()), []);
  useFocusOnceGone(!gig, start);

  // A save shows its change at once: until it worked, the ticked songs stay as they were ticked.
  const setlistThere = useLastSaid(setlist, adding);
  const count = useLastSaid(ticked.length, adding);
  const { leaveSaved } = useUnsavedChanges(chosen || (tried && count > 0), question.ask, LEAVE_SONGS);
  const failed = useLastSaid(
    [
      { from: "setlist", ...(shown.failures.setlist ?? { error: "", times: 0, conflict: null }) },
      { from: "import", ...importFailed, conflict: null },
    ].filter((failure) => failure.error),
    adding,
  );
  useFocusOnceGone(failed.some((failure) => failure.conflict), heading);

  // Where the gig's own way back leads goes with each way to it.
  const { state } = useLocation();
  const toGig = `/gigs/${id}`;
  const top = (
    <div className="page-bar">
      <Link className="back-link" to={toGig} state={state}>
        <ChevronLeftIcon />
        Back to gig
      </Link>
    </div>
  );

  if (!gig) {
    const title = <h1 ref={heading} tabIndex={-1}>{TITLE}</h1>;
    return (
      <main className="page wide-page import-page">
        {top}
        <OfflineNote loaded={!shown.loadError} />
        <div className="save-head">
          {shown.loadError ? title : <GigLeadSkeleton>{title}</GigLeadSkeleton>}
        </div>
        {shown.loadError ? <Note kind="bad">{shown.loadError}</Note> : <ImportPlaylistSkeleton />}
        {question.sheet}
      </main>
    );
  }

  const busy = adding || shown.saving;

  /** Adds the ticked tracks to the end of the setlist. */
  async function add() {
    setTried(true);
    setAdding(true);
    setImportFailed(({ times }) => ({ error: "", times }));
    shown.retry("setlist");
    try {
      let added: Song[];
      try {
        added = await api.importSongs(ticked, importId);
      } catch (e) {
        setImportFailed(({ times }) => ({ error: messageOf(e, "Could not import the playlist."), times: times + 1 }));
        return;
      }
      addSongs(added);
      // Left without saving meanwhile.
      if (!here.current) return;
      const present = songIdsOf(setlist);
      const fresh = added.filter((s) => !present.includes(s.id));
      const next: SetlistItem[] = [...setlist, ...fresh.map((s) => ({ type: "song" as const, songId: s.id }))];
      // The server uses it only if the gig still has no photo by then.
      const offer = cover ? { spotifyCover: cover } : {};
      const saved = await shown.save({ setlist: next, ...offer }, "Could not save the setlist.", "setlist");
      if (saved && here.current) leaveSaved(toGig, { replace: true, state: { ...state, ...SONGS_ADDED } });
    } finally {
      setAdding(false);
    }
  }

  function reload() {
    shown.reload();
    setImportFailed(({ times }) => ({ error: "", times }));
    refreshSongs();
  }

  return (
    <main className="page wide-page import-page">
      {top}
      <OfflineNote />
      <SaveBar
        heading={<GigLead gig={gig} title={TITLE} heading={heading} count={songIdsOf(items).length} />}
        cancel={{ to: toGig, state }}
        save={{
          onPress: () => void add(),
          disabled: busy || count === 0 || songsOver(count, setlistThere) > 0,
          text: count === 0 ? "Add songs" : `Add ${songCountText(count)}`,
        }}
      >
        {/* A new one each time, or a screen reader wouldn't say the same words again. */}
        {failed.map(({ from, error, times, conflict }) => (
          // No Reload while songs are added: they would be added to the setlist it started from, and saved over theirs.
          <SaveNotice key={`${from}${times}`} error={error} conflict={conflict} onReload={reload} busy={busy} />
        ))}
        <TooManySongs tickedCount={count} setlist={setlistThere} />
      </SaveBar>
      <PlaylistImport
        page
        songs={songs}
        setlist={setlistThere}
        hasPhoto={!!gig.cover}
        onTicked={setTicked}
        onCover={setCover}
        onChosen={setChosen}
        disabled={busy}
        linkBox={linkBox}
      />
      {question.sheet}
    </main>
  );
}
