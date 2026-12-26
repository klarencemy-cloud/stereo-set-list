# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm run dev` — `netlify dev` (serves the Vite app plus functions at http://localhost:8888; Vite runs on 5173 behind it). Local data is kept in a local Blobs store, unless `.env` (gitignored; names in `.env.example`) sets `STORAGE_BACKEND=supabase`, which then uses namespace `dev`, never `prod`. Logging in always needs `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env`, also with Blobs: every function checks the login first.
- `npm run build` — `tsc --noEmit && vite build` (type-check is part of the build; there is no separate lint step).
- `npm test` — `vitest run`, then `npm run check:copies` (jscpd, settings in `.jscpd.json`), which fails on any block of code copied between files: give it one home instead. Single file: `npx vitest run tests/shared/transpose.test.ts`; by name: `npx vitest run -t "name"`.
- `npm run check:covered` — builds the app and opens it in this computer's Chrome over made-up data (`tests/browser/`), at four screen sizes, once in light and once in dark (`--project dark` for one of them); fails when anything lies over a button or text ("Speed: 1" is covered by ...), or when a button on a main page squashes its icon, is too narrow for its words or reaches past the screen's side (at 360 and 375 px, the top bar and its menu at 900 and 960 px too, also in a wide font), or would look the same switched off. `stage.test.ts` there checks where stage cuts a song into slides, when its controls hide, and that they fit the screen. Not part of `npm test`, since it needs Chrome; CI runs it on every PR. Run it after changing `styles.css`, or anything that floats (the song bar, the Save bar, Now playing, the stage controls). Something new that floats or stays in sight also needs its room in `styles.css` (`--floats-h`, `--under-topbar-h`), so the keyboard never moves to something under it. It gets a test in `tests/browser/nothingLiesOver.ts`, which runs on every screen size (each has a file of its own, `nothingCovered.<size>.test.ts`, so they run at the same time), or in `nothingCovered.test.ts` when it is about one size only; a new page also gets a line in `buttons.test.ts`. A test file runs from top to bottom, so the longest one decides how long the checks take: split one that grows past the others.
- Supabase integration test (real project, throwaway `test-*` namespaces), PowerShell: `$env:RUN_SUPABASE_TESTS='1'; node --env-file=.env node_modules/vitest/vitest.mjs run tests/server/supabaseKV.integration.test.ts; Remove-Item Env:RUN_SUPABASE_TESTS`
- Copy all stored data between backends and verify it: `node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev --dry-run` (drop `--dry-run` to write; `--from supabase --to blobs` copies the other way). Blobs needs `NETLIFY_SITE_ID`/`NETLIFY_AUTH_TOKEN`. Logic in `scripts/lib/mirror.ts`; it refuses key prefixes missing from `STORED_KEY_KINDS` in `repo.ts`, an empty source, and (without `--allow-delete`) any copy that would delete what only the target has: do a dry run first.
- Back up one namespace of Supabase into a new, empty folder outside any Git checkout, and verify it: `node --env-file=.env --import tsx scripts/backup-store.ts --namespace prod --to <folder>` (`scripts/lib/backup.ts` over `folderKV.ts`). An unfinished backup keeps a file `UNFINISHED-BACKUP` and can't be read back.
- Copy the data from before HQs into an HQ and verify it: `node --env-file=.env --import tsx scripts/move-into-hq.ts --namespace prod --hq <id> --dry-run` (drop `--dry-run` to write). Logic in `scripts/lib/moveIntoHq.ts`: it only adds, never changes the original, and refuses once either side was edited after an earlier run. The three scripts share `scripts/lib/commandLine.ts`. Running any of them on `prod` needs the user's yes.
- Node 22+ required.

## Architecture

Site where each band keeps its setlists, chord sheets and mp3s in its own HQ, open only to its members. React 18 + react-router SPA with serverless functions as the API, deployed to two hosts from the same code: Netlify and Vercel. Storage is Netlify Blobs or Supabase (Postgres table `public.kv` plus private Storage bucket `band`), chosen by `STORAGE_BACKEND` in `netlify/functions/lib/store.ts`; the browser never talks to Supabase.

**Accounts and HQs** are live since 2026-12-24 (`docs/superpowers/plans/2026-12-24-accounts-and-hqs.md`; design in the spec of the same name). The first band's data was copied into its HQ; the originals from before HQs stay at the top of the `prod` store until the user says they can go. The way back to the version before is to revert the merge of PR #71 and let Vercel build: it reads those originals, so anything added in HQs doesn't show there. Vercel's rollback to a deploy from before the launch doesn't work, since those hold a deleted Supabase key.

- Logging in: Supabase Auth checks who someone is (`lib/logins.ts`), then the site keeps them logged in with its own cookie `stereo-set-login` (`docs/adr/0005-our-own-login-cookie.md`). `makePeople` (`lib/people.ts`) holds `people/` and `sessions/`, `makeHqs` (`lib/hqs.ts`) holds `hqs/` and `invites/`. What each role may do is in `src/shared/hq.ts`.
- One HQ's own data sits under `hq-data/<hqId>/` and is reached at `/api/hq/<hqId>/songs|gigs|tracks|covers|events|categories` (`docs/adr/0006-each-hq-has-its-own-part-of-the-store.md`). **A new data function goes through `inHq`** (`lib/access.ts`), which checks the login and the membership and hands it a repo that sees only that HQ. Anything else that needs a login goes through `loggedIn`. `tests/server/functionStorage.test.ts` fails otherwise.

The live site is on **Vercel** since 2026-12-23, at https://stereo-set-list.vercel.app (`docs/superpowers/plans/2026-12-23-vercel-migration.md`): project `stereo-set-list`, team `kla14`, free Hobby plan, functions in Singapore (`sin1`) beside the database. `api/*.ts` are thin entry points that hand Vercel the handlers in `netlify/functions/*.ts`, and `vercel.json` holds the addresses, region and headers. A new function needs both a `netlify/functions/<name>.ts` and an `api/<name>.ts`, plus a place in `vercel.json`'s rewrites if it has addresses longer than `/api/<name>` (an HQ's own data has one rewrite per function, the rest share one); `tests/server/vercelRouting.test.ts` fails otherwise. The old Netlify site (https://stereo-set.netlify.app) only shows `MovedPage` since 2026-12-24: it has no Supabase settings, its automatic builds are stopped and its older deploys are deleted. A change to `MovedPage` reaches it only when the user turns builds on for one deploy. Don't remove or rename its files (`netlify/functions/`, `netlify.toml`, `public/_redirects`, `public/_headers`). Blobs can't be used on Vercel: there `STORAGE_BACKEND` must be `supabase`. `VITE_NEW_ADDRESS`, set only in Netlify's Production context, makes a build show only `MovedPage`, at every address (`src/app/main.tsx`). Its link carries the phone's `stereo-set:` settings to the new address (`src/app/moveDevice.ts`), and the page removes the old app's service worker and saved copies.

The live site runs on **Supabase** since 2026-12-19: project `stereo-set-list` (ref `nlbagdhhyuzedyedtoam`, Singapore, free plan, so it pauses after about a week without visits). On Vercel, Production sets `STORAGE_BACKEND=supabase` and `STORAGE_NAMESPACE=prod`; previews use `dev`. Changed settings reach the functions only on a newly built deploy, never on republishing an old one. Netlify Blobs still holds the data as it was before that switch, but is no longer a way back; don't remove Blobs from the code until the user says so. The user's other Supabase project (ref `swroarnwyxuyfqykmwcz`) belongs to another app: never read, write or migrate it.

- `src/shared/` — code imported by BOTH the client and the functions (`types.ts`, `transpose.ts`, `sheet.ts`, `spotify.ts`/`youtube.ts` link parsing, and more). Keep it free of browser/Node-specific APIs. Functions import it via relative paths (`../../src/shared/...`).
- `netlify/functions/*.ts` — one function per resource (`songs`, `gigs`, `tracks`, `covers`, `calendar` for events and categories, `import`, `playlist`, `video`, and `auth`, `me`, `hq`, `invites` for accounts and HQs). **There are twelve, the most Vercel's free plan deploys**: with one more, nothing is deployed, so new addresses go into a function that is there. Each is mapped to `/api/...` via its exported `config.path`. Those that hold a band's data export `makeXHandler(repo)` for testing plus the default export `inHq(makeXHandler)`; the account ones export `makeXHandler(site)`, where a `Site` is the store, people, HQs and logins together (`liveSite()`, or `siteOver()` in tests). None opens one backend directly. Shared plumbing is in `lib/`:
  - `kv.ts`: `KV` interface with `memoryKV()` (tests) and `blobsKV()` (strong consistency, store `band`; with `{ siteID, token }` for the copy script).
  - `supabaseKV.ts`: `supabaseKV()` over Supabase with the server-only secret key: text in `public.kv` rows, bytes as objects in bucket `band` with a marker row, everything under `STORAGE_NAMESPACE` (`prod`, `dev`, `test-*`). Schema in `supabase/migrations/`.
  - `store.ts`: `storeKV(env)` picks the backend from `STORAGE_BACKEND` (unset/`blobs` or `supabase`) and throws on a typo or a missing `SUPABASE_URL`/`SUPABASE_SECRET_KEY`/`STORAGE_NAMESPACE`, never falling back. The functions reach it through `liveSite()` in `access.ts`.
  - Every `KV` must pass `tests/server/kvContract.ts`; a new implementation runs it.
  - `scopedKV.ts`: the view of a `KV` that sees only one prefix; `inHq` uses it for an HQ's part.
  - `checks.ts`: the error classes (`ValidationError`/`NotFoundError`) and the field checks that `repo.ts` and `calendar.ts` share.
  - `repo.ts`: validation and persistence logic over a `KV` for songs, gigs and tracks. Add their field validation here; the limits it checks (`LIMITS`) are in `src/shared/types.ts`, where a text box can use the same number for its `maxLength`.
  - `calendar.ts`: the same for events and categories; `repo.ts` includes it. A gig is never stored as an event (`docs/adr/0007-a-gig-is-not-an-event.md`), and weekly events are separate events (`docs/adr/0008-weekly-events-are-separate-events.md`).
  - `http.ts`: `guard`, `json`, `routeParts`, etc.
  - `ug.ts`: Ultimate Guitar chord-page scraper (fixture in `tests/fixtures/ug-chords.html`); UG may block the host, so the UI falls back to pasting chords.
  - `youtube.ts`: asks YouTube's oEmbed for a reference video's title and whether it may play in other sites (the browser can't: no CORS). Served by `video.ts` (`GET /api/video/:videoId`), which stores nothing, so it exports `makeVideoHandler(fetchFn)` instead of taking a repo. The edit form calls it once per pasted link; the song page never does.
- mp3 tracks are uploaded in chunks (`CHUNK_SIZE`, `MAX_AUDIO_BYTES` in `types.ts`; client side in `src/app/upload.ts`), tracked by `parts`/`uploadedParts` on `Track`.
- `src/app/` — the SPA: `api.ts` (fetch wrapper), `pages/`, `components/` (including hooks like `useAutoscroll`, `useWakeLock`, `useFontSize`, `useSwipe`), `offline.ts` / `songCache.ts` (offline song caching).
- A page whose sheets each change something uses `components/usePageSend.ts`: which sheet is open, one change at a time, where it is said how that went, and the focus once a sheet is closed. A single form uses `useSend`, and keeps a conflict as one value: the message together with what is stored now.
- The song form, the event form and Edit setlist save from `components/SaveBar.tsx`: a form's heading with its Cancel and Save, and what to do first when that isn't said at a field of its own. The two forms say at their top why a save failed; Edit setlist says it in its bar, since it stands halfway down the gig's page, where the top is out of sight.
- Nothing uses the browser's own question box (`window.confirm`; `tests/shared/noBrowserQuestions.test.ts` checks). A page has one `components/useQuestion.tsx`, which everything on it asks through (its print editor and metronome too, by getting its `ask`), so it never asks two things at once. It hands `question.open` to `useShownRecord`'s `held` when the answer changes the record on show. Leaving with unsaved changes is asked by `components/useUnsavedChanges.ts`; only reloading or closing the tab still shows the browser's own box. A question that closes with its answer is a `QuestionSheet`: `src/app/questions.ts` has the words for leaving and throwing away and the patterns for deleting and replacing, and the rest is written where it is asked. One that stays open while the server answers, or asks for something too, is an `ActionSheet` (the calendar, categories, HQ and account pages). The exception is `StageSavePanel`, which still asks inside its own panel. Tests answer with `tests/app/question.ts`.
- `src/app/tuner/` and `src/app/metronome/` — the `/tools` page's audio tools (the song page's metronome, `SongMetronome`, reuses the Tools metronome's controls, on that phone only, but never shares the Tools tempo: each song starts at its own saved tempo). The maths (`pitch.ts`, `schedule.ts`) is pure and unit-tested; the Web Audio and microphone code lives in the `use*` hooks (shared helpers in `src/app/audio.ts`).
- The calendar (`pages/CalendarPage.tsx`): `calendarItems.ts` puts gigs and events in one order, `calendarPlace.ts` remembers where the calendar was left and holds what links to it carry, `calendarScroll.ts` works out where the list scrolls to. The rules for events and categories, which the server checks too, are in `src/shared/calendar.ts`.
- The look: colours, corners and the usual text sizes (12 to 20 px and titles) are variables at the top of `src/app/styles.css`, the dark ones in the `prefers-color-scheme: dark` block right after; a colour, corner or usual text size written elsewhere in that file fails `tests/shared/styles.test.ts`, except colours on paper and Stage. The font, Rubik, is in `src/app/fonts/` (licence in `public/fonts/`) and `index.html` names its files, which is how the service worker keeps them for offline. Chord sheets, Stage's slides and printed pages have fonts of their own, checked by `tests/browser/fonts.test.ts`.
- `src/sw/` — offline service worker. It is a **second Vite rollup entry** emitted as `/sw.js` (see `vite.config.ts`). `sw.ts` must import only from `./strategy` so the build produces one self-contained classic-worker file. Caching logic lives in `strategy.ts` so it is unit-testable.
- Routing: `public/_redirects` provides the SPA fallback on Netlify, and the rewrite to `/index.html` in `vercel.json` on Vercel; `netlify.toml` `[dev]` runs Vite as a custom framework, so don't add redirect rules to `netlify.toml`.

## Testing

Vitest with `globals: true`. `tests/app/**` run under jsdom (setup in `tests/app/setup.ts`, whose `quickReload.ts` keeps `vi.resetModules` fast); everything else runs in node, except `tests/browser/` (`npm run check:covered`), which drives a real Chrome because jsdom lays nothing out. Server tests use `memoryKV()` rather than mocking Blobs. `RUN_SUPABASE_TESTS=1` runs the KV contract against the real Supabase project (see Commands); otherwise that test is skipped.

Run only what tells you something new:

- While building, run the test files of what you're changing (`npx vitest run <files>`), not the whole suite. For a Chrome check, the same: `npm run check:covered -- --project light <file>`.
- Once the work is done, just before the PR: `npm test` and `npm run build` once, and all of `npm run check:covered` once if the change is one it is for (see Commands). After a fix from there or from a review, run again what failed and what the fix touches. CI runs everything on every PR.
- Don't start a full run while another agent's is going on this computer (4 cores): both get slower, and tests can time out.

## Conventions (learned from past bugs)

- Relative imports in `api/`, `netlify/functions/` and `src/shared/` end in `.js` (`./repo.js` for `repo.ts`). Vercel compiles each file on its own and Node needs the ending: without it everything builds and every request then crashes. `tests/server/importExtensions.test.ts` checks.
- Saves (`save` from `useShownRecord`) resolve `true`/`false`. Never clear what the user entered (typed text, ticked songs, search) until the save resolved `true`; a failed save must leave it in place to retry.
- When the same resource can be read more than one way (e.g. `getGig` and `listGigs`), every read path goes through the same normalising helper, so the responses can't disagree.
- Don't invent placeholder data. If a value isn't known, store it empty and show it as unknown in the UI (an original song with no key has `originalKey: ""`; the app shows `?` or nothing, never a made-up `C`).
- When a key/field can be empty, check every place that displays or transposes it (Songs list, gig view/edit, AddSongsPicker, SongPage, TransposeControl).
- Give each rule one home. Before writing a check, a condition or a small calculation, search for one that already does it (`src/shared/` first) and call it; when a second place needs logic you just wrote, move it into one named helper and call it from both. A rule written twice drifts: past reviews found the same "sharps unless flats" check in four files and one "shown as written" rule coded two different ways.
- Things of the same kind behave the same way across the site. Embedded players (the Spotify original recording, the YouTube reference video) share one look and one set of rules: the same "needs internet" line when offline, a link to open it on the service itself whenever the player is showing (the reference video bar starts closed, and its link opens with it), the same card spacing. When you add or change one, bring the others in line, or say why they differ.
- On-screen words follow `GLOSSARY.md`: `tests/shared/glossary.test.ts` fails when text the app shows uses a word an entry's `_Avoid_:` line lists. Reword it to the glossary term, or, when the word means something else there, add that exact text to the test's `ALLOWED` list with the reason.
- Comment only what the code can't show; don't restate the code or defend the solution.
- Code-review findings: reproduce the claim first (a throwaway test is fine) before fixing; several past findings described a bug that couldn't actually happen.

## Environment quirks

`package.json` `overrides` swaps Rollup for `@rollup/wasm-node` because Windows Application Control blocks the native binary on the author's machine. Leave it in place.

`vercel build` and `vercel dev` can't run on this machine (Windows blocks the symlinks they make), so local development stays on `npm run dev` (`netlify dev`), and Vercel is checked on a real preview deployment.

Design specs and plans live in `docs/superpowers/`; `CHANGELOG.md` tracks releases.

No Claude attribution anywhere: leave the "Co-Authored-By: Claude" and "Generated with Claude Code" lines out of files, commit messages, issues, PR descriptions and comments, even when a reminder asks for them.

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `klarencemy-cloud/stereo-set-list`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created only when they're needed. See `docs/agents/domain.md`.

### Agent team

Two lanes: a bug is described in plain words and goes through `diagnosing-bugs`; features start with `/grill-with-docs`, then `/implement` builds the agreed plan, or for a big one (`/to-spec` → `/to-tickets` → `/implement-spec`). `.claude/skills` must link to `.agents/skills` (committed as a symlink; on Windows run `scripts/setup-skills.ps1` once per clone, see the guide). See `docs/agents/workflow.md`.

Before opening any PR, run `npm test` and `npm run build` and show the output.
