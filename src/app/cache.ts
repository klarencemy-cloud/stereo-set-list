/**
 * What songCache and listCache are built on: copies of what the server sent, kept while the app is
 * open so that going back to a page shows it at once instead of a skeleton.
 */

/**
 * A saved copy older than this is fetched again when it is next asked for, so other band members'
 * edits show up. Until the new copy arrives the old one is still shown.
 */
export const CACHE_TTL_MS = 60_000;

export interface Store<K, V> {
  /** The saved copy, whatever its age; undefined if there is none. */
  peek(key: K): V | undefined;
  /** The saved copy while it is fresh, else the server's. */
  load(key: K): Promise<V>;
  /** Always asks the server (once, however many pages ask at the same time) and saves its answer. */
  refresh(key: K): Promise<V>;
  /** Asks with `load` instead, also while the server is being asked already: that answer is then no longer saved. */
  refreshWith(key: K, load: () => Promise<V>): Promise<V>;
  /** Saves a copy this page got from the server itself, such as what a save returned. */
  remember(key: K, value: V): void;
  /** Changes the saved copy, if there is one, without making it any fresher. An answer still on its way is from before the change: it isn't saved. */
  edit(key: K, change: (value: V) => V): void;
  /** Keeps the copy on show but fetches a new one next time. */
  markStale(key: K): void;
  forget(key: K): void;
  clear(): void;
}

export function createStore<K, V>(fetch: (key: K) => Promise<V>): Store<K, V> {
  const saved = new Map<K, { at: number; value: V }>();
  // A load only saves its answer if it is still the one in here: a change, a remember or a clear
  // since it started takes it out (as does a newer load), so an answer from before can't overwrite what came after.
  const loading = new Map<K, Promise<V>>();

  const isFresh = (key: K) => {
    const entry = saved.get(key);
    return !!entry && Date.now() - entry.at <= CACHE_TTL_MS;
  };

  const store: Store<K, V> = {
    peek: (key) => saved.get(key)?.value,
    load: (key) => (isFresh(key) ? Promise.resolve(saved.get(key)!.value) : store.refresh(key)),
    refresh: (key) => loading.get(key) ?? store.refreshWith(key, () => fetch(key)),
    refreshWith(key, load) {
      const promise = load();
      loading.set(key, promise);
      // A failed load is not saved: the copy before it stays, and the next ask tries again.
      promise.then(
        (value) => {
          if (loading.get(key) !== promise) return;
          loading.delete(key);
          saved.set(key, { at: Date.now(), value });
        },
        () => {
          if (loading.get(key) === promise) loading.delete(key);
        },
      );
      return promise;
    },
    remember(key, value) {
      loading.delete(key);
      saved.set(key, { at: Date.now(), value });
    },
    edit(key, change) {
      loading.delete(key);
      const entry = saved.get(key);
      if (entry) saved.set(key, { at: entry.at, value: change(entry.value) });
    },
    markStale(key) {
      loading.delete(key);
      const entry = saved.get(key);
      if (entry) saved.set(key, { at: -Infinity, value: entry.value });
    },
    forget(key) {
      loading.delete(key);
      saved.delete(key);
    },
    clear() {
      loading.clear();
      saved.clear();
    },
  };
  return store;
}

/** Whether copy `a` of a song or gig was stored before `b`. A copy from before versions existed can't tell: false. */
export function isOlder(a: { updatedAt?: string }, b: { updatedAt?: string }): boolean {
  return a.updatedAt !== undefined && b.updatedAt !== undefined && a.updatedAt < b.updatedAt;
}

/** Runs `each` for the ids a Change names; "all" runs `all`. */
export function forEachId(ids: string[] | "all" | undefined, each: (id: string) => void, all: () => void): void {
  if (ids === "all") all();
  else for (const id of ids ?? []) each(id);
}

/**
 * Shows a copy seen before at once (if there is one), then whatever `load` brings. A failed load
 * reports an error only when nothing was shown: with a copy on screen (a weak signal, say) it stays
 * there quietly. Returns the effect's cleanup, which ignores a load that arrives after the page left.
 */
export function showThenRefresh<T>(
  seen: T | undefined,
  load: () => Promise<T>,
  show: (value: T) => void,
  fail: (error: unknown) => void,
): () => void {
  let alive = true;
  if (seen !== undefined) show(seen);
  load().then(
    (value) => alive && show(value),
    (e) => alive && seen === undefined && fail(e),
  );
  return () => {
    alive = false;
  };
}
