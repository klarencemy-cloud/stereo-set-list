import { useEffect, useRef, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { api } from "../api";
import { LIMITS, MAX_REFERENCE_VIDEOS, type ReferenceVideo } from "../../shared/types";
import { youtubeVideoFrom } from "../../shared/youtube";
import { dragAnnouncements } from "./dragAnnouncements";
import FieldError from "./FieldError";
import SortableRow from "./SortableRow";

const LINK_HELP = "Paste one video's link from YouTube (Share, then Copy link), not a playlist or channel.";
const BLOCKED = "This video can't play inside the page; it will open on YouTube instead.";
// Only a warning: YouTube can wrongly say "not found" (to a server it doesn't trust, say), and that must never block a video.
const MISSING = "YouTube couldn't find this video. Check the link is right; if it is, keep it.";
// How long typing has to stop before a typed link is checked: checked sooner, a link would be added the moment
// its video id was complete, cutting off a start time still being typed.
const TYPING_PAUSE_MS = 800;

interface Props {
  videos: ReferenceVideo[];
  onVideosChange: (videos: ReferenceVideo[]) => void;
  /** What is in the link box. The form won't save while it holds a link that isn't in the list yet. */
  draft: string;
  onDraftChange: (text: string) => void;
}

/**
 * The edit form's reference videos: paste a YouTube link and it joins the list with YouTube's title,
 * which can be changed. Drag to reorder; the top one is what the song page plays first.
 */
export default function ReferenceVideosEditor({ videos, onVideosChange, draft, onDraftChange }: Props) {
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  // What YouTube said was wrong with a video (it can't play in the page, or it wasn't found), warned about
  // until the form closes. Not saved: an owner can allow playing on other sites later, so the song page always tries.
  const [warnings, setWarnings] = useState<ReadonlyMap<string, string>>(() => new Map());
  const typing = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(typing.current), []);
  // Only the latest pasted link may add itself: an earlier lookup that answers late is ignored.
  const latest = useRef(0);
  // The list as it is now, for a lookup that finishes after other changes.
  const current = useRef(videos);
  current.current = videos;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  /** A paste (or autofill) arrives all at once and is checked straight away; typing waits for a pause. */
  function changed(text: string) {
    const typed = text.length === draft.length + 1 && text.startsWith(draft);
    onDraftChange(text);
    clearTimeout(typing.current);
    ++latest.current;
    setChecking(false);
    setProblem("");
    if (typed) typing.current = setTimeout(() => void check(text), TYPING_PAUSE_MS);
    else void check(text);
  }

  async function check(text: string) {
    const call = ++latest.current;
    if (!text.trim()) return;
    const link = youtubeVideoFrom(text);
    if (!link) return setProblem(LINK_HELP);
    if (current.current.some((v) => v.videoId === link.videoId)) return setProblem("That video has already been added.");
    setProblem("");
    setChecking(true);
    // Not being able to ask YouTube doesn't stop the video being added: its title is left to type.
    const found = await api.lookupVideo(link.videoId).catch(() => ({ status: "unknown" as const }));
    if (call !== latest.current) return;
    setChecking(false);
    if (current.current.some((v) => v.videoId === link.videoId)) return setProblem("That video has already been added.");
    const warning = found.status === "blocked" ? BLOCKED : found.status === "missing" ? MISSING : "";
    if (warning) setWarnings((w) => new Map(w).set(link.videoId, warning));
    onVideosChange([...current.current, { ...link, title: found.status === "ok" ? found.title : "" }]);
    onDraftChange("");
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = videos.findIndex((v) => v.videoId === active.id);
    const to = videos.findIndex((v) => v.videoId === over.id);
    if (from >= 0 && to >= 0) onVideosChange(arrayMove(videos, from, to));
  }

  const full = videos.length >= MAX_REFERENCE_VIDEOS;
  return (
    <fieldset className="field reference-videos-editor">
      <legend>Reference videos</legend>
      {videos.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements: dragAnnouncements(videos.map((v, i) => ({ id: v.videoId, name: v.title || `Video ${i + 1}` }))) }}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={videos.map((v) => v.videoId)} strategy={verticalListSortingStrategy}>
            <ul className="list">
              {videos.map((v, i) => (
                <SortableRow key={v.videoId} id={v.videoId} dragLabel={`Drag video ${i + 1}`} disabled={false}>
                  <span className="grow">
                    <input
                      className="input"
                      aria-label={`Video title ${i + 1}`}
                      value={v.title}
                      maxLength={LIMITS.videoTitle}
                      placeholder={`Reference video ${i + 1}`}
                      onChange={(e) => onVideosChange(videos.map((x) => (x === v ? { ...x, title: e.target.value } : x)))}
                    />
                    {warnings.has(v.videoId) && (
                      <span className="muted reference-video-warning">{warnings.get(v.videoId)}</span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    aria-label={`Remove video ${i + 1}`}
                    onClick={() => onVideosChange(videos.filter((x) => x !== v))}
                  >
                    Remove
                  </button>
                </SortableRow>
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      {full ? (
        <p className="muted">{`A song can have up to ${MAX_REFERENCE_VIDEOS} videos. Remove one to add another.`}</p>
      ) : (
        <label className="field">
          YouTube link
          <input
            className="input"
            type="url"
            value={draft}
            placeholder="https://youtu.be/..."
            aria-invalid={problem !== ""}
            aria-describedby={problem ? "song-video-error" : undefined}
            onChange={(e) => changed(e.target.value)}
          />
        </label>
      )}
      {checking && <p className="muted">Asking YouTube about the video...</p>}
      {problem && <FieldError id="song-video-error">{problem}</FieldError>}
    </fieldset>
  );
}
