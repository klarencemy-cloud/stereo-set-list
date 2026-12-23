import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";

/** What a screen reader says while one of `rows` (in the order shown) is moved: its name and place, never its id. */
export function dragAnnouncements(rows: { id: string; name: string }[]): Announcements {
  const indexOf = (id: UniqueIdentifier) => rows.findIndex((r) => r.id === id);
  const nameOf = (id: UniqueIdentifier) => rows[indexOf(id)]?.name ?? "";
  const place = (id: UniqueIdentifier) => `${indexOf(id) + 1} of ${rows.length}`;
  const back = (id: UniqueIdentifier) => `${nameOf(id)} is back where it was, ${place(id)}.`;
  return {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, ${place(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)}, ${place(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${nameOf(active.id)}, ${place(over.id)}.` : back(active.id)),
    onDragCancel: ({ active }) => back(active.id),
  };
}
