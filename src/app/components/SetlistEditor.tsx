import { useEffect, useRef, useState } from "react";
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
import { itemKey, reorderByKeys } from "../../shared/setlist";
import AddSongsPicker, { songsToAdd, tickedAmong, type useTicks } from "./AddSongsPicker";
import BottomSheet from "./BottomSheet";
import { useMedia } from "./useMedia";
import { PHONE_LAYOUT } from "../media";
import { dragAnnouncements } from "./dragAnnouncements";
import SortableRow from "./SortableRow";
import { LIMITS } from "../../shared/types";
import type { SetlistItem, SongSummary } from "../../shared/types";
import NoSongsYet from "./NoSongsYet";
import KeyChip from "./KeyChip";
import { useFocusOnceGone } from "./useFocusOnceGone";
import { pressUnless } from "../off";
import { CloseIcon, PlusIcon } from "./Icons";

interface Props {
  items: SetlistItem[];
  songs: Map<string, SongSummary>;
  busy: boolean;
  /** Held by the page, which asks before songs that are ticked and not added are lost. */
  ticks: ReturnType<typeof useTicks>;
  /** Reports the edited setlist. Nothing is saved here: the page holds it until Save setlist. */
  onChange: (items: SetlistItem[]) => void;
}

/**
 * A text box whose words count as they are typed: leaving the page asks about them, also while the cursor is still in it.
 * What counts is the text without spaces around it, or, for a box that can't be empty, what it held before. Once left,
 * the box shows that.
 */
function TypedBox({
  label,
  value,
  maxLength,
  allowEmpty,
  disabled,
  placeholder,
  onChange,
}: {
  /** The box's name, from what it held before the typing, so that it doesn't change under the fingers. */
  label: (held: string) => string;
  value: string;
  maxLength: number;
  allowEmpty: boolean;
  disabled: boolean;
  placeholder?: string;
  onChange: (text: string) => void;
}) {
  // null means "show `value`"; a string is what is being typed.
  const [typing, setTyping] = useState<{ text: string; held: string } | null>(null);
  return (
    <input
      className="input"
      aria-label={label(typing?.held ?? value)}
      value={typing?.text ?? value}
      maxLength={maxLength}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => {
        const text = e.target.value;
        const held = typing?.held ?? value;
        setTyping({ text, held });
        const counts = text.trim() || (allowEmpty ? "" : held);
        if (counts !== value) onChange(counts);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={() => setTyping(null)}
    />
  );
}

export default function SetlistEditor({ items, songs, busy, ticks, onChange }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const breakButton = useRef<HTMLButtonElement>(null);
  /** Where the row that was last taken out stood. */
  const gone = useRef<number | null>(null);
  function remove(i: number) {
    gone.current = i;
    onChange(items.filter((_, j) => j !== i));
  }
  // To the X of the row that took its place, so that the keyboard goes on from there.
  useFocusOnceGone(items.length, () => {
    const at = gone.current;
    gone.current = null;
    if (at === null) return null;
    const rest = list.current?.querySelectorAll<HTMLElement>(".remove-btn") ?? [];
    return rest[Math.min(at, rest.length - 1)] ?? breakButton.current;
  });
  /** The rows just added: they go to the end, so the last comes into sight, and they stand out for a moment. */
  const [fresh, setFresh] = useState<string[]>([]);
  useEffect(() => {
    if (fresh.length) [...(list.current?.querySelectorAll(".fresh") ?? [])].at(-1)?.scrollIntoView?.({ block: "center" });
  }, [fresh]);
  const rowClass = (item: SetlistItem, own = "") => (fresh.includes(itemKey(item)) ? `${own} fresh`.trim() : own || undefined);

  // Add songs is beside the list, on a phone in a sheet over it.
  const phone = useMedia(PHONE_LAYOUT);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (!phone) setAdding(false);
  }, [phone]);

  function add(added: SetlistItem[]) {
    onChange([...items, ...added]);
    setFresh(added.map(itemKey));
    setAdding(false);
  }
  const replace = (i: number, item: SetlistItem) => onChange(items.map((x, j) => (j === i ? item : x)));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || busy) return;
    const next = reorderByKeys(items, String(active.id), String(over.id));
    if (!next) return;
    setFresh([]);
    onChange(next);
  }

  function addBreak() {
    const sets = items.filter((x) => x.type === "break").length + 1;
    add([{ type: "break", id: crypto.randomUUID(), label: `Set ${sets + 1}` }]);
  }

  const available = songsToAdd(songs, items);
  const ticked = tickedAmong(ticks[0].picked, available).length;

  /** What each row is called when it is moved or removed: a song this phone hasn't loaded goes by its number. */
  let count = 0;
  const names = items.map((item) => {
    if (item.type === "break") return item.label;
    count++;
    return songs.get(item.songId)?.title ?? `song ${count}`;
  });

  const picker = (
    <AddSongsPicker
      songs={available}
      setlist={items}
      busy={busy}
      ticks={ticks}
      primary={phone}
      onAdd={(ids) => add(ids.map((songId): SetlistItem => ({ type: "song", songId })))}
    />
  );

  let songNumber = 0;
  return (
    <div className="setlist-columns">
      <div>
        <p className="muted edit-hint">Drag the handle to reorder. Nothing changes until Save works.</p>
        {phone && (
          <button type="button" className="btn add-open" aria-haspopup="dialog" {...pressUnless(busy, () => setAdding(true))}>
            <PlusIcon size={18} />
            {/* The sheet is shut: that songs in it are ticked and not added shows here. */}
            {ticked ? `Add songs (${ticked} ticked)` : "Add songs"}
          </button>
        )}
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements: dragAnnouncements(items.map((item, i) => ({ id: itemKey(item), name: names[i] }))) }}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={items.map(itemKey)} strategy={verticalListSortingStrategy}>
            {items.every((item) => item.type === "break") && <NoSongsYet />}
            <ul className="list setlist-edit" ref={list}>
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
                      className={rowClass(item, "setlist-break")}
                    >
                      <span className="grow">
                        <TypedBox
                          label={(held) => `Label for ${held}`}
                          value={item.label}
                          maxLength={LIMITS.breakLabel}
                          allowEmpty={false}
                          disabled={busy}
                          onChange={(label) => replace(i, { ...item, label })}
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
                    <SortableRow key={itemKey(item)} id={itemKey(item)} dragLabel={`Drag ${names[i]}`} disabled={busy} className={rowClass(item)}>
                      <span className="grow setlist-line">
                        <span className="setlist-num">{`${songNumber}.`}</span>{" "}
                        <span className="setlist-title muted">A song not loaded on this phone yet</span>
                      </span>
                      {buttons}
                    </SortableRow>
                  );
                }
                return (
                  <SortableRow key={itemKey(item)} id={itemKey(item)} dragLabel={`Drag ${names[i]}`} disabled={busy} className={rowClass(item)}>
                    {/* Read as "1. Title — Key: A", as in the setlist view; the key shows as a chip. */}
                    <span className="grow setlist-line">
                      <span className="setlist-num">{`${songNumber}.`}</span>{" "}
                      <span className="setlist-title">{song.title}</span>
                      <KeyChip song={song} />
                    </span>
                    {buttons}
                    <span className="setlist-note-edit">
                      <TypedBox
                        label={() => `Note for ${song.title}`}
                        value={item.note ?? ""}
                        maxLength={LIMITS.note}
                        allowEmpty
                        disabled={busy}
                        placeholder="Note (optional)"
                        onChange={(note) => {
                          const { note: _old, ...rest } = item;
                          replace(i, note ? { ...rest, note } : rest);
                        }}
                      />
                    </span>
                  </SortableRow>
                );
              })}
            </ul>
          </SortableContext>
        </DndContext>
        <button type="button" ref={breakButton} className="btn add-break" disabled={busy} onClick={addBreak}>
          <PlusIcon size={18} />
          Add set break
        </button>
      </div>
      {!phone && (
        <aside className="card add-side" aria-labelledby="add-songs-title">
          <h2 id="add-songs-title">Add songs</h2>
          {picker}
        </aside>
      )}
      {phone && adding && (
        <BottomSheet title="Add songs" className="add-sheet" onClose={() => setAdding(false)}>
          {picker}
        </BottomSheet>
      )}
    </div>
  );
}
