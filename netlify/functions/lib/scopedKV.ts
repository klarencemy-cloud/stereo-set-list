import type { KV } from "./kv.js";

export const HQ_DATA = "hq-data/";

export const hqDataPrefix = (hqId: string) => `${HQ_DATA}${hqId}/`;

/**
 * What takes a web address up or along its path: a "." or ".." segment (also written as %2e), a backslash (read as "/"),
 * a "/" or backslash written as %2f or %5c, or a tab or line break (dropped, so it can hide a "..").
 */
const CLIMBS = /(?:^|\/)(?:\.|%2e){1,2}(?:[/?#]|$)|%2f|%5c|[\\\t\r\n]/i;

/** `key`, unless it could lead out of its place: Netlify Blobs puts keys in a web address, where "a/../b" is "b". */
function staysPut(key: string): string {
  if (CLIMBS.test(key)) throw new Error(`The key ${JSON.stringify(key)} leads out of its place`);
  return key;
}

/** `kv` as if it held only the keys under `prefix`, named without it. A key that could lead out from under it is refused. */
export function scopedKV(kv: KV, prefix: string): KV {
  const full = (k: string) => staysPut(`${prefix}${k}`);
  // All async, so that a refused key is a rejected promise, like any other failure of a KV.
  return {
    getText: async (k) => kv.getText(full(k)),
    setText: async (k, v) => kv.setText(full(k), v),
    getTextTagged: async (k) => kv.getTextTagged(full(k)),
    setTextIfMatch: async (k, v, etag) => kv.setTextIfMatch(full(k), v, etag),
    setTextIfNew: async (k, v) => kv.setTextIfNew(full(k), v),
    getBytes: async (k) => kv.getBytes(full(k)),
    setBytes: async (k, v) => kv.setBytes(full(k), v),
    delete: async (k) => kv.delete(full(k)),
    list: async (p) => (await kv.list(full(p))).map((k) => k.slice(prefix.length)),
    getAllText: async (p) => kv.getAllText(full(p)),
  };
}
