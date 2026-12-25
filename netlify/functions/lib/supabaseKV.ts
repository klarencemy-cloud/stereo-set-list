import { createClient } from "@supabase/supabase-js";
import { shownKey } from "./keys.js";
import type { KV } from "./kv.js";

export interface SupabaseKVOptions {
  url: string;
  secretKey: string;
  /** Which data set: `prod`, `dev`, or `test-…`. Every row and object is kept under it. */
  namespace: string;
  /** Rows per list request. PostgREST caps a response at 1000 rows by default. */
  pageSize?: number;
  fetch?: typeof fetch;
}

const BUCKET = "band";
/** Rows per request when their text comes along: a chord sheet can be 100 KB, and a function's memory is limited. */
const TEXT_PAGE = 250;

export function isValidNamespace(ns: string): boolean {
  return /^[a-z0-9-]{1,40}$/.test(ns);
}

/** Makes `s` match only itself in a SQL LIKE pattern (backslash is Postgres's default escape). */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The KV over Supabase: text values are rows of `public.kv`; byte values are objects in the
 * private `band` bucket, each with a row marking that it exists. Server-side only (secret key).
 */
export function supabaseKV(opts: SupabaseKVOptions): KV {
  const ns = opts.namespace;
  if (!isValidNamespace(ns)) throw new Error(`invalid storage namespace "${ns}"`);
  const pageSize = opts.pageSize ?? 1000;
  const db = createClient(opts.url, opts.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(opts.fetch ? { global: { fetch: opts.fetch } } : {}),
  });
  const table = () => db.from("kv");
  const bucket = () => db.storage.from(BUCKET);
  const path = (k: string) => `${ns}/${k}`;

  function check<T>(op: string, key: string, r: { data: T; error: { message: string } | null }): T {
    if (r.error) throw new Error(`supabase ${op} ${shownKey(key)}: ${r.error.message}`);
    return r.data;
  }

  async function row(k: string) {
    return check(
      "read",
      k,
      await table().select("value, is_bytes, version").eq("namespace", ns).eq("key", k).maybeSingle(),
    ) as { value: string | null; is_bytes: boolean; version: number } | null;
  }

  async function upsertRow(op: string, k: string, value: string | null, isBytes: boolean) {
    check(
      op,
      k,
      await table().upsert({ namespace: ns, key: k, value, is_bytes: isBytes }, { onConflict: "namespace,key" }),
    );
  }

  /** Every row whose key starts with `prefix`, in key order, `size` to a request; with their text when asked for. */
  async function rowsUnder(prefix: string, size: number, withText = false): Promise<{ key: string; value?: string | null }[]> {
    const rows: { key: string; value?: string | null }[] = [];
    for (let from = 0; ; from += size) {
      const page = check(
        "list",
        prefix,
        await table()
          .select(withText ? "key, value" : "key")
          .eq("namespace", ns)
          .like("key", `${escapeLike(prefix)}%`)
          .order("key")
          .range(from, from + size - 1),
      ) as unknown as { key: string; value?: string | null }[];
      rows.push(...page);
      if (page.length < size) break;
    }
    // PostgREST also reads `*` in a like pattern as a wildcard, and it can't be escaped there.
    return rows.filter((r) => r.key.startsWith(prefix));
  }

  return {
    async getText(k) {
      const r = await row(k);
      return r && !r.is_bytes ? r.value : null;
    },
    async setText(k, v) {
      // On an existing row the update trigger bumps `version`, so old etags stop matching.
      await upsertRow("write", k, v, false);
    },
    async getTextTagged(k) {
      const r = await row(k);
      return r && !r.is_bytes && r.value !== null ? { value: r.value, etag: String(r.version) } : null;
    },
    async setTextIfMatch(k, v, etag) {
      if (!/^\d+$/.test(etag) || !Number.isSafeInteger(Number(etag))) return false;
      const data = check(
        "conditional write",
        k,
        await table()
          .update({ value: v })
          .eq("namespace", ns)
          .eq("key", k)
          .eq("is_bytes", false)
          .eq("version", Number(etag))
          .select("key"),
      );
      return (data ?? []).length === 1;
    },
    async setTextIfNew(k, v) {
      const data = check(
        "conditional write",
        k,
        await table()
          .upsert({ namespace: ns, key: k, value: v, is_bytes: false }, { onConflict: "namespace,key", ignoreDuplicates: true })
          .select("key"),
      );
      return (data ?? []).length === 1;
    },
    async getBytes(k) {
      // The row says whether the object exists, so Storage's not-found errors never need parsing.
      const r = await row(k);
      if (!r || !r.is_bytes) return null;
      const blob = check("download", k, await bucket().download(path(k)));
      if (!blob) throw new Error(`supabase download ${shownKey(k)}: no data`);
      return await blob.arrayBuffer();
    },
    async setBytes(k, v) {
      // Object first, row second: a row always means the object is stored, so counting a
      // track's parts by listing never counts one that isn't there.
      check(
        "upload",
        k,
        await bucket().upload(path(k), v, { upsert: true, contentType: "application/octet-stream" }),
      );
      await upsertRow("write", k, null, true);
    },
    async delete(k) {
      // Object first, row second (the reverse of writing): if removing the object fails, its row still lists it, so
      // deleting again finds it. The other way round the file would stay in the bucket with nothing pointing at it.
      const r = await row(k);
      if (r?.is_bytes) check("remove", k, await bucket().remove([path(k)]));
      if (r) check("delete", k, await table().delete().eq("namespace", ns).eq("key", k));
    },
    async list(prefix) {
      return (await rowsUnder(prefix, pageSize)).map((r) => r.key);
    },
    async getAllText(prefix) {
      const rows = await rowsUnder(prefix, Math.min(pageSize, TEXT_PAGE), true);
      return rows.filter((r) => typeof r.value === "string").map((r) => r.value!);
    },
  };
}
