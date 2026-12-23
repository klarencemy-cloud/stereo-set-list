/*
 * A browser keeps this phone's settings per web address, so a new address can't see what the old one saved. The old
 * address links to the new one with those settings after a "#", the part of a link browsers never send to a server.
 */

const OURS = "stereo-set:";
export const MOVE_HASH = "#move=";

/** A link to `newAddress` that carries every setting this app keeps on this phone, each exactly as it is stored. */
export function moveLink(newAddress: string, storage: Storage): string {
  const settings: Record<string, string> = {};
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      const value = key?.startsWith(OURS) ? storage.getItem(key) : null;
      if (key !== null && value !== null) settings[key] = value;
    }
  } catch {
    // Storage blocked: the link still leads to the new address.
  }
  return `${newAddress}/${MOVE_HASH}${encodeURIComponent(JSON.stringify(settings))}`;
}

/**
 * Stores the settings a move link brought (`hash` is the address's "#" part) and returns how many. What this address
 * already has is kept. A damaged link, or one carrying anything that isn't this app's setting, stores none of that.
 */
export function receiveMove(hash: string, storage: Storage): number {
  if (!hash.startsWith(MOVE_HASH)) return 0;
  let stored = 0;
  try {
    const settings: unknown = JSON.parse(decodeURIComponent(hash.slice(MOVE_HASH.length)));
    if (typeof settings !== "object" || settings === null) return 0;
    for (const [key, value] of Object.entries(settings)) {
      if (!key.startsWith(OURS) || typeof value !== "string" || storage.getItem(key) !== null) continue;
      storage.setItem(key, value);
      stored++;
    }
  } catch {
    // A damaged link, or storage blocked or full: the app opens with what was stored so far.
  }
  return stored;
}
