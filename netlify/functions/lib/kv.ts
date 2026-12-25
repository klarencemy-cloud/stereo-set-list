import { getStore } from "@netlify/blobs";
import { shownKey } from "./keys.js";

export interface KV {
  getText(k: string): Promise<string | null>;
  setText(k: string, v: string): Promise<void>;
  /** The value plus a tag that changes on every write, for `setTextIfMatch`. */
  getTextTagged(k: string): Promise<{ value: string; etag: string } | null>;
  /** Writes only if the value still has `etag`. Resolves false, writing nothing, if it was changed or deleted since. */
  setTextIfMatch(k: string, v: string, etag: string): Promise<boolean>;
  /** Writes only if nothing is stored under the key yet. Resolves false, writing nothing, if something is. */
  setTextIfNew(k: string, v: string): Promise<boolean>;
  getBytes(k: string): Promise<ArrayBuffer | null>;
  setBytes(k: string, v: ArrayBuffer): Promise<void>;
  delete(k: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  /** The value of every text key under `prefix`, in key order: one read for a whole list where the store can. */
  getAllText(prefix: string): Promise<string[]>;
}

/** getAllText for a store with no way to read many values at once: each key on its own, together. */
export async function readEach(kv: Pick<KV, "list" | "getText">, prefix: string): Promise<string[]> {
  const keys = (await kv.list(prefix)).sort();
  const values = await Promise.all(keys.map((k) => kv.getText(k)));
  return values.filter((v) => v !== null);
}

export function memoryKV(): KV {
  const m = new Map<string, string | ArrayBuffer>();
  const etags = new Map<string, string>();
  let writes = 0;
  const put = (k: string, v: string | ArrayBuffer) => {
    m.set(k, v);
    etags.set(k, `"${++writes}"`);
  };
  return {
    async getText(k) {
      const v = m.get(k);
      return typeof v === "string" ? v : null;
    },
    async setText(k, v) {
      put(k, v);
    },
    async getTextTagged(k) {
      const v = m.get(k);
      return typeof v === "string" ? { value: v, etag: etags.get(k)! } : null;
    },
    async setTextIfMatch(k, v, etag) {
      if (!m.has(k) || etags.get(k) !== etag) return false;
      put(k, v);
      return true;
    },
    async setTextIfNew(k, v) {
      if (m.has(k)) return false;
      put(k, v);
      return true;
    },
    async getBytes(k) {
      const v = m.get(k);
      return v instanceof ArrayBuffer ? v.slice(0) : null;
    },
    async setBytes(k, v) {
      put(k, v.slice(0));
    },
    async delete(k) {
      m.delete(k);
      etags.delete(k);
    },
    async list(prefix) {
      return [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    getAllText(prefix) {
      return readEach(this, prefix);
    },
  };
}

/**
 * With no options, the functions' store. With a site id and token, the same store opened from
 * outside Netlify (the copy script), where strong reads aren't available.
 */
export function blobsKV(opts?: { siteID: string; token: string }): KV {
  // Strong consistency: a write must be visible to the very next read (transpose, setlist edits, uploads).
  const store = opts
    ? getStore({ name: "band", siteID: opts.siteID, token: opts.token })
    : getStore({ name: "band", consistency: "strong" });
  return {
    async getText(k) {
      return (await store.get(k, { type: "text" })) ?? null;
    },
    async setText(k, v) {
      await store.set(k, v);
    },
    async getTextTagged(k) {
      const r = await store.getWithMetadata(k, { type: "text" });
      if (!r) return null;
      if (r.etag) return { value: r.data, etag: r.etag };
      // The local Blobs server (netlify dev) sends no etag on a read, but its listing has one and its
      // conditional writes check it. The etag is taken before the value is read again: a write in
      // between makes the etag stale, so the conditional write fails and is retried, never lost.
      const { blobs } = await store.list({ prefix: k });
      const etag = blobs.find((b) => b.key === k)?.etag;
      // Without an etag the conditional write below can't be made safe, so fail loudly instead.
      if (!etag) throw new Error(`blob store returned no etag for ${shownKey(k)}`);
      const value = await store.get(k, { type: "text" });
      return value === null ? null : { value, etag };
    },
    async setTextIfMatch(k, v, etag) {
      // Atomic on the Blobs side: the write lands only if nobody wrote the key since it was read.
      return (await store.set(k, v, { onlyIfMatch: etag })).modified;
    },
    async setTextIfNew(k, v) {
      return (await store.set(k, v, { onlyIfNew: true })).modified;
    },
    async getBytes(k) {
      return (await store.get(k, { type: "arrayBuffer" })) ?? null;
    },
    async setBytes(k, v) {
      await store.set(k, v);
    },
    async delete(k) {
      await store.delete(k);
    },
    async list(prefix) {
      const { blobs } = await store.list({ prefix });
      return blobs.map((b) => b.key);
    },
    getAllText(prefix) {
      return readEach(this, prefix);
    },
  };
}
