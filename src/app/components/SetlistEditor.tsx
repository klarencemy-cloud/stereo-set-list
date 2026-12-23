import { useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { itemKey, reorderByKeys, songIdsOf } from "../../shared/setlist";
import AddSongsPicker from "./AddSongsPicker";
import { dragAnnouncements } from "./dragAnnouncements";
import SortableRow from "./SortableRow";
import type { SetlistItem, SongSummary } from "../../shared/types";
import { shownBandKey } from "./useSpelling";
import { CloseIcon, PlusIcon } from "./Icons";

interface Props {
  items: SetlistItem[];
  songs: Map<string, SongSummary>;
  busy: boolean;
  /** Saves the new setlist; resolves true when the save succeeded. */
  onChange: (items: SetlistItem[]) => Promise<boolean>;
}

/**
 * A text box that only reports a change when it loses focus and the trimmed text differs.
 * What the user typed stays in the box until the save succeeds, so a failed save can be retried.
 */
function BlurField({
  label,
  value,
  maxLength,
  allowEmpty,
  disabled,
  placeholder,
  onCommit,
}: {
  label: string;
  value: string;
  maxLength: number;
  allowEmpty: boolean;
  disabled: boolean;
  placeholder?: string;
  onCommit: (text: string) => Promise<boolean>;
}) {
  // null means "show the saved value"; a string is the user's unsaved text.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="input"
      aria-label={label}
      value={draft ?? value}
      maxLength={maxLength}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={() => {
        if (draft === null) return;
        const t = draft.trim();
        if (t === value || (!t && !allowEmpty)) {
          setDraft(null);
          return;
        }
        setDraft(t);
        void onCommit(t).then((ok) => {
          if (ok) setDraft(null);
        });
      }}
    />
  );
}

export default function SetlistEditor({ items, songs, busy, onChange }: Props) {
  const remove = (i: number) => onChange(items.filter((_, j) => j !== i));
  const replace = (i: number, item: SetlistItem) => onChange(items.map((x, j) => (j === i ? item : x)));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || busy) return;
    const next = reorderByKeys(items, String(active.id), String(over.id));
    if (next) onChange(next);
  }

  function addBreak() {
    const sets = items.filter((x) => x.type === "break").length + 1;
    onChange([...items, { type: "break", id: crypto.randomUUID(), label: `Set ${sets + 1}` }]);
  }

  const inSetlist = new Set(songIdsOf(items));
  const available = [...songs.values()]
    .filter((s) => !inSetlist.has(s.id))
    .sort((a, b) => a.title.localeCompare(b.title));

  /** What each row is called when it is moved or removed: a song this phone hasn't loaded goes by its number. */
  let count = 0;
  const names = items.map((item) => {
    if (item.type === "break") return item.label;
    count++;
    return songs.get(item.songId)?.title ?? `song ${count}`;
  });

  let songNumber = 0;
  return (
    <>
      <h3 className="add-songs-heading">Add songs</h3>
      <AddSongsPicker
        songs={available}
        busy={busy}
        onAdd={(ids) => onChange([...items, ...ids.map((songId): SetlistItem => ({ type: "song", songId }))])}
      />
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{ announcements: dragAnnouncements(items.map((item, i) => ({ id: itemKey(item), name: names[i] }))) }}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={items.map(itemKey)} strategy={verticalListSortingStrategy}>
          <ul className="list">
            {items.map((item, i) => {
              const buttons = (
                <button
                  type="button"
                  className="icon-btn remove-btn"
                  aria-label={`Remove ${names[i]}`}
                  disabled={busy}
                  onClick={() => remove(i)}
                >
                  <CloseIcon size={18} />
                </button>
              );
              if (item.type === "break") {
                return (
                  <SortableRow
                    key={itemKey(item)}
                    id={itemKey(item)}
                    dragLabel={`Drag ${names[i]}`}
                    disabled={busy}
                    className="setlist-break"
                  >
                    <span className="grow">
                      <BlurField
                        label={`Label for ${item.label}`}
                        value={item.label}
                        maxLength={100}
                        allowEmpty={false}
                        disabled={busy}
                        onCommit={(label) => replace(i, { ...item, label })}
                      />
                    </span>
                    {buttons}
                  </SortableRow>
                );
              }
              const song = songs.get(item.songId);
              songNumber++;
              // A bandmate's new song this phone hasn't loaded: it keeps its place, and can be moved or taken out.
              if (!song) {
                return (
                  <SortableRow key={itemKey(item)} id={itemKey(item)} dragLabel={`Drag ${names[i]}`} disabled={busy}>
                    <span className="grow setlist-line">
                      <span className="setlist-num">{`${songNumber}.`}</span>{" "}
                      <span className="setlist-title muted">A song not loaded on this phone yet</span>
                    </span>
                    {buttons}
                  </SortableRow>
                );
              }
              return (
                <SortableRow key={itemKey(item)} id={itemKey(item)} dragLabel={`Drag ${names[i]}`} disabled={busy}>
                  {/* Read as "1. Title — Key: A", as in the setlist view; the key shows as a chip. */}
                  <span className="grow setlist-line">
                    <span className="setlist-num">{`${songNumber}.`}</span>{" "}
                    <span className="setlist-title">{song.title}</span>
                    {song.bandKey && (
                      <span className="key-chip">
                        <span className="sr-only"> — Key: </span>
                        {shownBandKey(song)}
                      </span>
                    )}
                  </span>
                  {buttons}
                  <span className="setlist-note-edit">
                    <BlurField
                      label={`Note for ${song.title}`}
                      value={item.note ?? ""}
                      maxLength={200}
                      allowEmpty
                      disabled={busy}
                      placeholder="Note (optional)"
                      onCommit={(note) => {
                        const { note: _old, ...rest } = item;
                        return replace(i, note ? { ...rest, note } : rest);
                      }}
                    />
                  </span>
                </SortableRow>
              );
            })}
          </ul>
        </SortableContext>
      </DndContext>
      <button type="button" className="btn add-break" disabled={busy} onClick={addBreak}>
        <PlusIcon size={18} />
        Add set break
      </button>
    </>
  );
}
