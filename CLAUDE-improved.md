# CLAUDE.md

Project instructions for Claude Code working in this repository. Treat
these instructions as the repository's operating contract: preserve
established architecture and product behavior, verify assumptions in
code and tests, and prefer the smallest safe change.

## Working principles

1.  **Understand before changing.** Read the relevant implementation,
    tests, shared helpers, glossary, ADRs, and current plans before
    editing. Search for an existing rule or implementation before adding
    another.
2.  **Make the smallest complete change.** Avoid unrelated cleanup,
    broad refactors, new dependencies, and speculative abstractions.
    Keep each rule and piece of logic in one authoritative place.
3.  **Preserve existing behavior.** Treat the conventions and
    constraints below as deliberate unless the user explicitly asks to
    change them. If a requested change conflicts with them, explain the
    conflict and propose a safe path.
4.  **Test the behavior, not just the code.** Add or update focused
    tests for changed behavior. Run the narrowest useful checks while
    working, then the required final checks.
5.  **Do not guess.** Do not invent data, product behavior,
    configuration, credentials, deployment state, or successful test
    results. Inspect the source or report what remains unknown.
6.  **Keep the user in control of production data.** Never run a command
    that writes to, migrates, deletes, or otherwise changes `prod`
    without the user's explicit approval for that operation. Dry-run
    first whenever the script supports it.
7.  **Report evidence.** State what changed, what you tested, and the
    actual result. Never claim a check passed unless you ran it and saw
    it pass.

## Commands and local development

-   `npm run dev` --- runs `netlify dev`, serving the Vite app and
    functions at `http://localhost:8888` (Vite runs on 5173 behind it).

    -   Local data uses Netlify Blobs unless `.env` (gitignored;
        variable names are in `.env.example`) sets
        `STORAGE_BACKEND=supabase`.
    -   When using Supabase locally, use namespace `dev`, never `prod`.
    -   Login requires `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in
        `.env`, even with Blobs, because every function checks login
        first.

-   `npm run build` --- `tsc --noEmit && vite build`. Type-checking is
    part of the build; there is no separate lint step.

-   `npm test` --- runs `vitest run`, then `npm run check:copies`
    (jscpd, configured in `.jscpd.json`). The copy check fails on
    duplicated code blocks: give shared logic one home.

    -   One file: `npx vitest run tests/shared/transpose.test.ts`
    -   By test name: `npx vitest run -t "name"`

-   `npm run check:covered` --- builds the app and opens it in Chrome
    against synthetic data from `tests/browser/`. It checks four screen
    sizes in light and dark mode (`--project dark` selects the dark
    project).

    -   Detects elements covering buttons or text, squashed button
        icons, buttons too narrow for their labels, and horizontal
        overflow.
    -   Checks 360 px and 375 px layouts, plus the top bar and menu at
        900 px and 960 px, including a wide font.
    -   `stage.test.ts` checks song-to-slide cuts, control visibility,
        and fit.
    -   This is not part of `npm test`; CI runs it on every PR.
    -   Run it after changing `styles.css` or anything that floats (song
        bar, Now playing, Stage controls).
    -   New floating or persistent UI must reserve space in `styles.css`
        (`--floats-h`, `--under-topbar-h`) so the keyboard does not move
        underneath it. Add coverage in
        `tests/browser/nothingLiesOver.ts`, which runs at every screen
        size. Each size has its own `nothingCovered.<size>.test.ts`; use
        `nothingCovered.test.ts` for a one-size-only check. A new page
        also needs a line in `buttons.test.ts`.
    -   Browser test files run top to bottom. If one becomes much slower
        than the others, split it so it does not determine the whole run
        time.

-   Supabase integration test against the real project and throwaway
    `test-*` namespaces (PowerShell):

    ``` powershell
    $env:RUN_SUPABASE_TESTS='1'
    node --env-file=.env node_modules/vitest/vitest.mjs run tests/server/supabaseKV.integration.test.ts
    Remove-Item Env:RUN_SUPABASE_TESTS
    ```

-   Copy stored data between backends and verify it:

    ``` bash
    node --env-file=.env --import tsx scripts/copy-store.ts --from blobs --to supabase --namespace dev --dry-run
    ```

    Remove `--dry-run` to write. Reverse direction with
    `--from supabase --to blobs`. Blobs requires `NETLIFY_SITE_ID` and
    `NETLIFY_AUTH_TOKEN`. Logic is in `scripts/lib/mirror.ts`. It
    refuses unknown key prefixes not listed in `STORED_KEY_KINDS` in
    `repo.ts`, an empty source, and (without `--allow-delete`) a copy
    that would delete keys present only at the target. Always inspect
    the dry-run output before writing.

-   Back up one Supabase namespace into a new, empty folder outside any
    Git checkout, then verify it:

    ``` bash
    node --env-file=.env --import tsx scripts/backup-store.ts --namespace prod --to <folder>
    ```

    Implemented in `scripts/lib/backup.ts` over `folderKV.ts`. An
    unfinished backup contains `UNFINISHED-BACKUP` and cannot be read
    back.

-   Move pre-HQ data into an HQ:

    ``` bash
    node --env-file=.env --import tsx scripts/move-into-hq.ts --namespace prod --hq <id> --dry-run
    ```

    Remove `--dry-run` to write. Logic is in
    `scripts/lib/moveIntoHq.ts`: it only adds data, never changes the
    original, and refuses to run after either side has been edited since
    an earlier run. The three data scripts share
    `scripts/lib/commandLine.ts`. **Any operation against `prod`
    requires the user's explicit approval.**

-   Node 22+ is required.

## Architecture and deployment

### Product and account model

The application is a React 18 + `react-router` single-page app for
bands. Each band has its own HQ containing setlists, chord sheets, and
MP3s, accessible only to its members. Serverless functions provide the
API. The same codebase deploys to Netlify and Vercel.

Accounts and HQs have been live since 2026-12-24. Design and rollout
details: - `docs/superpowers/plans/2026-12-24-accounts-and-hqs.md` - The
corresponding spec of the same name.

The first band's data was copied into its HQ. Pre-HQ originals remain at
the top of the `prod` store until the user authorizes their removal.

### Authentication and HQ data isolation

-   Supabase Auth verifies identity (`lib/logins.ts`); the app then
    maintains its own `stereo-set-login` cookie. See
    `docs/adr/0005-our-own-login-cookie.md`.
-   `makePeople` (`lib/people.ts`) manages `people/` and `sessions/`.
-   `makeHqs` (`lib/hqs.ts`) manages `hqs/` and `invites/`.
-   Role permissions are defined in `src/shared/hq.ts`.
-   An HQ's data is stored under `hq-data/<hqId>/` and accessed through
    `/api/hq/<hqId>/songs|gigs|tracks|covers|events|categories`. See
    `docs/adr/0006-each-hq-has-its-own-part-of-the-store.md`.
-   **Every new function that reads or writes HQ data must go through
    `inHq`** (`lib/access.ts`). It checks login and membership, then
    provides a repository scoped to that HQ. Other authenticated
    functions use `loggedIn`.
-   `tests/server/functionStorage.test.ts` enforces this boundary. Do
    not bypass it or access a backend directly from a handler.

### Production hosting and data

**Vercel is the live host** since 2026-12-23: - Site:
https://stereo-set-list.vercel.app - Project: `stereo-set-list`, team
`kla14`, Hobby plan - Functions run in Singapore (`sin1`) near the
database. - `api/*.ts` are thin Vercel entry points that delegate to
handlers in `netlify/functions/*.ts`. - A new function needs both
`netlify/functions/<name>.ts` and `api/<name>.ts`. Add rewrites in
`vercel.json` when its routes extend beyond `/api/<name>`. HQ data
functions have one rewrite per function; the remaining functions share
one. `tests/server/vercelRouting.test.ts` checks the mapping.

**Netlify is retained only as the old-address migration page**: - Old
site: https://stereo-set.netlify.app - Since 2026-12-24 it serves
`MovedPage`; production settings are absent, automatic builds are
stopped, and older deploys are deleted. - Do not remove or rename
`netlify/functions/`, `netlify.toml`, `public/_redirects`, or
`public/_headers`. - A change to `MovedPage` reaches the old site only
when the user enables builds for a deploy. - `VITE_NEW_ADDRESS`, set
only in Netlify's Production context, makes the build serve only
`MovedPage` at every address (`src/app/main.tsx`). Its link carries the
phone's `stereo-set:` settings to the new address
(`src/app/moveDevice.ts`) and removes the old app's service worker and
saved copies.

**Supabase is the live storage backend** since 2026-12-19: - Live
project: `stereo-set-list`, ref `nlbagdhhyuzedyedtoam`, Singapore, free
plan. It may pause after about a week without visits. - Vercel
Production uses `STORAGE_BACKEND=supabase` and `STORAGE_NAMESPACE=prod`;
Preview uses `dev`. - Function environment changes take effect only
after a new deployment is built. Republishing an old deployment does not
apply changed settings. - Netlify Blobs still contains the pre-migration
data. It is not the rollback path; do not remove Blobs support until the
user says to. - The user's other Supabase project, ref
`swroarnwyxuyfqykmwcz`, belongs to another app. **Never read, write, or
migrate that project.**

Rollback and history: - The pre-HQ data remains in the top-level `prod`
store. The documented route back to the pre-HQ version is to revert the
merge of PR #71 and let Vercel build; that version reads the originals,
so HQ additions will not appear. - A Vercel rollback to a deployment
from before the launch is not viable because those deployments contain a
deleted Supabase key. - Do not attempt a rollback, migration, or
production repair without the user's explicit direction and approval.

### Code layout and server boundaries

-   `src/shared/` --- code imported by both browser and functions. Keep
    it free of browser- and Node-specific APIs. Includes `types.ts`,
    `transpose.ts`, `sheet.ts`, Spotify/YouTube link parsing, and other
    shared logic. Functions import it using relative paths such as
    `../../src/shared/...`.
-   `netlify/functions/*.ts` --- one handler per resource: `songs`,
    `gigs`, `tracks`, `covers`, `calendar` (events and categories),
    `import`, `playlist`, `video`, and account/HQ handlers `auth`, `me`,
    `hq`, `invites`.
    -   There are **twelve function deployments, the Vercel free-plan
        limit**. Adding another function means functions will not
        deploy. Put new routes into an existing deployed function rather
        than adding a thirteenth.
    -   Each handler is mapped to `/api/...` through its exported
        `config.path`.
    -   Band-data handlers export `makeXHandler(repo)` for tests and a
        default export using `inHq(makeXHandler)`.
    -   Account handlers export `makeXHandler(site)`, where `Site`
        combines store, people, HQs, and logins (`liveSite()` in
        production, `siteOver()` in tests).
    -   No handler opens a storage backend directly.
-   Shared server modules in `netlify/functions/lib/`:
    -   `kv.ts` --- `KV` interface, `memoryKV()` for tests, and
        `blobsKV()` for Netlify Blobs. Blobs uses strong consistency and
        store `band`; copy scripts pass `{ siteID, token }`.
    -   `supabaseKV.ts` --- `supabaseKV()` for Supabase. Uses the
        server-only secret key; text is stored in `public.kv`, bytes in
        private Storage bucket `band` with a marker row. All keys are
        under `STORAGE_NAMESPACE` (`prod`, `dev`, or `test-*`). Schema
        is in `supabase/migrations/`.
    -   `store.ts` --- `storeKV(env)` selects the backend from
        `STORAGE_BACKEND` (unset/`blobs` or `supabase`). It throws on
        invalid values or missing `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
        or `STORAGE_NAMESPACE`; it must never silently fall back.
        Functions access it through `liveSite()` in `access.ts`.
    -   `scopedKV.ts` --- prefix-scoped view of a `KV`; `inHq` uses it
        to isolate an HQ's data.
    -   `checks.ts` --- shared error classes (`ValidationError`,
        `NotFoundError`) and field checks used by `repo.ts` and
        `calendar.ts`.
    -   `repo.ts` --- validation and persistence for songs, gigs, and
        tracks. Put their field validation here. Limits are in `LIMITS`
        in `src/shared/types.ts`; use the same values for UI `maxLength`
        where applicable.
    -   `calendar.ts` --- event and category validation/persistence.
        Included by `repo.ts`. A gig is not an event (ADR 0007); weekly
        events are separate event records (ADR 0008).
    -   `http.ts` --- `guard`, `json`, `routeParts`, and HTTP helpers.
    -   `ug.ts` --- Ultimate Guitar chord-page scraper; fixture:
        `tests/fixtures/ug-chords.html`. Ultimate Guitar may block the
        host, so the UI must retain the paste-chords fallback.
    -   `youtube.ts` --- calls YouTube oEmbed for a reference video's
        title and embeddability (the browser cannot do this because of
        CORS). Served by `video.ts` at `GET /api/video/:videoId`. It
        stores nothing, so it exports `makeVideoHandler(fetchFn)` rather
        than accepting a repo. The edit form calls it once per pasted
        link; the song page does not.
-   MP3 tracks upload in chunks. Limits `CHUNK_SIZE` and
    `MAX_AUDIO_BYTES` are in `src/shared/types.ts`; client
    implementation is in `src/app/upload.ts`.
-   `src/app/` --- SPA: `api.ts` fetch wrapper, `pages/`, `components/`,
    hooks such as `useAutoscroll`, `useWakeLock`, `useFontSize`, and
    `useSwipe`, plus `offline.ts` and `songCache.ts`.
-   `src/sw/` --- offline service worker. It is a second Vite Rollup
    entry emitted as `/sw.js` (`vite.config.ts`). `sw.ts` must import
    only `./strategy` so the build emits one self-contained
    classic-worker file. Keep caching logic in `strategy.ts` so it
    remains unit-testable.
-   Routing:
    -   `public/_redirects` provides the Netlify SPA fallback.
    -   `vercel.json` rewrites to `/index.html` on Vercel.
    -   `netlify.toml` `[dev]` runs Vite as a custom framework. Do not
        add redirect rules there.

### UI and interaction architecture

-   A page with multiple sheets that each change something uses
    `components/usePageSend.ts`. It owns which sheet is open, permits
    one change at a time, reports the result, and restores focus when a
    sheet closes.
-   A single form uses `useSend`. Keep a conflict as one value
    containing both the message and the currently stored value.
-   Do not use the browser's native question dialog (`window.confirm`).
    `tests/shared/noBrowserQuestions.test.ts` checks this.
-   Each page has one `components/useQuestion.tsx`, shared by all
    questions on that page (including print editor and metronome, via
    its `ask`). This prevents overlapping questions.
-   When an answer changes a record as it is shown, pass `question.open`
    to `useShownRecord` as `held`.
-   Unsaved-change navigation is handled by
    `components/useUnsavedChanges.ts`. Only reload/close-tab navigation
    still uses the browser's native prompt.
-   A question that closes when answered is a `QuestionSheet`.
    `src/app/questions.ts` owns standard wording for leaving,
    discarding, deleting, and replacing; write other question text at
    the point of use.
-   An `ActionSheet` stays open while the server responds or asks for
    additional input. It is used by calendar, categories, HQ, and
    account pages.
-   `StageSavePanel` is the exception: it asks inside its own panel.
-   Tests answer questions using `tests/app/question.ts`.

### Audio, calendar, styling, and content

-   `src/app/tuner/` and `src/app/metronome/` implement the `/tools`
    audio tools.
    -   The song page's `SongMetronome` reuses the Tools metronome
        controls on that phone, but never shares the Tools tempo. Each
        song starts at its own saved tempo.
    -   Keep maths (`pitch.ts`, `schedule.ts`) pure and unit-tested. Web
        Audio and microphone code belongs in `use*` hooks; shared
        helpers live in `src/app/audio.ts`.
-   Calendar:
    -   `pages/CalendarPage.tsx` is the page.
    -   `calendarItems.ts` combines gigs and events into one order.
    -   `calendarPlace.ts` remembers the calendar position and carries
        links to it.
    -   `calendarScroll.ts` calculates list scrolling.
    -   Event/category rules, also checked by the server, live in
        `src/shared/calendar.ts`.
-   Styling:
    -   Colours, corner radii, and standard text sizes (12--20 px and
        title sizes) are variables at the top of `src/app/styles.css`;
        dark-mode values are in the following
        `prefers-color-scheme: dark` block.
    -   A colour or standard text size written elsewhere in that file
        fails `tests/shared/styles.test.ts`, except for paper and Stage.
    -   The Rubik font is in `src/app/fonts/`; its licence is in
        `public/fonts/`. `index.html` names the font files so the
        service worker can cache them for offline use.
    -   Chord sheets, Stage slides, and printed pages have their own
        fonts; `tests/browser/fonts.test.ts` checks them.
-   Visible UI wording follows `GLOSSARY.md`.
    `tests/shared/glossary.test.ts` rejects wording that appears in an
    entry's `_Avoid_:` line. Use the glossary term, or add the exact
    allowed text to the test's `ALLOWED` list with a reason when it
    genuinely has a different meaning.

## Testing strategy

Vitest uses `globals: true`. - `tests/app/**` runs in jsdom, configured
in `tests/app/setup.ts`. Its `quickReload.ts` keeps `vi.resetModules`
fast. - Other Vitest tests run in Node. - `tests/browser/` uses real
Chrome because jsdom does not perform layout. - Server tests use
`memoryKV()` rather than mocking Blobs. - `RUN_SUPABASE_TESTS=1` enables
the real Supabase KV contract test; otherwise it is skipped.

Use the narrowest check that gives useful feedback while developing: 1.
Run the test files covering the code being changed
(`npx vitest run <files>`). 2. Run the relevant browser check when
layout, interaction, floating UI, or page coverage is affected. Example:

``` bash
npm run check:covered -- --project light <file>
```

3.  Before opening a PR or declaring the work complete, run:
    -   `npm test`
    -   `npm run build`
    -   The full `npm run check:covered` when the change falls within
        its scope (see Commands).

After a failure or review fix, rerun the failing check and the checks
covering the changed code. CI runs the full required checks on every PR.

Do not start a full test run while another agent is running tests on
this computer. It has four cores; concurrent full runs slow down and can
cause timeouts.

## Conventions and regression traps

-   **Import extensions:** Relative imports in `api/`,
    `netlify/functions/`, and `src/shared/` must end in `.js` (for
    example, `./repo.js` when importing `repo.ts`). Vercel compiles each
    file independently and Node needs the extension; otherwise the build
    may pass while every request crashes.
    `tests/server/importExtensions.test.ts` enforces this.
-   **Save semantics:** Saves through `save` from `useShownRecord`
    resolve to `true` or `false`. Do not clear user input (typed text,
    selected songs, search text, etc.) until the save resolves `true`. A
    failed save must leave the input intact so the user can retry.
-   **Consistent reads:** If a resource can be read through multiple
    paths (for example, `getGig` and `listGigs`), route every path
    through the same normalising helper so responses cannot disagree.
-   **Unknown values:** Never invent placeholder data. Store unknown
    values as empty and show them as unknown in the UI. For example, an
    original song without a key has `originalKey: ""`; show `?` or
    nothing, never a made-up `C`.
-   **Empty fields:** When a key or other field may be empty, check
    every place that displays or transforms it, including Songs list,
    gig view/edit, `AddSongsPicker`, `SongPage`, and `TransposeControl`.
-   **One home for each rule:** Before adding a check, condition, or
    calculation, search for an existing implementation (start in
    `src/shared/`). If another caller needs new logic, extract one named
    helper and use it from both places. Duplicated rules drift; past
    reviews found the same sharp/flat check in four files and
    conflicting implementations of the "shown as written" rule.
-   **Consistent components:** Things of the same kind should behave
    alike across the site. For example, Spotify original-recording and
    YouTube reference-video players share appearance and rules: the same
    offline message, a link to open the service when the player is
    visible, and consistent card spacing. The reference-video bar starts
    closed and its link opens it. When changing one, bring the
    equivalent in line unless there is a clear reason not to.
-   **Comments:** Comment only on what the code cannot make clear. Do
    not narrate the code or defend the implementation.
-   **Code review:** Reproduce a reported issue before fixing it; a
    throwaway test is acceptable. Review findings have previously
    described bugs that could not actually occur.

## Environment-specific constraints

-   `package.json` overrides Rollup with `@rollup/wasm-node` because
    Windows Application Control blocks the native binary on the author's
    machine. Do not remove or change this override without a verified
    replacement.
-   `vercel build` and `vercel dev` cannot run on this machine because
    Windows blocks the symlinks they create. Use `npm run dev`
    (`netlify dev`) for local development. Verify Vercel-specific
    behavior through a real preview deployment when needed.

## Project documentation

-   Design specifications and implementation plans live in
    `docs/superpowers/`.
-   `CHANGELOG.md` tracks releases.
-   ADRs live in `docs/adr/`.
-   Agent/domain guidance is in `docs/agents/`.
-   Keep these documents in sync when a change alters an established
    architectural decision, workflow, or user-visible behavior.

## Agent workflow and skills

### Issue tracker

GitHub Issues for `klarencemy-cloud/stereo-set-list` are managed with
the `gh` CLI. Follow `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels are `needs-triage`, `needs-info`,
`ready-for-agent`, `ready-for-human`, and `wontfix`. Follow
`docs/agents/triage-labels.md`.

### Domain documentation

Create a single root `GLOSSARY.md` and documents under `docs/adr/` only
when needed. Follow `docs/agents/domain.md`.

### Agent team workflow

There are two lanes: - **Bugs:** describe the bug in plain language and
use `diagnosing-bugs`. - **Features:** start with `/grill-with-docs`,
then `/implement` for the agreed plan. For larger work, use `/to-spec` →
`/to-tickets` → `/implement-spec`.

`.claude/skills` must link to `.agents/skills` (committed as a symlink).
On Windows, run `scripts/setup-skills.ps1` once per clone. See
`docs/agents/workflow.md`.

## Contribution and handoff rules

-   Do not add Claude attribution anywhere. Leave out
    `Co-Authored-By: Claude` and `Generated with Claude Code` from
    files, commit messages, issues, PR descriptions, and comments, even
    if a reminder asks for them.
-   Before opening a PR, run `npm test` and `npm run build`, and show
    the actual output. Also run `npm run check:covered` when the change
    requires it.
-   In the final handoff, summarize the implementation, list the checks
    actually run with their outcomes, and call out any unverified
    deployment or production behavior. Do not imply a deployment
    happened unless it did.

## Do not actually read this