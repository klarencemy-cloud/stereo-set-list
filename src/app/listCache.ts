import { useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { api, onChange } from "./api";
import type { Change } from "./api";
import { createStore, showThenRefresh } from "./cache";
import type { CalendarEvent, Category } from "../shared/calendar";
import type { Gig, SongSummary, Track } from "../shared/types";

/**
 * The lists behind the Gigs, Calendar, Songs and Original Songs tabs, kept while the app is open so that
 * going back to a tab shows its list at once instead of a skeleton (and doesn't cost a server call).
 * A list that is old, or that a save made out of date, is still shown, then refreshed quietly.
 */
interface Lists {
  songs: SongSummary[];
  gigs: Gig[];
  tracks: Track[];
  events: CalendarEvent[];
  categories: Category[];
}
export type ListName = keyof Lists;

const NAMES: ListName[] = ["songs", "gigs", "tracks", "events", "categories"];
const fetchers: { [N in ListName]: () => Promise<Lists[N]> } = {
  songs: () => api.listSongs(),
  gigs: () => api.listGigs(),
  tracks: () => api.listTracks(),
  events: () => api.listEvents(),
  categories: () => api.listCategories(),
};
const lists = createStore<ListName, Lists[ListName]>((name) => fetchers[name]());

const touches = (ids: string[] | "all" | undefined) => ids === "all" || (ids?.length ?? 0) > 0;

/**
 * The lists a change makes out of date. Songs and band recordings are tied together on the server
 * (an original song is its band recording: renaming or deleting one changes the other), so either
 * touches both lists. Gigs hold songs only by id: a song taken out of setlists reports that as `setlists`.
 */
export function staleLists(change: Change): ListName[] {
  const songsOrTracks = touches(change.songs) || touches(change.tracks);
  const stale: Record<ListName, boolean> = {
    songs: songsOrTracks,
    tracks: songsOrTracks,
    gigs: touches(change.setlists),
    events: touches(change.events),
    categories: touches(change.categories),
  };
  return NAMES.filter((name) => stale[name]);
}

// api.ts reports every successful change. The old list stays on show (minus anything deleted)
// until the new one arrives; a page that is open keeps what it shows.
onChange((change) => {
  for (const name of NAMES) {
    const gone = new Set(change.deleted?.[name] ?? []);
    if (gone.size > 0) lists.edit(name, (rows) => (rows as { id: string }[]).filter((row) => !gone.has(row.id)) as typeof rows);
  }
  for (const name of staleLists(change)) lists.markStale(name);
});

export function clearLists(): void {
  lists.clear();
}

/** The saved list, however old; undefined if there is none. */
export function peekList<N extends ListName>(name: N): Lists[N] | undefined {
  return lists.peek(name) as Lists[N] | undefined;
}

/** The saved list while it is fresh, else the server's. */
export function loadList<N extends ListName>(name: N): Promise<Lists[N]> {
  return lists.load(name) as Promise<Lists[N]>;
}

/** Always asks the server, and keeps its answer for the other pages. */
export function refreshList<N extends ListName>(name: N): Promise<Lists[N]> {
  return lists.refresh(name) as Promise<Lists[N]>;
}

/** Changes the saved list, if there is one, e.g. to put in a row a save sent back. */
export function editList<N extends ListName>(name: N, change: (rows: Lists[N]) => Lists[N]): void {
  lists.edit(name, change as unknown as (rows: Lists[ListName]) => Lists[ListName]);
}

/** Puts `row` in place of the saved list's row with its id (if the list has one). */
export function replaceRow<N extends ListName>(name: N, row: Lists[N][number]): void {
  editList(name, (rows) => rows.map((r) => (r.id === row.id ? row : r)) as Lists[N]);
}

export interface ListState<T> {
  /** null until the first load arrives. */
  list: T | null;
  setList: Dispatch<SetStateAction<T | null>>;
  /** Why the list couldn't be loaded, when there is no list to show. */
  error: string;
  /** Asks the server again, e.g. after this page changed something. */
  reload: () => Promise<void>;
}

/** The named list for a page: the saved one at once if there is one, refreshed when it is old. */
export function useList<N extends ListName>(name: N): ListState<Lists[N]> {
  const [list, setList] = useState<Lists[N] | null>(() => peekList(name) ?? null);
  const [error, setError] = useState("");

  const reload = useCallback(
    () =>
      refreshList(name).then(
        (value) => {
          setList(value);
          setError("");
        },
        (e: Error) => setError(e.message),
      ),
    [name],
  );

  useEffect(
    () => showThenRefresh(peekList(name), () => loadList(name), setList, (e) => setError((e as Error).message)),
    [name],
  );

  return { list, setList, error, reload };
}
