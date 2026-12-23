# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm run dev` — `netlify dev` (serves the Vite app plus functions at http://localhost:8888; Vite runs on 5173 behind it). Local data is kept in a local Blobs store, unless `.env` (gitignored; names in `.env.example`) sets `STORAGE_BACKEND=supabase`, which then uses namespace `dev`, never `prod`.
- `npm run build` — `tsc --noEmit && vite build` (type-check is part of the build; there is no separate lint step).
- `npm test` — `vitest run`, then `npm run check:copies` (jscpd, settings in `.jscpd.json`), which fails on any block of code copied between files: give it one home instead. Single file: `npx vitest run tests/shared/transpose.test.ts`; by name: `npx vitest run -t "name"`.
- `npm run check:covered` — builds the app and opens it in this computer's Chrome over made-up data (`tests/browser/`), at four screen sizes; fails when anything lies over a button or text ("Speed: 1" is covered by ...). Not part of `npm test`, since it needs Chrome; CI runs it on every PR. Run it after changing `styles.css`, or anything that floats (the song bar, Now playing, the stage controls). A new floating thing gets a test there.
- Supabase integration test (real project, throwaway `test-*` namespaces), PowerShell: `$env:RUN_SUPABASE_TESTS='1'; node --env-file=.env node_modules/vitest/vitest.mjs run tests/server/supabaseKV.integration.test.ts; Remove-Item Env:RUN_SUPABASE_TESTS`
- Copy all stored data between backends and verify it: `node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev --dry-run` (drop `--dry-run` to write; `--from supabase --to blobs` is the way back). Blobs needs `NETLIFY_SITE_ID`/`NETLIFY_AUTH_TOKEN`. Logic in `scripts/lib/mirror.ts`; it refuses key prefixes missing from `STORED_KEY_KINDS` in `repo.ts`, an empty source, and (without `--allow-delete`) any copy that would delete what only the target has: do a dry run first.
- Node 22+ required.

## Architecture

Private band site (setlists, chord sheets, mp3s). React 18 + react-router SPA with serverless functions as the API, deployed to two hosts from the same code: Netlify and Vercel. Storage is Netlify Blobs or Supabase (Postgres table `public.kv` plus private Storage bucket `band`), chosen by `STORAGE_BACKEND` in `netlify/functions/lib/store.ts`; the browser never talks to Supabase. There is no auth by design.

The live site is on **Vercel** since 2026-12-23, at https://stereo-set-list.vercel.app (`docs/superpowers/plans/2026-12-23-vercel-migration.md`): project `stereo-set-list`, team `kla14`, free Hobby plan, functions in Singapore (`sin1`) beside the database. `api/*.ts` are thin entry points that hand Vercel the handlers in `netlify/functions/*.ts`, and `vercel.json` holds the addresses, region and headers. A new function needs both a `netlify/functions/<name>.ts` and an `api/<name>.ts`, plus a place in `vercel.json`'s first rewrite if it has addresses longer than `/api/<name>`; `tests/server/vercelRouting.test.ts` fails otherwise. The old Netlify site (https://stereo-set.netlify.app) keeps working on the same Supabase data and is the way back, but its automatic builds are stopped, so it stays on the version of 2026-12-23: before changing the shape of stored data, check that version can still read it, or turn its builds back on (Build status: Active) and deploy. Don't remove or rename its files (`netlify/functions/`, `netlify.toml`, `public/_redirects`, `public/_headers`). Blobs can't be used on Vercel: there `STORAGE_BACKEND` must be `supabase`. `VITE_NEW_ADDRESS`, set only in Netlify's Production context, makes the old address show `NewAddressNotice`, whose link carries the phone's `stereo-set:` settings to the new one (`src/app/moveDevice.ts`).

The live site runs on **Supabase** since 2026-12-19: project `stereo-set-list` (ref `nlbagdhhyuzedyedtoam`, Singapore, free plan, so it pauses after about a week without visits). On both hosts Production sets `STORAGE_BACKEND=supabase` and `STORAGE_NAMESPACE=prod`; previews (and Netlify's branch deploys) use `dev`. Changed settings reach the functions only on a newly built deploy, never on republishing an old one. Blobs still holds the data as it was before the switch and is the way back from Supabase, on Netlify only (clear Production `STORAGE_BACKEND`, build a new deploy, and first copy back edits with `copy-store --from supabase --to blobs --namespace prod`); don't remove Blobs from the code until the user says so. The user's other Supabase project (ref `swroarnwyxuyfqykmwcz`) belongs to another app: never read, write or migrate it.

- `src/shared/` — code imported by BOTH the client and the functions (`types.ts`, `transpose.ts`, `sheet.ts`, `spotify.ts`/`youtube.ts` link parsing, and more). Keep it free of browser/Node-specific APIs. Functions import it via relative paths (`../../src/shared/...`).
- `netlify/functions/*.ts` — one function per resource (`songs`, `gigs`, `tracks`, `import`, `playlist`, `covers`, `video`), each mapped to `/api/...` via its exported `config.path`. Those that store data export `makeXHandler(repo)` for testing plus a default export wired to `storeKV()`, never to one backend directly. Shared plumbing is in `lib/`:
  - `kv.ts`: `KV` interface with `memoryKV()` (tests) and `blobsKV()` (strong consistency, store `band`; with `{ siteID, token }` for the copy script).
  - `supabaseKV.ts`: `supabaseKV()` over Supabase with the server-only secret key: text in `public.kv` rows, bytes as objects in bucket `band` with a marker row, everything under `STORAGE_NAMESPACE` (`prod`, `dev`, `test-*`). Schema in `supabase/migrations/`.
  - `store.ts`: `storeKV(env)` picks the backend from `STORAGE_BACKEND` (unset/`blobs` or `supabase`) and throws on a typo or a missing `SUPABASE_URL`/`SUPABASE_SECRET_KEY`/`STORAGE_NAMESPACE`, never falling back. The `songs`, `gigs`, `tracks` and `covers` functions use it.
  - Every `KV` must pass `tests/server/kvContract.ts`; a new implementation runs it.
  - `repo.ts`: all validation (`ValidationError`/`NotFoundError`) and persistence logic over a `KV`. Add field validation here; the limits it checks (`LIMITS`) are in `src/shared/types.ts`, where a text box can use the same number for its `maxLength`.
  - `http.ts`: `guard`, `json`, `routeParts`, etc.
  - `ug.ts`: Ultimate Guitar chord-page scraper (fixture in `tests/fixtures/ug-chords.html`); UG may block the host, so the UI falls back to pasting chords.
  - `youtube.ts`: asks YouTube's oEmbed for a reference video's title and whether it may play in other sites (the browser can't: no CORS). Served by `video.ts` (`GET /api/video/:videoId`), which stores nothing, so it exports `makeVideoHandler(fetchFn)` instead of taking a repo. The edit form calls it once per pasted link; the song page never does.
- mp3 tracks are uploaded in chunks (`CHUNK_SIZE`, `MAX_AUDIO_BYTES` in `types.ts`; client side in `src/app/upload.ts`), tracked by `parts`/`uploadedParts` on `Track`.
- `src/app/` — the SPA: `api.ts` (fetch wrapper), `pages/`, `components/` (including hooks like `useAutoscroll`, `useWakeLock`, `useFontSize`, `useSwipe`), `offline.ts` / `songCache.ts` (offline song caching).
- `src/app/tuner/` and `src/app/metronome/` — the `/tools` page's audio tools (the song page's metronome, `SongMetronome`, reuses the Tools metronome's controls, on that phone only, but never shares the Tools tempo: each song starts at its own saved tempo). The maths (`pitch.ts`, `schedule.ts`) is pure and unit-tested; the Web Audio and microphone code lives in the `use*` hooks (shared helpers in `src/app/audio.ts`).
- `src/sw/` — offline service worker. It is a **second Vite rollup entry** emitted as `/sw.js` (see `vite.config.ts`). `sw.ts` must import only from `./strategy` so the build produces one self-contained classic-worker file. Caching logic lives in `strategy.ts` so it is unit-testable.
- Routing: `public/_redirects` provides the SPA fallback on Netlify, and the second rewrite in `vercel.json` on Vercel; `netlify.toml` `[dev]` runs Vite as a custom framework, so don't add redirect rules to `netlify.toml`.

## Testing

Vitest with `globals: true`. `tests/app/**` run under jsdom (setup in `tests/app/setup.ts`); everything else runs in node, except `tests/browser/` (`npm run check:covered`), which drives a real Chrome because jsdom lays nothing out. Server tests use `memoryKV()` rather than mocking Blobs. `RUN_SUPABASE_TESTS=1` runs the KV contract against the real Supabase project (see Commands); otherwise that test is skipped.

## Conventions (learned from past bugs)

- Relative imports in `api/`, `netlify/functions/` and `src/shared/` end in `.js` (`./repo.js` for `repo.ts`). Vercel compiles each file on its own and Node needs the ending: without it everything builds and every request then crashes. `tests/server/importExtensions.test.ts` checks.
- Saves (`save` from `useShownRecord`) resolve `true`/`false`. Never clear what the user entered (typed text, ticked songs, search) until the save resolved `true`; a failed save must leave it in place to retry.
- When the same resource can be read more than one way (e.g. `getGig` and `listGigs`), every read path goes through the same normalising helper, so the responses can't disagree.
- Don't invent placeholder data. If a value isn't known, store it empty and show it as unknown in the UI (an original song with no key has `originalKey: ""`; the app shows `?` or nothing, never a made-up `C`).
- When a key/field can be empty, check every place that displays or transposes it (Songs list, gig view/edit, AddSongsPicker, SongPage, TransposeControl).
- Give each rule one home. Before writing a check, a condition or a small calculation, search for one that already does it (`src/shared/` first) and call it; when a second place needs logic you just wrote, move it into one named helper and call it from both. A rule written twice drifts: past reviews found the same "sharps unless flats" check in four files and one "shown as written" rule coded two different ways.
- Things of the same kind behave the same way across the site. Embedded players (the Spotify original recording, the YouTube reference video) share one look and one set of rules: the same "needs internet" line when offline, a link to open it on the service itself whenever the player is showing (the reference video bar starts closed, and its link opens with it), the same card spacing. When you add or change one, bring the others in line, or say why they differ.
- On-screen words follow `GLOSSARY.md`: `tests/shared/glossary.test.ts` fails when text the app shows uses a word an entry's `_Avoid_:` line lists. Reword it to the glossary term, or, when the word means something else there, add that exact text to the test's `ALLOWED` list with the reason.
- Code-review findings: reproduce the claim first (a throwaway test is fine) before fixing; several past findings described a bug that couldn't actually happen.

## Environment quirks

`package.json` `overrides` swaps Rollup for `@rollup/wasm-node` because Windows Application Control blocks the native binary on the author's machine. Leave it in place.

`vercel build` and `vercel dev` can't run on this machine (Windows blocks the symlinks they make), so local development stays on `npm run dev` (`netlify dev`), and Vercel is checked on a real preview deployment.

Design specs and plans live in `docs/superpowers/`; `CHANGELOG.md` tracks releases.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `klarencemy-cloud/stereo-set-list`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created only when they're needed. See `docs/agents/domain.md`.

### Agent team

Two lanes: `/bug <symptom or #issue>` takes a bug to an open PR (never merges); features start with `/grill-with-docs`, then `/build-it-boi` takes the agreed plan to an open PR (never merges), or for a big one (`/to-spec` → `/to-tickets` → `/implement-spec`). `.claude/skills` must link to `.agents/skills` (committed as a symlink; on Windows run `scripts/setup-skills.ps1` once per clone, see the guide). See `docs/agents/workflow.md`.

Before opening any PR, run `npm test` and `npm run build` and show the output.
