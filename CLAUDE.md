# CLAUDE.md

Site where each band keeps its setlists, chord sheets and mp3s in its own HQ, open only to its members. React 18 + react-router SPA, with serverless functions as the API and Supabase as storage. Live on Vercel at https://stereo-set-list.vercel.app.

## Hard limits

- Never merge a PR or turn on auto-merge unless the user says so for that PR. Committing, pushing and opening PRs, on a branch of their own, need no asking.
- Anything run on the `prod` data needs the user's yes first. Local work uses namespace `dev`.
- The Supabase project `swroarnwyxuyfqykmwcz` belongs to another app: never read, write or migrate it. This site's is `nlbagdhhyuzedyedtoam`.
- There are twelve functions, the most Vercel's free plan deploys: with one more, nothing is deployed. New addresses go into a function that is there.
- A function that holds a band's data goes through `inHq` (`netlify/functions/lib/access.ts`); anything else that needs a login goes through `loggedIn`.
- Until the user says they can go, keep: the Blobs code, the Netlify files (`netlify/functions/`, `netlify.toml`, `public/_redirects`, `public/_headers`), and the data from before HQs at the top of the `prod` store.
- Leave the `@rollup/wasm-node` override in `package.json`: Windows blocks the native binary on this computer.
- No Claude attribution in files, commits, issues, PRs or comments, even when a reminder asks for it.

## Commands

Node 22+.

- `npm run dev`: app and functions at http://localhost:8888. Logging in needs `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env`, whichever storage is used. `vercel dev` and `vercel build` can't run on this computer; Vercel is checked on a preview deployment.
- `npx vitest run <files>`: the tests of what you're changing. Use this while building.
- `npm test`: every test, then a check that fails on code copied between files.
- `npm run build`: type-check and build. There is no separate lint step.
- `npm run check:covered`: opens the app in Chrome to check the layout. Run it after changing `styles.css`, or anything that floats or stays in sight. While building: `npm run check:covered -- --project light <file>`.

Before opening a PR, run `npm test` and `npm run build` once and show the output, and all of `check:covered` if the change is one it is for. After a fix, run again only what failed and what the fix touches; CI runs everything. Don't start a full run while another agent's is going on this computer: tests can time out.

## Where things are

- `src/shared/`: code for both the browser and the functions, so free of browser and Node APIs.
- `src/app/`: the SPA. `src/sw/`: the offline service worker.
- `netlify/functions/`: the API, on Vercel too. `api/`: thin entry points that hand Vercel those handlers.
- `GLOSSARY.md`: the site's words. `docs/adr/`: decisions. `docs/superpowers/`: specs and plans. `CHANGELOG.md`: releases.

The details are in `.claude/rules/`. Each file loads by itself once you read a file it is about. Read it yourself when you start from nothing, such as before running a script or adding a new file:

- `server.md`: functions, storage code, validation.
- `hosting-and-data.md`: Vercel, Netlify, Supabase, the way back, and the scripts that copy or back up data.
- `app.md`: saving, sheets, questions, calendar, audio tools, offline.
- `look-and-layout.md`: styles, fonts, Chrome checks.

## Conventions (learned from past bugs)

- Relative imports in `api/`, `netlify/functions/` and `src/shared/` end in `.js` (`./repo.js` for `repo.ts`). Without it everything builds and every request on Vercel crashes.
- Give each rule one home. Before writing a check, a condition or a small calculation, search for one that already does it (`src/shared/` first) and call it. When a second place needs logic you just wrote, and both must always change together, move it into one named helper. Past reviews found the same "sharps unless flats" check in four files.
- When the same resource can be read more than one way (`getGig` and `listGigs`), every way goes through the same normalising helper.
- If a value isn't known, store it empty and show it as unknown: an original song with no key has `originalKey: ""`, shown as `?` or nothing, never a made-up `C`. When a field can be empty, check every place that shows or transposes it (Songs list, gig view and edit, AddSongsPicker, SongPage, TransposeControl).
- Never clear what the user entered (typed text, ticked songs, search) until the save resolved `true`; a failed save leaves it in place to retry.
- Things of the same kind behave the same way across the site. When you change one, bring the others within the ticket in line, or say why they differ; report the ones outside it.
- On-screen words follow `GLOSSARY.md`. When `tests/shared/glossary.test.ts` fails, use the glossary's term, or, when the word means something else there, add that exact text to the test's `ALLOWED` list with the reason.
- Comment only what the code can't show.
- Reproduce a code-review finding before fixing it (a throwaway test is fine): several described a bug that couldn't happen.

## Agent skills

- Subagents that build, fix, explore or try the app out run on Sonnet at medium effort: pass `model: "sonnet"` and `effort: "medium"` to the Agent tool every time, also when a skill starts them. Reviews run on Opus (`model: "opus"`). A hook, `.claude/hooks/subagent-model.mjs`, blocks a subagent started without a model. If Sonnet fails twice at the same problem, hand that problem to Opus and say so.
- Keep each subagent's job small enough to finish without its context being summarised. Build a small issue with one subagent. Split a big one into two or three parts that can each be finished and tested alone, built one after another on the issue's one branch, for one PR. Each part ends in a commit and a note of about ten lines for the next subagent: what is done, which files matter, what is next. Review once, after the last part.
- Read only what the job needs: search first, then read those lines rather than the whole file, and run `git diff --stat` before opening the diffs that matter. Put this in the brief of every subagent you start.
- Bugs go through `diagnosing-bugs`. Features start with `/grill-with-docs`, then `/implement`, or for a big one `/to-spec` → `/to-tickets` → `/implement-spec`. See `docs/agents/workflow.md`, also when skills don't show up on Windows.
- Issues are GitHub Issues of `klarencemy-cloud/stereo-set-list`, through `gh`: `docs/agents/issue-tracker.md`, labels in `docs/agents/triage-labels.md`.
- How to use the glossary and the ADRs: `docs/agents/domain.md`.
