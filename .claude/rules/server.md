---
paths:
  - "netlify/functions/**"
  - "api/**"
  - "vercel.json"
  - "tests/server/**"
---

# Functions and storage code

## Functions

- One per resource: `songs`, `gigs`, `tracks`, `covers`, `calendar` (events and categories), `import`, `playlist`, `video`, and `auth`, `me`, `hq`, `invites` for accounts and HQs. Each is mapped to `/api/...` by its exported `config.path`.
- A new one, which fits only if another goes (twelve is the most), needs both `netlify/functions/<name>.ts` and `api/<name>.ts`, plus a place in `vercel.json`'s rewrites if it has addresses longer than `/api/<name>`: an HQ's own data has one rewrite per function, the rest share one. `tests/server/vercelRouting.test.ts` checks.
- Those that hold a band's data export `makeXHandler(repo)` for tests, and `inHq(makeXHandler)` as the default. The account ones export `makeXHandler(site)`, where a `Site` is the store, people, HQs and logins together (`liveSite()`, or `siteOver()` in tests). None opens a backend directly; `tests/server/functionStorage.test.ts` checks.
- Functions import `src/shared/` by relative path (`../../src/shared/...`).

## Accounts and HQs

- Supabase Auth checks who someone is (`lib/logins.ts`), then the site keeps them logged in with its own cookie `stereo-set-login` (`docs/adr/0005-our-own-login-cookie.md`).
- `makePeople` (`lib/people.ts`) holds `people/` and `sessions/`; `makeHqs` (`lib/hqs.ts`) holds `hqs/` and `invites/`. What each role may do is in `src/shared/hq.ts`.
- A person's `id` stays the same for good, but their Supabase user id can change (ADR 0005). Ask Supabase about someone with `supabaseIdOf(person)`, never with `person.id`.
- One HQ's data sits under `hq-data/<hqId>/` and is reached at `/api/hq/<hqId>/songs|gigs|tracks|covers|events|categories` (`docs/adr/0006-each-hq-has-its-own-part-of-the-store.md`). `inHq` checks the login and the membership, and hands over a repo that sees only that HQ.

## `lib/`

- `kv.ts`: the `KV` interface, `memoryKV()` for tests, `blobsKV()` (strong consistency, store `band`; with `{ siteID, token }` for the copy script). Every `KV` must pass `tests/server/kvContract.ts`; a new one runs it.
- `supabaseKV.ts`: text in `public.kv` rows, bytes as objects in the private bucket `band` with a marker row, everything under `STORAGE_NAMESPACE` (`prod`, `dev`, `test-*`). It uses the server-only secret key: the browser never talks to Supabase. Schema in `supabase/migrations/`.
- `store.ts`: `storeKV(env)` picks the backend from `STORAGE_BACKEND` (unset or `blobs`, or `supabase`). It throws on a typo or a missing setting, and must never fall back.
- `scopedKV.ts`: a view of a `KV` that sees only one prefix.
- `checks.ts`: the error classes and the field checks that `repo.ts` and `calendar.ts` share.
- `repo.ts`: validation and saving for songs, gigs and tracks. Their field validation goes here; its `LIMITS` are in `src/shared/types.ts`, so a text box can use the same number for its `maxLength`.
- `calendar.ts`: the same for events and categories; `repo.ts` includes it. A gig is never stored as an event (`docs/adr/0007-a-gig-is-not-an-event.md`), and weekly events are separate events (`docs/adr/0008-weekly-events-are-separate-events.md`).
- `http.ts`: `guard`, `json`, `routeParts`.
- `ug.ts`: reads Ultimate Guitar chord pages (fixture `tests/fixtures/ug-chords.html`). UG may block the host, so the app falls back to pasting chords.
- `youtube.ts`: asks YouTube's oEmbed for a reference video's title and whether it may play in other sites, which the browser can't (no CORS). `video.ts` serves it at `GET /api/video/:videoId` and stores nothing, so it exports `makeVideoHandler(fetchFn)`. The edit form calls it once per pasted link; the song page never does.

mp3s are uploaded in chunks (`CHUNK_SIZE`, `MAX_AUDIO_BYTES` in `src/shared/types.ts`; browser side in `src/app/upload.ts`), tracked by `parts` and `uploadedParts` on `Track`.

## Tests

Use `memoryKV()` rather than mocking Blobs. The `KV` contract against the real Supabase project, in throwaway `test-*` namespaces, is skipped unless asked for (PowerShell):

```powershell
$env:RUN_SUPABASE_TESTS='1'; node --env-file=.env node_modules/vitest/vitest.mjs run tests/server/supabaseKV.integration.test.ts; Remove-Item Env:RUN_SUPABASE_TESTS
```
