# Supabase Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move everything the site stores from Netlify Blobs to Supabase (one Postgres table plus one private Storage bucket), keep the site on Netlify, and change nothing that the app, the API or the existing tests can see.

**Architecture:** All storage already goes through the 8-method `KV` interface in `netlify/functions/lib/kv.ts`; `repo.ts` is the only consumer. Add a second implementation, `supabaseKV()`: text values are rows in `public.kv`, byte values (mp3 parts, cover photos) are objects in the `band` bucket with an index row in `public.kv`. A new `storeKV()` chooses Blobs or Supabase from environment variables, so switching over (and back) is a config change. A one-off mirror script copies the live Blobs data into Supabase.

**Tech Stack:** TypeScript, Netlify Functions, `@supabase/supabase-js` v2 (server-side only, secret key), Vitest, `tsx` (to run the copy script).

**Spec:** No separate design doc. The user agreed these decisions in conversation on 2026-12-18:

1. Swap only the storage layer behind `KV` ("option 1"). No proper `songs`/`gigs` tables, no browser-to-Supabase calls, no login. Those come later (move to Vercel, then Supabase Auth).
2. The band site gets its **own new Supabase project**. The user's existing project ("klarencemy-cloud's Project", ref `swroarnwyxuyfqykmwcz`) belongs to another app. **Never read, write or migrate it.**
3. Region: **Southeast Asia (Singapore), `ap-southeast-1`**. The band is in the Philippines, and Vercel can later run functions in `sin1`.
4. The user creates the project themselves (Task 0). The agent must not create Supabase projects.
5. Blobs stays in the code and can be switched back to until the user says to remove it (a later, separate change).

## Global Constraints

- **Never commit, push, open a PR or merge** unless the user explicitly says so in the current conversation. Where a step says "Checkpoint", show `git status` and the diff summary, then ask.
- No `Generated with Claude` or `Co-Authored-By` lines in any file, commit, issue or PR.
- Work on a new branch `feat/supabase-storage` created from `main`. Do not build on `feat/ui-redesign`.
- Node 22+. Leave the `overrides` (`@rollup/wasm-node`) in `package.json` alone.
- Pin new dependencies to an exact version, like the existing `dependencies`. Check the current version with `npm view <pkg> version`.
- The Supabase **secret key** is server-only. It must never appear in `src/`, in the built `dist/`, in a committed file or in a log line.
- Do not touch the user's other Supabase project (`swroarnwyxuyfqykmwcz`).
- Run only one `netlify dev`: check whether http://localhost:8888 already answers before running `npm run dev`. A second instance wipes the first one's function bundles.
- `git apply` on this machine writes CRLF: use `git -c core.autocrlf=false apply` if you apply patches.
- Files in `netlify/functions/lib/` must never be named `index.ts` or `lib.ts`: Netlify would deploy `lib/` as a function.
- No API address, response shape or status code changes. The service worker caches by `/api/...` address, so offline mode must keep working untouched.
- Before asking to open a PR: run `npm test` and `npm run build` and show the output.
- Settle code-review findings by reproducing them first (CLAUDE.md).

## Review Focus

1. **More than 1000 keys under one prefix.** PostgREST returns at most 1000 rows per request by default, so `list()` must page and still return every key, in sorted order. Pinned by the contract test "lists every key, sorted, across pages", run with `pageSize: 2` (Task 2).
2. **Prefixes containing `_` or `%`.** In SQL `LIKE` these are wildcards, and `list("a_b/")` must not return `axb/1`. Pinned by the contract test "treats _ and % in a prefix literally" (Task 1) and the `escapeLike` unit test (Task 2).
3. **A stale etag after a key is deleted and created again** must not match the new record, or `modify()` in `repo.ts` would overwrite a bandmate's change. Pinned by the contract test "an etag from before a delete never matches the recreated key" (Task 1). The global sequence in the migration (Task 2) is what makes it pass.
4. **Missing or misspelled settings.** A typo in `STORAGE_BACKEND`, or a missing `STORAGE_NAMESPACE`, must throw, never fall back silently to Blobs or to production data. Pinned by the `storeKV` tests (Task 3).
5. **A Blobs key the copy script doesn't recognise.** For example a new prefix, or bytes read as text. The script must stop before writing anything. Pinned by the mirror test "refuses unknown prefixes before writing" (Task 4).

---

## File map

| File | Change | Responsibility |
|------|--------|----------------|
| `.gitignore` | Modify | Add `.env` so the secret key is never committed |
| `.env.example` | Create | Names of the local settings, with no values |
| `supabase/migrations/20261218000000_kv_store.sql` | Create | `public.kv` table, version sequence and trigger, `band` bucket |
| `netlify/functions/lib/supabaseKV.ts` | Create | `supabaseKV()`, `escapeLike()`, `isValidNamespace()` |
| `netlify/functions/lib/store.ts` | Create | `storeKV(env)`: picks Blobs or Supabase |
| `netlify/functions/lib/kv.ts` | Modify | `blobsKV(opts?)` accepts `{ siteID, token }` for the copy script |
| `netlify/functions/lib/repo.ts` | Modify | Export `STORED_KEY_KINDS` (the one home for which prefixes hold text and which hold bytes) |
| `netlify/functions/{songs,gigs,tracks,covers}.ts` | Modify | `blobsKV()` → `storeKV()` |
| `scripts/lib/mirror.ts` | Create | `mirrorStore(source, target, opts)`: the copy and verify logic |
| `scripts/copy-store.ts` | Create | Command-line wrapper around `mirrorStore` |
| `tsconfig.json` | Modify | Add `"scripts"` to `include` |
| `package.json` | Modify | Add `@supabase/supabase-js` (dependency), `tsx` (devDependency) |
| `tests/server/kvContract.ts` | Create | `kvContract(name, make)`: shared behaviour every `KV` must have |
| `tests/server/kv.test.ts` | Modify | Run the contract against `memoryKV` |
| `tests/server/supabaseKV.test.ts` | Create | Unit tests for `escapeLike`, `isValidNamespace` |
| `tests/server/supabaseKV.integration.test.ts` | Create | The contract against a real Supabase project, skipped unless `RUN_SUPABASE_TESTS=1` |
| `tests/server/store.test.ts` | Create | `storeKV` selection rules |
| `tests/server/mirror.test.ts` | Create | `mirrorStore` behaviour, using `memoryKV` on both sides |
| `CLAUDE.md` | Modify | Describe the new storage and its settings |

Settings (environment variables) used by the code, with these exact names:

| Name | Values | Used by |
|------|--------|---------|
| `STORAGE_BACKEND` | unset, `""` or `blobs` → Blobs; `supabase` → Supabase; anything else throws | `storeKV` |
| `SUPABASE_URL` | `https://<ref>.supabase.co` | `storeKV`, copy script, integration test |
| `SUPABASE_SECRET_KEY` | the project's secret key (`sb_secret_…`) | same |
| `STORAGE_NAMESPACE` | `prod`, `dev` (must match `/^[a-z0-9-]{1,40}$/`) | `storeKV` |
| `NETLIFY_SITE_ID`, `NETLIFY_AUTH_TOKEN` | the site's id and a personal access token | copy script only |
| `RUN_SUPABASE_TESTS` | `1` to run the integration test | integration test only |

---

### Task 0: Prerequisites (the user does these; the agent asks and waits)

The agent can do Tasks 1 to 5 without these, except that Task 2's integration test is run after step 0.3. Ask the user for each step and wait for confirmation. Never ask them to paste the secret key into the chat. They put it in `.env` themselves.

- [ ] **Step 0.1:** The user creates a new Supabase project in the same organization as their existing one: name `stereo-set`, region **Southeast Asia (Singapore)**, free plan. They choose and keep the database password.
- [ ] **Step 0.2:** The agent applies `supabase/migrations/20261218000000_kv_store.sql` (written in Task 2) to the **new** project only. Use the Supabase MCP `apply_migration` with the new project's ref, after showing the user the ref and getting a yes; otherwise the user pastes the file into the dashboard SQL editor. Then run the Supabase MCP `get_advisors` (security) on the new project. Expected: no warning about `public.kv` (RLS is enabled with no policies, on purpose) and no "function search_path mutable" warning.
- [ ] **Step 0.3:** The user creates `.env` in the repo root (gitignored from Task 2 on), copying `.env.example`, with `STORAGE_BACKEND=supabase`, `STORAGE_NAMESPACE=dev`, and the project URL and secret key from Project Settings → API Keys.

---

### Task 1: Shared KV contract tests

Every `KV` must behave the same way, so the behaviour lives in one test suite that each implementation runs.

**Files:**
- Create: `tests/server/kvContract.ts`
- Modify: `tests/server/kv.test.ts` (keep the existing `blobsKV` tests; replace the `memoryKV conditional writes` block with a contract run, because the contract covers it)

**Interfaces:**
- Produces: `export function kvContract(name: string, make: () => KV | Promise<KV>): void`. It declares a `describe(name, …)` block. `make()` is called once per test and must return an empty store.

- [ ] **Step 1: Create the branch**

Run: `git switch main; git pull --ff-only; git switch -c feat/supabase-storage`
Expected: `Switched to a new branch 'feat/supabase-storage'`

- [ ] **Step 2: Write `kvContract` with these tests** (names and assertions exact; `enc`/`dec` are small `TextEncoder`/`TextDecoder` helpers in the file):

```ts
it("returns null for keys that were never written", async () => {
  const kv = await make();
  expect(await kv.getText("songs/none")).toBeNull();
  expect(await kv.getTextTagged("songs/none")).toBeNull();
  expect(await kv.getBytes("audio/none/0")).toBeNull();
});
it("reads back text and overwrites it", async () => {
  // setText "songs/a" = "v1", then "v2" → getText "v2"
});
it("keeps text and bytes apart", async () => {
  // setText("songs/a","x"); setBytes("covers/c", enc("img"))
  // getBytes("songs/a") === null; getText("covers/c") === null; getTextTagged("covers/c") === null
});
it("reads back bytes exactly, and the copy it returns is its own", async () => {
  // bytes = Uint8Array [0,255,1,128,7]; setBytes; got = getBytes → equal byte for byte;
  // mutate `got`, read again → still the original
});
it("writes conditionally only while the etag matches", async () => {
  // setText k=a; t1 = getTextTagged; setTextIfMatch(k,b,t1.etag) → true;
  // setTextIfMatch(k,c,t1.etag) → false; getText → "b"
});
it("an etag from before a delete never matches the recreated key", async () => {
  // setText k=a; t1 = tagged; delete k; setTextIfMatch(k,"x",t1.etag) → false; getText → null;
  // setText k=new; setTextIfMatch(k,"y",t1.etag) → false; getText → "new"
});
it("setText changes the etag", async () => {
  // t1 = tagged after setText k=a; setText k=a again; t2 = tagged; t2.etag !== t1.etag
});
it("deletes text and bytes, and deleting a missing key is fine", async () => {
  // delete both kinds → null; list("") excludes them; delete("songs/never") resolves
});
it("lists every key, sorted, across pages", async () => {
  // write songs/e, songs/a, songs/c, songs/b, songs/d (text) and audio/t/0 (bytes), gigs/x
  // list("songs/") → ["songs/a","songs/b","songs/c","songs/d","songs/e"]
  // list("audio/t/") → ["audio/t/0"]; list("") has all 7, sorted
});
it("treats _ and % in a prefix literally", async () => {
  // setText "a_b/1", "axb/1", "a%b/1", "azzb/1"
  // list("a_b/") → ["a_b/1"]; list("a%b/") → ["a%b/1"]
});
it("finds a key by its full name as a prefix (how repo checks a cover exists)", async () => {
  // setBytes covers/abc; list("covers/abc") → ["covers/abc"]; list("covers/abd") → []
});
```

- [ ] **Step 3: Run the contract against `memoryKV` in `kv.test.ts`:** `kvContract("memoryKV", () => memoryKV());`

- [ ] **Step 4: Run it**

Run: `npx vitest run tests/server/kv.test.ts`
Expected: PASS, all contract tests plus the 4 existing `blobsKV` tests. `memoryKV` already behaves this way (it uses a global write counter for etags), so this task adds no product code. If one fails, the test is wrong: fix the test, not `memoryKV`.

- [ ] **Step 5: Checkpoint** (see Global Constraints)

---

### Task 2: `supabaseKV` and the database migration

**Files:**
- Modify: `.gitignore` (add a line `.env`)
- Create: `.env.example`
- Modify: `package.json`, `package-lock.json` (`npm install --save-exact @supabase/supabase-js`)
- Create: `supabase/migrations/20261218000000_kv_store.sql`
- Create: `netlify/functions/lib/supabaseKV.ts`
- Test: `tests/server/supabaseKV.test.ts`, `tests/server/supabaseKV.integration.test.ts`

**Interfaces:**
- Consumes: `KV` from `./kv`; `kvContract` from Task 1.
- Produces:
  - `export interface SupabaseKVOptions { url: string; secretKey: string; namespace: string; pageSize?: number }` (`pageSize` defaults to `1000`)
  - `export function supabaseKV(opts: SupabaseKVOptions): KV`. Throws `Error` when `namespace` fails `isValidNamespace`.
  - `export function isValidNamespace(ns: string): boolean` (`/^[a-z0-9-]{1,40}$/`)
  - `export function escapeLike(s: string): string`. Escapes `\`, `%` and `_` with a backslash.

- [ ] **Step 1: Add `.env` to `.gitignore` and create `.env.example`.** List the setting names from the settings table above, with empty values and one comment line each. Check: `git check-ignore .env` prints `.env`.

- [ ] **Step 2: Write the migration exactly:**

```sql
-- Netlify Blobs replacement: one key/value table, one private bucket for bytes.
-- Only the server's secret key (which bypasses RLS) may touch either.

create sequence public.kv_version_seq;

create table public.kv (
  namespace  text not null,
  key        text collate "C" not null,
  value      text,
  is_bytes   boolean not null default false,
  -- One global sequence, never per key: an etag read before a delete can't match the key recreated later.
  version    bigint not null default nextval('public.kv_version_seq'),
  updated_at timestamptz not null default now(),
  primary key (namespace, key),
  -- Text rows hold their value here; byte rows only mark that the object exists in the bucket.
  constraint kv_value_kind check ((is_bytes and value is null) or (not is_bytes and value is not null))
);

alter table public.kv enable row level security;
revoke all on table public.kv from anon, authenticated;
revoke all on sequence public.kv_version_seq from anon, authenticated;

create function public.kv_bump_version() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := nextval('public.kv_version_seq');
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.kv_bump_version() from public, anon, authenticated;

create trigger kv_bump_version
  before update on public.kv
  for each row execute function public.kv_bump_version();

insert into storage.buckets (id, name, public, file_size_limit)
values ('band', 'band', false, 6291456);
```

(6 MiB covers the 5 MiB `MAX_COVER_BYTES` and the 3 MiB `CHUNK_SIZE`.)

- [ ] **Step 3: Write the failing unit tests** in `tests/server/supabaseKV.test.ts`:

```ts
it("escapes LIKE wildcards and the escape character", () => {
  expect(escapeLike("songs/")).toBe("songs/");
  expect(escapeLike("a_b%c\\d")).toBe("a\\_b\\%c\\\\d");
});
it("accepts only short lowercase namespaces", () => {
  for (const ok of ["prod", "dev", "test-1734500000000"]) expect(isValidNamespace(ok)).toBe(true);
  for (const bad of ["", "Prod", "prod/x", "a".repeat(41), "prod "]) expect(isValidNamespace(bad)).toBe(false);
});
it("refuses to build with a bad namespace", () => {
  expect(() => supabaseKV({ url: "https://x.supabase.co", secretKey: "k", namespace: "" })).toThrow(/namespace/);
});
```

- [ ] **Step 4: Run them to make sure they fail**

Run: `npx vitest run tests/server/supabaseKV.test.ts`
Expected: FAIL, cannot resolve `../../netlify/functions/lib/supabaseKV`

- [ ] **Step 5: Implement `supabaseKV.ts`.** Create the client with `createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })`. Every query filters `.eq("namespace", ns)`. Use one private helper that throws `new Error(\`supabase ${op} ${key}: ${error.message}\`)` whenever a call returns `error`. The object path is `` `${ns}/${key}` `` in bucket `band`. Behaviour of each method:

| Method | Behaviour |
|--------|-----------|
| `getText` | Select `value, is_bytes` with `.maybeSingle()`. Return `null` if there's no row or `is_bytes`. |
| `setText` | `upsert({ namespace, key, value, is_bytes: false }, { onConflict: "namespace,key" })`. The trigger bumps `version`. |
| `getTextTagged` | Select `value, is_bytes, version`. Return `null` if there's no row or `is_bytes`, otherwise `{ value, etag: String(version) }`. |
| `setTextIfMatch` | If `etag` isn't a safe integer string, return `false`. Otherwise `update({ value }).eq(namespace).eq("key",k).eq("is_bytes",false).eq("version",Number(etag)).select("key")`, and return `data.length === 1`. |
| `getBytes` | Select the `is_bytes` row first. Return `null` if there's no row or it isn't bytes (this avoids parsing Storage's not-found errors). Then `storage.from("band").download(path)` and return `await blob.arrayBuffer()`. A download error throws. |
| `setBytes` | First `upload(path, bytes, { upsert: true, contentType: "application/octet-stream" })`, **then** upsert the row `{ is_bytes: true, value: null }`. Order matters: a row always means the object exists, so `list("audio/<id>/")` in `putTrackPart` never counts a part that isn't stored. |
| `delete` | `delete().eq(namespace).eq("key",k).select("is_bytes")`. If the deleted row had `is_bytes`, `storage.remove([path])` and throw on its error. Deleting a missing key resolves. |
| `list` | `select("key").like("key", escapeLike(prefix) + "%").order("key")`, paged with `.range(from, from + pageSize - 1)` until a page returns fewer than `pageSize` rows. |

- [ ] **Step 6: Run the unit tests**

Run: `npx vitest run tests/server/supabaseKV.test.ts`
Expected: PASS

- [ ] **Step 7: Write the integration test.** Wrap it in `describe.skipIf(process.env.RUN_SUPABASE_TESTS !== "1")`. It calls `kvContract("supabaseKV", make)`, where `make()` returns `supabaseKV({ url, secretKey, namespace: \`test-${Date.now()}-${n++}\`, pageSize: 2 })` from `process.env.SUPABASE_URL` / `SUPABASE_SECRET_KEY`, and records each store. `afterAll` deletes every key of every recorded store (`for (const k of await kv.list("")) await kv.delete(k)`). Add one more test: "keeps namespaces apart" (the same key in two `test-` namespaces holds two different values, and deleting one leaves the other).

- [ ] **Step 8: Check that `npm test` skips it without settings**

Run: `npx vitest run tests/server/supabaseKV.integration.test.ts`
Expected: the tests are reported as skipped, exit code 0.

- [ ] **Step 9: Run it against the real project** (needs Task 0 done)

Run (PowerShell): `$env:RUN_SUPABASE_TESTS='1'; node --env-file=.env node_modules/vitest/vitest.mjs run tests/server/supabaseKV.integration.test.ts; Remove-Item Env:RUN_SUPABASE_TESTS`
Expected: PASS for every contract test, including paging with `pageSize: 2`. Afterwards, the SQL `select count(*) from public.kv where namespace like 'test-%'` on the new project returns `0`.

- [ ] **Step 10: Checkpoint**

---

### Task 3: Choose the store from settings, and use it in the functions

**Files:**
- Create: `netlify/functions/lib/store.ts`
- Modify: `netlify/functions/lib/kv.ts` (`blobsKV` options)
- Modify: `netlify/functions/songs.ts:4,32`, `gigs.ts:4,34`, `tracks.ts:3,99`, `covers.ts:3,29`
- Test: `tests/server/store.test.ts`, `tests/server/kv.test.ts`

**Interfaces:**
- Consumes: `supabaseKV`, `isValidNamespace` (Task 2); `blobsKV` (existing).
- Produces:
  - `export function storeKV(env: Record<string, string | undefined> = process.env): KV`
  - `export function blobsKV(opts?: { siteID: string; token: string }): KV`. With no options it calls `getStore({ name: "band", consistency: "strong" })` exactly as today. With options it calls `getStore({ name: "band", siteID, token })`, without `consistency`, because strong reads need the Netlify runtime and the copy script runs on a laptop.

- [ ] **Step 1: Write the failing tests.** `store.test.ts` mocks `@netlify/blobs` the way `kv.test.ts` does:

```ts
const supa = { STORAGE_BACKEND: "supabase", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "k", STORAGE_NAMESPACE: "dev" };
it("uses Blobs when STORAGE_BACKEND is unset, empty or blobs", () => {
  for (const env of [{}, { STORAGE_BACKEND: "" }, { STORAGE_BACKEND: "blobs" }]) {
    storeKV(env);
    expect(getStore).toHaveBeenLastCalledWith({ name: "band", consistency: "strong" });
  }
});
it("uses Supabase when asked and fully set up", () => {
  vi.mocked(getStore).mockClear();
  expect(storeKV(supa)).toBeDefined();
  expect(getStore).not.toHaveBeenCalled();
});
it("throws on an unknown backend instead of guessing", () => {
  expect(() => storeKV({ STORAGE_BACKEND: "supabse" })).toThrow(/STORAGE_BACKEND/);
});
it.each(["SUPABASE_URL", "SUPABASE_SECRET_KEY", "STORAGE_NAMESPACE"])("throws naming %s when it is missing", (name) => {
  expect(() => storeKV({ ...supa, [name]: undefined })).toThrow(name);
});
it("throws on a malformed namespace", () => {
  expect(() => storeKV({ ...supa, STORAGE_NAMESPACE: "Prod" })).toThrow(/STORAGE_NAMESPACE/);
});
```

In `kv.test.ts` add: `it("opens the band store with a site id and token for the copy script", …)`, which expects `getStore` to be called with `{ name: "band", siteID: "s", token: "t" }`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/server/store.test.ts tests/server/kv.test.ts`
Expected: FAIL (`store.ts` missing; the `getStore` arguments don't match)

- [ ] **Step 3: Implement `storeKV` and the `blobsKV` options.** The error messages name the setting, for example `STORAGE_BACKEND must be "blobs" or "supabase", got "supabse"` and `SUPABASE_URL is not set`. Error text must never include the secret key's value.

- [ ] **Step 4: Swap `blobsKV()` for `storeKV()`** in the default export of each of the four functions, and import it from `./lib/store`. `import.ts`, `playlist.ts` and `video.ts` store nothing: leave them alone.

- [ ] **Step 5: Run the whole suite**

Run: `npm test`
Expected: PASS, including `check:copies` (jscpd), with the integration test skipped.

- [ ] **Step 6: Check by hand that local dev still uses Blobs.** Rename `.env` to `.env.off` (or start with `STORAGE_BACKEND` unset). Check :8888 isn't already running, then `npm run dev`. The existing local songs still show. Stop it, and rename the file back.

- [ ] **Step 7: Check by hand against Supabase `dev`.** With `.env` in place (`STORAGE_BACKEND=supabase`, `STORAGE_NAMESPACE=dev`), run `npm run dev` and in the browser:
  1. Create a song, edit it, transpose it, save.
  2. Open the same song in two tabs and save different edits in each. The second save must report the conflict exactly as it does on Blobs.
  3. Create a gig with a cover photo, add songs, reorder, save, reload.
  4. Upload an mp3 of more than 3 MiB (so it has several parts). Play it, seek past the first part, delete it.
  5. Delete a song that's in a gig: the gig no longer lists it.

  Then on the new project, `select key, is_bytes from public.kv where namespace = 'dev' order by key` shows the expected `songs/`, `gigs/`, `tracks/`, `covers/` and `audio/` keys. The bucket `band` has objects under `dev/covers/` and none left under `dev/audio/<deleted id>/`.

- [ ] **Step 8: Checkpoint**

---

### Task 4: The copy (mirror) script

**Files:**
- Modify: `netlify/functions/lib/repo.ts` (export `STORED_KEY_KINDS`, built from the existing `COVERS` constant and the `audio/`, `songs/`, `gigs/`, `tracks/` prefixes the file already uses)
- Create: `scripts/lib/mirror.ts`, `scripts/copy-store.ts`
- Modify: `tsconfig.json` (`"include": ["src", "netlify", "tests", "scripts", "vite.config.ts"]`), `package.json` (`npm install --save-dev --save-exact tsx`)
- Test: `tests/server/mirror.test.ts`

**Interfaces:**
- Consumes: `KV`, `memoryKV`, `blobsKV(opts)`, `supabaseKV(opts)`, `STORED_KEY_KINDS`.
- Produces:
  - `export const STORED_KEY_KINDS: Readonly<Record<string, "text" | "bytes">>` = `{ "songs/": "text", "gigs/": "text", "tracks/": "text", "covers/": "bytes", "audio/": "bytes" }`
  - `export interface MirrorReport { copied: number; skipped: number; deleted: number; byPrefix: Record<string, number>; mismatches: string[] }`
  - `export async function mirrorStore(source: KV, target: KV, opts: { dryRun: boolean; log?: (line: string) => void }): Promise<MirrorReport>`

Behaviour of `mirrorStore`, in this order:
1. `source.list("")`. Work out each key's kind from `STORED_KEY_KINDS` by prefix. If any key has no kind, throw an `Error` listing them **before writing anything**.
2. Text keys are always copied (`getText` → `setText`). Byte keys are copied (`getBytes` → `setBytes`) unless the target already lists that key: mp3 parts and covers never change once written, so re-runs stay fast. Count these as `skipped`.
3. Delete every target key that the source doesn't have, so edits and deletions made between runs end up in the target.
4. Verify: the two key lists are equal. Every text value is equal. Every byte value has the same length and the same SHA-256 (`crypto.subtle.digest`). Each failure is added to `mismatches`.
5. With `dryRun`, do step 1 (including the unknown-prefix check), then only count what steps 2 and 3 would copy, skip and delete. Report those numbers, skip step 4, and write and delete nothing.

- [ ] **Step 1: Write the failing tests** (both sides `memoryKV()`):

```ts
it("copies text and bytes, keeping kinds", ...)                     // getText/getBytes on target match source
it("removes target keys the source no longer has", ...)             // target "songs/old" gone; deleted === 1
it("skips byte keys the target already has, but always rewrites text", ...)
it("refuses unknown prefixes before writing", async () => {
  await source.setText("weird/1", "x"); await source.setText("songs/a", "y");
  await expect(mirrorStore(source, target, { dryRun: false })).rejects.toThrow(/weird\/1/);
  expect(await target.list("")).toEqual([]);
});
it("dry run changes nothing", ...)                                  // target list unchanged after the run
it("reports a mismatch when a byte value differs", ...)             // pre-seed target audio/t/0 with different bytes of the same key → skipped then caught by verify; mismatches has "audio/t/0"
it("reports counts by prefix", ...)                                 // byPrefix["songs/"] === 2 etc.
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/server/mirror.test.ts`
Expected: FAIL, module not found

- [ ] **Step 3: Implement `STORED_KEY_KINDS` and `mirrorStore`**

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/server/mirror.test.ts`
Expected: PASS

- [ ] **Step 5: Write `scripts/copy-store.ts`.** It takes the arguments `--from blobs|supabase --to blobs|supabase --namespace <ns> [--dry-run]`. `--from` and `--to` must differ, and `--namespace` is required, with no default. It builds Blobs with `blobsKV({ siteID: NETLIFY_SITE_ID, token: NETLIFY_AUTH_TOKEN })` and Supabase with `supabaseKV({ url, secretKey, namespace })`. It prints the report, and exits with code `1` if `mismatches` isn't empty or anything threw. It must never print a setting's value. The `supabase` → `blobs` direction is the way back if the switch has to be undone after edits were made.

Run with: `node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev --dry-run`

- [ ] **Step 6: Smoke-check the script.** The local `netlify dev` Blobs store isn't reachable with a site id and token, so the first real read of Blobs is the production dry run in Task 6 step 6.4, which writes nothing. Here, run `npx tsc --noEmit` (expect no errors), then run the script with no arguments: it prints its usage and exits with code 1.

- [ ] **Step 7: Run everything**

Run: `npm test`
Expected: PASS, with jscpd clean.

- [ ] **Step 8: Checkpoint**

---

### Task 5: Docs and final checks

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update `CLAUDE.md`:**
  - Architecture intro: storage is Netlify Blobs or Supabase, chosen by `STORAGE_BACKEND` in `lib/store.ts`.
  - `kv.ts` bullet: add `supabaseKV()` (in `supabaseKV.ts`: table `public.kv` plus private bucket `band`, namespaced by `STORAGE_NAMESPACE`, migration in `supabase/migrations/`) and `storeKV()`.
  - Commands: local dev uses local Blobs unless `.env` sets `STORAGE_BACKEND=supabase` (then it uses namespace `dev`, never `prod`). The integration test command from Task 2 step 9. The copy script command.
  - Testing: `RUN_SUPABASE_TESTS=1` runs the contract against the real project in `test-*` namespaces.

  `CHANGELOG.md` is for what the band sees. This change is invisible to them, so add nothing there.

- [ ] **Step 2: Full verification.** Show the output of both:

Run: `npm test`
Expected: all pass, integration test skipped, jscpd 0 clones.

Run: `npm run build`
Expected: `tsc --noEmit` clean, `vite build` succeeds.

- [ ] **Step 3: Check the secret never reaches the browser bundle**

Run (PowerShell): `Get-ChildItem dist -Recurse -File | Select-String -Pattern 'sb_secret_','supabase.co','supabase-js' -SimpleMatch -List`
Expected: no matches. `supabase-js` is imported only by `netlify/functions/`.

- [ ] **Step 4: Checkpoint.** Ask whether to commit and open a PR to `main`. If yes, use the `pr` skill for the body, with no attribution lines.

---

### Task 6: Switching production over (after the PR is merged; the user and the agent together)

The agent does the commands; the user does the dashboard steps and tells the band. Do these in order, and don't skip the dry run.

- [ ] **Step 6.1 (user): Netlify settings.** In Site configuration → Environment variables, add `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (marked secret) and `STORAGE_NAMESPACE`, scoped to **Functions**:
  - **Production** context: `STORAGE_NAMESPACE=prod`.
  - **Deploy Previews** and **Branch deploys** contexts: `STORAGE_NAMESPACE=dev`, plus `STORAGE_BACKEND=supabase`. Previews then never write production data. Today they write to the production Blobs store, so this is a safer change, made on purpose.
  - **Local development** context: set nothing. Local dev reads `.env` and must never get `prod`.
  - Do **not** set `STORAGE_BACKEND` for Production yet.
- [ ] **Step 6.2 (user):** Optionally, in Site configuration → Functions → Region, choose Singapore if the plan allows it. If it's locked on the free plan, leave it: it's only slower until the move to Vercel.
- [ ] **Step 6.3 (agent):** The merged code is deployed and production still runs on Blobs. Check that the live site loads songs, gigs and a recording.
- [ ] **Step 6.4 (agent):** Put `NETLIFY_SITE_ID` and `NETLIFY_AUTH_TOKEN` (the user makes a personal access token) in `.env`. Run the dry run:
  `node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace prod --dry-run`
  Expected: counts per prefix that match what the band has (songs, gigs, tracks), no unknown prefixes. If there's an unknown prefix, stop and show the user.
- [ ] **Step 6.5 (agent):** The first real copy, while the site is still live: the same command without `--dry-run`. Expected: exit code 0, `mismatches: []`.
- [ ] **Step 6.6 (user):** Tell the band: no edits for about 15 minutes.
- [ ] **Step 6.7 (agent):** Wait 60 seconds (the Blobs reads in the script aren't strongly consistent), then run the copy again. Expected: exit code 0, `mismatches: []`, and small `copied`/`deleted` numbers.
- [ ] **Step 6.8 (user):** Add `STORAGE_BACKEND=supabase` for the Production context, then Deploys → Trigger deploy → Deploy site. Netlify only applies settings to functions on a new deploy.
- [ ] **Step 6.9 (agent + user):** On the live site, check: the Songs list and the gigs list look the same as before, a cover photo shows, a recording plays and seeks, an edit saves, and a gig saved for offline still opens with flight mode on. Then, on the new project, `select count(*) from public.kv where namespace = 'prod'` matches the copy report's total.
- [ ] **Step 6.10 (user):** Tell the band they can edit again.

**If something is wrong after 6.8:** remove `STORAGE_BACKEND` from Production and redeploy. If anyone saved anything after 6.8, first copy it back with `--from supabase --to blobs --namespace prod`, otherwise those edits are lost.

**Leaving Blobs for good** (deleting `blobsKV`, the `@netlify/blobs` dependency and the Blobs data) is a separate change, made only once the user says so.

---

## Risks the user has been told about, or should be

- **Free Supabase projects pause after about a week without activity.** The site then gives server errors until someone restores the project in the dashboard. The user said the free plan's limits are fine; mention this once at the switch-over.
- **Until the move to Vercel**, functions may run in the US while the database is in Singapore, which adds about 200 ms per database call. Listing gigs makes its calls in parallel, so pages stay usable.
