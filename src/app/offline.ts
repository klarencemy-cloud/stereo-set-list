import { api } from "./api";

export const NOT_READY = "Offline mode is still setting up. Reload the page and try again.";

/** Starts the offline service worker. Only in a production build: in dev it would cache Vite's modules. */
export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  if (!import.meta.env.PROD) {
    // Dev serves HTML at /sw.js, so a worker left over from an earlier production build on this
    // address can never update and keeps answering from stale saved copies. Remove it.
    void removeLeftoverWorkers();
    return;
  }
  navigator.serviceWorker.register("/sw.js").catch(() => {
    // Offline mode is a bonus; the site works without it.
  });
}

async function removeLeftoverWorkers(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    if (regs.length === 0) return;
    await Promise.all(regs.map((r) => r.unregister()));
    for (const name of await caches.keys()) {
      if (name.startsWith("stereo-set-")) await caches.delete(name);
    }
    // The page is still controlled by the old worker until it reloads.
    window.location.reload();
  } catch {
    // Nothing to clean up, or the browser refused: dev still works.
  }
}

export function canSaveOffline(): boolean {
  return "serviceWorker" in navigator;
}

/**
 * Whether the service worker really kept a copy of `path`: an answer that couldn't be stored (storage full) still
 * reaches the page, so loading it proves nothing.
 */
async function isKept(path: string): Promise<boolean> {
  if (typeof caches === "undefined") return true;
  return (await caches.match(path)) !== undefined;
}

/**
 * Loads everything about a gig but its songs, so the service worker keeps a copy: the gig list, the gig, its cover
 * photo and the song list. Returns the ids of the gig's songs that still exist, in setlist order.
 */
async function saveGigShell(gigId: string): Promise<string[]> {
  if (!navigator.serviceWorker?.controller) throw new Error(NOT_READY);
  // Ask the browser not to clear the saved copies when space runs low (ignored if refused).
  navigator.storage?.persist?.().catch(() => {});
  const [, gig, all] = await Promise.all([api.listGigs(), api.getGig(gigId), api.listSongs()]);
  // Without it the gig shows the band logo offline, so a failure doesn't count against the save.
  if (gig.cover) await api.getCover(gig.cover).catch(() => {});
  // Without either of these the gig can't open offline, whatever songs are saved.
  for (const path of [`/api/gigs/${gigId}`, "/api/songs"]) if (!(await isKept(path))) throw new Error("Not enough storage.");
  const exists = new Set(all.map((s) => s.id));
  return gig.songIds.filter((sid) => exists.has(sid));
}

/**
 * For the stage PDF, which loads (and so saves) the songs itself: saves the rest of the gig for offline. False when
 * this device can't save for offline or the gig failed to load.
 */
export async function saveGigWithoutSongs(gigId: string): Promise<boolean> {
  try {
    await saveGigShell(gigId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads everything a gig needs so the service worker keeps a copy: the gig list, the gig, its cover
 * photo, the song list and each song in the setlist. Songs load one at a time, since signal at a
 * venue is often weak.
 */
export async function saveGigForOffline(gigId: string): Promise<{ saved: number; total: number }> {
  const ids = await saveGigShell(gigId);
  let saved = 0;
  for (const id of ids) {
    try {
      await api.getSong(id, { fresh: true });
      if (await isKept(`/api/songs/${id}`)) saved++;
    } catch {
      // Counted as not saved; the user can try again.
    }
  }
  return { saved, total: ids.length };
}

/** What a Save for offline button says after: `ok` false for a failure, shown as an alert. */
export interface OfflineSaveReport {
  ok: boolean;
  text: string;
}

/** How a Save for offline went, in the words every Save for offline button shows: its result, or what it threw. */
export function offlineSaveReport(outcome: { saved: number; total: number } | { error: unknown }): OfflineSaveReport {
  if ("error" in outcome) {
    const { error } = outcome;
    return { ok: false, text: error instanceof Error && error.message === NOT_READY ? NOT_READY : "Could not save for offline." };
  }
  const { saved, total } = outcome;
  return {
    ok: true,
    text:
      saved === total
        ? `Saved ${saved} ${saved === 1 ? "song" : "songs"} for offline.`
        : `Saved ${saved} of ${total} songs. Try again with better signal.`,
  };
}
