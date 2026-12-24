import { shownKey } from "./keys.js";
import type { KV } from "./kv.js";

/** How many times a conditional write is re-applied to a record that changed under it before giving up. */
export const WRITE_ATTEMPTS = 20;
/** Nor is it tried again after this long: a host ends a request that takes too long, without an answer. */
const WRITE_MS = 4000;
/** The longest pause before the second try; it doubles with each one, up to the limit. */
const FIRST_PAUSE_MS = 10;
const MAX_PAUSE_MS = 250;

/** What the wait between two tries is made of. Tests put their own in, so they neither wait nor depend on chance. */
export const waiting = {
  pause: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  random: Math.random,
  now: () => performance.now(),
};

/** The JSON record stored at `key`, or null. */
export async function readJson<T>(kv: KV, key: string): Promise<T | null> {
  const t = await kv.getText(key);
  return t === null ? null : (JSON.parse(t) as T);
}

export async function writeJson(kv: KV, key: string, value: unknown): Promise<void> {
  await kv.setText(key, JSON.stringify(value));
}

/** Every JSON record under `prefix`. */
export async function readAll<T>(kv: KV, prefix: string): Promise<T[]> {
  return (await kv.getAllText(prefix)).map((t) => JSON.parse(t) as T);
}

/**
 * Read, change, write, without losing someone else's write in between: the write only lands if
 * the record is unchanged since it was read (an atomic etag check in Blobs), otherwise it reads
 * again and re-applies `change`, after a short pause of random length, so that many saving at once don't stay in step
 * and keep getting in each other's way. `change` returns null to leave the record alone, or throws to stop.
 * Resolves null when the record doesn't exist.
 */
export async function modify<T>(kv: KV, key: string, change: (cur: T) => T | null): Promise<T | null> {
  const start = waiting.now();
  for (let attempt = 1; ; attempt++) {
    const got = await kv.getTextTagged(key);
    if (!got) return null;
    const cur = JSON.parse(got.value) as T;
    const next = change(cur);
    if (next === null) return cur;
    if (await kv.setTextIfMatch(key, JSON.stringify(next), got.etag)) return next;
    const pause = waiting.random() * Math.min(MAX_PAUSE_MS, FIRST_PAUSE_MS * 2 ** (attempt - 1));
    if (attempt === WRITE_ATTEMPTS || waiting.now() - start + pause > WRITE_MS) {
      throw new Error(`${shownKey(key)} kept changing while saving`);
    }
    await waiting.pause(pause);
  }
}
