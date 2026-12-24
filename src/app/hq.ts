import { loadPage } from "./loadPage";

// Which HQ this tab has open. Every address of band data is built from it, here and nowhere else.

/** Where this phone remembers the HQ to open. */
export const HQ_KEY = "stereo-set:hq";

/**
 * Read once, when the page loads: a switch in another tab must not send this tab's changes to the other band. Only
 * openFirstHq sets it later, when there was none.
 */
let openHq = rememberedHqId();

/** The HQ the next page load opens, which another tab may have changed since this one loaded. */
export function rememberedHqId(): string | null {
  try {
    return localStorage.getItem(HQ_KEY) || null;
  } catch {
    return null; // storage blocked: as on a new phone
  }
}

export function currentHqId(): string | null {
  return openHq;
}

/** Where `path` ("/covers/c1") is in an HQ that need not be the open one. */
export function addressIn(hqId: string, path: string): string {
  return `/api/hq/${encodeURIComponent(hqId)}${path}`;
}

/** Where `path` ("/songs") is in the open HQ. Throws when none is open. */
export function hqAddress(path: string): string {
  if (openHq === null) throw new Error("No HQ is open.");
  return addressIn(openHq, path);
}

function remember(id: string): void {
  try {
    localStorage.setItem(HQ_KEY, id);
  } catch {
    // Storage blocked: the page still opens, with no HQ remembered.
  }
}

/** Opens an HQ in this page load, which began with none. One that is open already stays, so asking again is harmless. */
export function openFirstHq(id: string): void {
  if (openHq !== null) return;
  openHq = id;
  remember(id);
}

/** Said when goToHq couldn't. */
export const CANT_SWITCH = "This phone couldn't switch HQ. Free some storage and try again.";

/**
 * Opens an HQ at `to`, as a new page load, so nothing of the HQ before it stays in memory. False when this phone can't
 * keep the choice, and would open the old one again: nothing is loaded then.
 */
export function goToHq(id: string, to = "/"): boolean {
  remember(id);
  if (rememberedHqId() !== id) return false;
  loadPage(to, "assign");
  return true;
}

/** Stops opening this tab's HQ on the next page load. One that another tab switched to since stays. */
export function forgetHq(): void {
  try {
    if (localStorage.getItem(HQ_KEY) === openHq) localStorage.removeItem(HQ_KEY);
  } catch {
    // Storage blocked: nothing is remembered.
  }
}
