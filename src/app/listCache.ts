import { useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { api, onChange } from "./api";
import type { Change } from "./api";
import { CACHE_TTL_MS } from "./songCache";
import type { Gig, SongSummary, Track } from "../shared/types";

/**
 * The lists behind the Gigs, Songs and Original Songs tabs, kept while the app is open so that
 * going back to a tab shows its list at once instead of "Loading…" (and doesn't cost a server call).
 * A list older than CACHE_TTL_MS is still shown, then refreshed in the background so other band
 * members' edits show up.
 */
interface Lists {
  songs: SongSummary[];
  gigs: Gig[];
  tracks: Track[];
}
export type ListName = keyof Lists;

const fetchers: { [N in ListName]: () => Promise<Lists[N]> } = {
  songs: () => api.listSongs(),
  gigs: () => api.listGigs(),
  tracks: () => api.listTracks(),
};

interface Entry<T> {
  at: number;
  value: T;
}

const NAMES: ListName[] = ["songs", "gigs", "tracks"];
const saved: { [N in ListName]?: Entry<Lists[N]> } = {};
const loading: { [N in ListName]?: Promise<Lists[N]> } = {};
// Bumped when a list is forgotten, so a load that was already on its way can't save a list from before.
const generation: Record<ListName, number> = { songs: 0, gigs: 0, tracks: 0 };

const touches = (ids: string[] | "all" | undefined) => ids === "all" || (ids?.length ?? 0) > 0;

/**
 * The lists a change makes stale. Songs and tracks are tied together on the server (an original
 * song is its track: renaming or deleting one changes the other), so either touches both lists.
 * Gigs hold songs only by id: a song taken out of setlists reports that as `setlists`.
 */
export function staleLists(change: Change): ListName[] {
  const out: ListName[] = [];
  const songsOrTracks = touches(change.songs) || touches(change.tracks);
  if (songsOrTracks) out.push("songs");
  if (touches(change.setlists)) out.push("gigs");
  if (songsOrTracks) out.push("tracks");
  return out;
}

// api.ts reports every successful change; a page that is open keeps what it shows.
onChange((change) => forgetLists(staleLists(change)));

function forgetLists(names: ListName[]): void {
  for (const name of names) {
    generation[name]++;
    delete saved[name];
    delete loading[name];
  }
}

export function clearLists(): void {
  forgetLists(NAMES);
}

/** The saved list, fresh or not; undefined if there is none. */
export function peekList<N extends ListName>(name: N): Lists[N] | undefined {
  return (saved[name] as Entry<Lists[N]> | undefined)?.value;
}

function isFresh(name: ListName): boolean {
  const entry = saved[name];
  return !!entry && Date.now() - entry.at <= CACHE_TTL_MS;
}

/** Asks the server for the list (once, however many pages ask at the same time) and saves it. */
function fetchList<N extends ListName>(name: N): Promise<Lists[N]> {
  const pending = loading[name] as Promise<Lists[N]> | undefined;
  if (pending) return pending;
  const gen = generation[name];
  const promise = fetchers[name]() as Promise<Lists[N]>;
  (loading as Record<N, Promise<Lists[N]>>)[name] = promise;
  const done = () => {
    if (loading[name] === promise) delete loading[name];
  };
  promise.then((value) => {
    done();
    if (gen === generation[name]) (saved as Record<N, Entry<Lists[N]>>)[name] = { at: Date.now(), value };
  }, done);
  return promise;
}

/** The saved list while it is fresh, else the server's (for pages that only read a list, not show it as theirs). */
export function loadList<N extends ListName>(name: N): Promise<Lists[N]> {
  return isFresh(name) ? Promise.resolve(peekList(name) as Lists[N]) : fetchList(name);
}

export interface ListState<T> {
  /** null until the first load arrives. */
  list: T | null;
  setList: Dispatch<SetStateAction<T | null>>;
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
      fetchList(name).then(
        (value) => {
          setList(value);
          setError("");
        },
        (e: Error) => setError(e.message),
      ),
    [name],
  );

  useEffect(() => {
    if (isFresh(name)) return;
    if (peekList(name) === undefined) {
      reload();
      return;
    }
    // Something is on screen already: refresh it quietly, and keep it if the refresh fails.
    fetchList(name).then(setList, () => {});
  }, [name, reload]);

  return { list, setList, error, reload };
}
