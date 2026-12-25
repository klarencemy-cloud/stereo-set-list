import { useCallback, useEffect, useRef, useState } from "react";
import { api, onChange } from "./api";
import type { Change } from "./api";
import { createStore, showThenRefresh } from "./cache";
import { failureOf } from "./noSignal";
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
const fetchers: { [N in ListName]: (opts?: { fresh?: boolean }) => Promise<Lists[N]> } = {
  songs: () => api.listSongs(),
  gigs: () => api.listGigs(),
  tracks: () => api.listTracks(),
  events: (opts) => api.listEvents(opts),
  categories: (opts) => api.listCategories(opts),
};
/** What a page can't do without its list, for failureOf. */
const toSee: Record<ListName, string> = {
  songs: "see the songs",
  gigs: "see the gigs",
  tracks: "see the original songs",
  events: "see the events",
  categories: "see the categories",
};
const lists = createStore<ListName, Lists[ListName]>((name) => fetchers[name]());

/** A page that is open and shows a list. */
interface OpenPage {
  apply(change: (rows: Lists[ListName]) => Lists[ListName]): void;
  /** To be called when asking the server: what it returns shows the answer, unless the page has something newer by then. */
  ask(): (rows: Lists[ListName]) => void;
}
const openPages: { [N in ListName]: Set<OpenPage> } = {
  songs: new Set(), gigs: new Set(), tracks: new Set(), events: new Set(), categories: new Set(),
};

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

// api.ts reports every change that made lists out of date. The old list stays on show (minus anything deleted)
// until the new one arrives; a page that is open keeps what it shows.
onChange((change) => {
  for (const name of NAMES) {
    const gone = change.deleted?.[name] ?? [];
    if (gone.length > 0) lists.edit(name, (rows) => gone.reduce(withoutRow, rows as { id: string }[]) as typeof rows);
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

/**
 * The server's list for a form, whose Save compares against it: never a copy the service worker saved, nor the answer
 * to something asked before. The saved list and the open pages get it too, unless the list changed meanwhile.
 */
export async function loadFresh<N extends "events" | "categories">(name: N): Promise<Lists[N]> {
  const answers = [...openPages[name]].map((page) => page.ask());
  const rows = (await lists.refreshWith(name, () => fetchers[name]({ fresh: true }))) as Lists[N];
  for (const show of answers) show(rows);
  return rows;
}

/** `rows` with `row` in place of the one with its id, if there is one. */
export const withRowIfThere = <T extends { id: string }>(rows: readonly T[], row: T): T[] => rows.map((r) => (r.id === row.id ? row : r));

/** `rows` with `row` in place of the one with its id, or else as the last. */
export const withRow = <T extends { id: string }>(rows: readonly T[], row: T): T[] =>
  rows.some((r) => r.id === row.id) ? withRowIfThere(rows, row) : [...rows, row];

/** `rows` without the one with this id. */
export const withoutRow = <T extends { id: string }>(rows: readonly T[], id: string): T[] => rows.filter((r) => r.id !== id);

/**
 * Changes a list everywhere it is: the saved one and the one on every open page. Where there is none yet, none is made.
 * The only way for the rest of the app to change a list, so that it can't change one and forget the other. (What api.ts
 * reports as deleted leaves only the saved list: see onChange above.) An answer asked for before it is ignored in both.
 */
export function changeList<N extends ListName>(name: N, change: (rows: Lists[N]) => Lists[N]): void {
  const changeRows = change as unknown as (rows: Lists[ListName]) => Lists[ListName];
  lists.edit(name, changeRows);
  for (const page of openPages[name]) page.apply(changeRows);
}

export interface ListState<T> {
  /** null until the first load arrives. */
  list: T | null;
  /** Why the list couldn't be loaded, when there is no list to show. */
  error: string;
  /** Asks the server again, e.g. after this page changed something. Quiet when it fails while a list is showing. */
  reload: () => Promise<void>;
}

/** The named list for a page: the saved one at once if there is one, refreshed when it is old. */
export function useList<N extends ListName>(name: N): ListState<Lists[N]> {
  const [list, setShown] = useState<Lists[N] | null>(() => peekList(name) ?? null);
  const [error, setError] = useState("");
  // Asks and changes are numbered in the order they happen; `shownFrom` is the number of what shows now.
  const latest = useRef(0);
  const shownFrom = useRef(0);
  const showing = useRef(list !== null);

  const ask = useCallback(() => {
    const mine = ++latest.current;
    return (rows: Lists[ListName]) => {
      if (mine < shownFrom.current) {
        // With no list to apply it to, the change that overtook this answer shows nowhere yet.
        if (!showing.current) void reload();
        return;
      }
      shownFrom.current = mine;
      showing.current = true;
      setShown(rows as Lists[N]);
    };
  }, [name]);

  // Before the effect that loads, which shows the saved list again: so no change falls between the two.
  useEffect(() => {
    const page: OpenPage = {
      ask,
      apply(change) {
        shownFrom.current = ++latest.current;
        setShown((now) => now && (change(now) as Lists[N]));
      },
    };
    openPages[name].add(page);
    return () => void openPages[name].delete(page);
  }, [name, ask]);

  const fail = useCallback((e: unknown) => setError(failureOf(e, toSee[name])), [name]);

  const reload = useCallback(() => {
    const show = ask();
    return refreshList(name).then(
      (rows) => {
        show(rows);
        setError("");
      },
      fail,
    );
  }, [name, ask]);

  useEffect(
    () => showThenRefresh(peekList(name), () => loadList(name), ask(), fail),
    [name, ask],
  );

  return { list, error: list ? "" : error, reload };
}
