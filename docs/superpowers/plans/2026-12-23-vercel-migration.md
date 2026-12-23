# Vercel Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the band site from Vercel (free Hobby plan, functions in Singapore) with nothing changed for the band except the web address, while the Netlify site keeps working as the way back.

**Architecture:** The handlers in `netlify/functions/*.ts` already take a web `Request` and return a `Response`. Seven three-line files in `api/` hand Vercel those same handlers, and `vercel.json` does the routing, so one codebase deploys to both hosts. Both hosts use the same Supabase data (`prod`), so there is no data copy and no "stop editing" window. A notice on the old address carries each phone's own settings to the new one.

**Tech Stack:** Vite 5, React 18, TypeScript 5.6, Vercel Functions (Node 22), Supabase, Vitest.

**Spec:** No separate design doc. Agreed with the user in conversation, 2026-12-18 to 2026-12-23:

1. Order of the larger move: Supabase storage (done, live since 2026-12-19), then Vercel (this plan), then login (later, not here).
2. Functions run in Singapore (`sin1`), beside the database. The band is in the Philippines.
3. The band uses a `….netlify.app` address, with no domain of its own. The new address will therefore be different, and a browser keeps saved gigs, stage notes and settings per address.
4. The user does the dashboard steps. The agent never sees the secret key.

**My proposals, not yet confirmed by the user:** Task 3 (carrying phone settings over), the project name `stereo-set-list`, and leaving the Netlify code in place until a later cleanup. Task 3 can be dropped without affecting the others; skip step 7.4 too in that case.

## Global Constraints

- **Never commit, push, open a PR or merge** unless the user explicitly says so in the current conversation. "Checkpoint" means: show `git status` and the diff summary, then ask.
- No `Generated with Claude` or `Co-Authored-By` lines in any file, commit, issue or PR.
- Branch `feat/vercel` from an up-to-date `origin/main`. The local `main` was behind on 2026-12-23: fetch first.
- Never read, write or migrate the Supabase project `swroarnwyxuyfqykmwcz`. The band's is `nlbagdhhyuzedyedtoam`.
- The Supabase secret key never appears in `src/`, `dist/`, a committed file, a log line or the chat.
- No API address, response shape or status code changes. The service worker saves by `/api/...` address.
- The Netlify site must keep building and working from the same code throughout. Don't move or rename `netlify/functions/`, and don't remove `netlify.toml`, `_redirects`, `_headers`, `@netlify/blobs` or `netlify-cli`.
- Leave `overrides` in `package.json` alone.
- Each Netlify production deploy uses up credits from a hard monthly limit that pauses the site. Don't trigger more of them than the plan says.
- On-screen words follow `GLOSSARY.md` (`tests/shared/glossary.test.ts` checks).
- Files use LF line endings.
- Before asking to open a PR: run `npm test`, `npm run build` and `npm run check:covered`, and show the output.

## What was already tried (2026-12-23, in a throwaway copy of `origin/main` at `ee2c5fd`)

| Question | Result |
|---|---|
| Do the functions build for Vercel as they are? | They build, then **crash on every request**: `ERR_MODULE_NOT_FOUND`. Vercel compiles each file separately and Node needs file extensions on relative imports. The build does not warn. |
| Does adding `.js` to the relative imports fix it? | Yes. All 7 built functions load. 71 imports in 22 files. |
| Does that break anything else? | No. `vitest run`: 1310 passed, 13 skipped (the Supabase integration test). jscpd: 0 clones. `tsc` and `vite build` pass. Netlify's bundler, esbuild, accepts them. |
| Does the `vercel.json` in Task 2 build? | Yes, with CLI 48. Its generated rules send nested API addresses to the functions and pages to `index.html`. |
| Does the current Vercel CLI (69.8.0) work on this PC? | **No.** `vercel build` fails with `EPERM … symlink`, because Windows blocks symlinks here. So local development stays on `npm run dev` (`netlify dev`), and Vercel is checked on a real preview deployment. Don't switch `npm run dev` to `vercel dev`. |

**Not proven until a preview is deployed:** that after a rewrite the function still sees the original address in `request.url`. `routeParts()` depends on it. Vercel's docs imply it does. Step 6.4 checks it first.

## Review Focus

1. **A new relative import without `.js`.** Tests and builds would pass and the live site would crash. Expected: a test fails. Pinned in Task 1.
2. **Nested API addresses** (`/api/tracks/<id>/parts/2`). Vercel applies rewrites before dynamic routes, so a careless page rule answers them with the app's HTML. Pinned in Task 2, and on the preview in step 6.4.
3. **A new function added for Netlify but not for Vercel**, or the reverse. Expected: a test fails. Pinned in Task 2.
4. **A phone that already has settings at the new address when it follows the move link**, or follows it twice. Expected: what is already there is kept. Pinned in Task 3.
5. **A damaged or tampered move link.** Expected: the app opens normally and nothing is stored outside `stereo-set:` keys. Pinned in Task 3.

---

## File map

| File | Change | Responsibility |
|---|---|---|
| `netlify/functions/**/*.ts`, `src/shared/*.ts` | Modify | `.js` on relative imports |
| `tests/server/importExtensions.test.ts` | Create | Fails on a relative import without `.js` in code the functions load |
| `api/{songs,gigs,tracks,covers,import,playlist,video}.ts` | Create | Vercel entry points |
| `vercel.json` | Create | Build, region, routing, headers |
| `tests/server/vercelRouting.test.ts` | Create | Both hosts serve the same API addresses |
| `tsconfig.json` | Modify | Add `"api"` to `include` |
| `.gitignore` | Modify | Add `.vercel/` |
| `src/app/moveDevice.ts` | Create | Build and read the move link |
| `src/app/components/NewAddressNotice.tsx` | Create | The notice on the old address |
| `src/app/main.tsx`, `src/app/App.tsx`, `src/app/styles.css`, `src/vite-env.d.ts` | Modify | Wire the two above in |
| `tests/app/moveDevice.test.ts`, `tests/app/NewAddressNotice.test.tsx` | Create | Their tests |
| `CLAUDE.md`, `README.md`, `CHANGELOG.md` | Modify | Describe hosting on Vercel |

---

### Task 1: Import endings that Vercel's Node can load

**Files:**
- Modify: every `.ts` file in `netlify/functions/` (including `lib/`) and `src/shared/` that has a relative import
- Test: `tests/server/importExtensions.test.ts`

**Interfaces:**
- Produces: the rule that relative imports in `api/`, `netlify/functions/` and `src/shared/` end in `.js`. TypeScript, Vite, Vitest and esbuild all resolve them to the `.ts` file.

- [x] **Step 1: Create the branch**

Run: `git fetch origin; git switch -c feat/vercel origin/main --no-track`
Expected: `Switched to a new branch 'feat/vercel'`

- [x] **Step 2: Write the failing test**

One test, "relative imports in code the functions load end in .js". List every `.ts` file under `api`, `netlify/functions` and `src/shared` (skip a folder that doesn't exist yet). In each, match both forms, across line breaks:

```ts
const RELATIVE = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.\.?\/[^"']+)["']/g;
```

Collect `"<file>: <specifier>"` for each specifier that doesn't end in `.js`, and assert:

```ts
expect(files.length).toBeGreaterThan(20); // the scan really found the code
expect(missing).toEqual([]);
```

Add a comment saying why: Vercel compiles each file on its own, so a missing ending builds cleanly and then crashes on every request.

- [x] **Step 3: Run it to make sure it fails**

Run: `npx vitest run tests/server/importExtensions.test.ts`
Expected: FAIL, listing 71 imports.

- [x] **Step 4: Add `.js` to those imports** (Git Bash, from the repo root)

```bash
sed -i -E 's#(from|import) "(\.\.?/[^"]+)"#\1 "\2.js"#' $(find netlify/functions src/shared -name '*.ts')
```

Run it once only: a second run would add `.js` twice. Then `git diff --stat` shows 22 files, 71 insertions, 71 deletions.

- [x] **Step 5: Run the checks**

Run: `npx vitest run tests/server/importExtensions.test.ts`, then `npm test` and `npm run build`
Expected: all pass, 0 clones.

- [x] **Step 6: Checkpoint**

---

### Task 2: Vercel entry points and routing

**Files:**
- Create: `api/songs.ts`, `api/gigs.ts`, `api/tracks.ts`, `api/covers.ts`, `api/import.ts`, `api/playlist.ts`, `api/video.ts`, `vercel.json`
- Modify: `tsconfig.json`, `.gitignore`
- Test: `tests/server/vercelRouting.test.ts`

**Interfaces:**
- Consumes: the default export `(req: Request) => Promise<Response>` and `config.path` of each `netlify/functions/<name>.ts`.
- Produces: `api/<name>.ts`, each with a default export `{ fetch: (req: Request) => Promise<Response> }`.

- [x] **Step 1: Write the failing tests**

```ts
// names = the .ts files directly in netlify/functions, without ".ts"
it("every function has a Vercel entry point, and the other way round", () => {
  expect(apiNames.sort()).toEqual(names.sort());
});
it("each entry point hands over the same handler", async () => {
  // for each name: (await import(`../../api/${name}.ts`)).default.fetch
  //   toBe (await import(`../../netlify/functions/${name}.ts`)).default
});
it("nested API addresses reach their function, never the app's page", () => {
  // Every address in every function's config.path, with :params filled in ("abc", or "2" for :n).
  // An address with only /api/<name> needs no rule: Vercel serves api/<name>.ts there.
  // Any longer one: the FIRST rewrite whose source matches turns it into `/api/${name}`.
});
it("app pages open the app, and an unknown API address doesn't", () => {
  // first matching rewrite's destination:
  //   "/", "/songs/abc", "/gigs/abc", "/tools" → "/index.html"
  //   "/api/nope", "/api/nope/x"               → no match (Vercel answers 404)
});
it("runs beside the database", () => {
  expect(vercel.regions).toEqual(["sin1"]);
});
it("sends the same headers as Netlify", () => {
  // the "/(.*)" headers entry holds exactly X-Robots-Tag: noindex and X-Content-Type-Options: nosniff,
  // and each "Name: value" line in public/_headers is among them
});
```

The sources used are plain regular expressions, so the test matches with `new RegExp("^" + source + "$")` and substitutes `$1` itself.

- [x] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/server/vercelRouting.test.ts`
Expected: FAIL, `api/` and `vercel.json` don't exist.

- [x] **Step 3: Create the seven entry points.** Each is exactly this, with its own name:

```ts
import handler from "../netlify/functions/songs.js";

// Vercel's way in to the same handler Netlify serves. The addresses are in vercel.json.
export default { fetch: handler };
```

- [x] **Step 4: Create `vercel.json` exactly:**

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "regions": ["sin1"],
  "rewrites": [
    { "source": "/api/(songs|gigs|tracks|covers|video)/(.*)", "destination": "/api/$1" },
    { "source": "/((?!api/).*)", "destination": "/index.html" }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Robots-Tag", "value": "noindex" },
        { "key": "X-Content-Type-Options", "value": "nosniff" }
      ]
    }
  ]
}
```

Real files (`/sw.js`, `/assets/...`) are served before rewrites apply. Don't use file names like `api/songs/[id].ts`: Vercel matches those after rewrites.

- [x] **Step 5:** Add `"api"` to `include` in `tsconfig.json`, and `.vercel/` to `.gitignore`.

- [x] **Step 6: Run the checks**

Run: `npx vitest run tests/server`, then `npm test` and `npm run build`
Expected: all pass. Task 1's test now covers `api/` too.

- [x] **Step 7: Checkpoint**

---

### Task 3: Carry each phone's settings to the new address

A browser won't let the new address read what the old one saved. On the old address the app shows a notice with a link that carries this phone's `stereo-set:` settings (stage notes, colours, text sizes, scroll speeds, tuner and metronome) after a `#`. Browsers never send that part to a server.

Songs and gigs saved for offline are not carried. They have to be saved again at the new address, and the notice says so.

**Files:**
- Create: `src/app/moveDevice.ts`, `src/app/components/NewAddressNotice.tsx`
- Modify: `src/app/main.tsx`, `src/app/App.tsx`, `src/app/styles.css`, `src/vite-env.d.ts`
- Test: `tests/app/moveDevice.test.ts`, `tests/app/NewAddressNotice.test.tsx`

**Interfaces:**
- Produces:
  - `export function moveLink(newAddress: string, storage: Storage): string`: `<newAddress>/#move=<encodeURIComponent(JSON.stringify({ key: value, … }))>`, holding every key that starts with `stereo-set:`, with its raw stored string.
  - `export function receiveMove(hash: string, storage: Storage): number`: stores the settings from `location.hash`, and returns how many it stored.
  - `<NewAddressNotice address={string | undefined} />`
- The setting `VITE_NEW_ADDRESS` (for example `https://stereo-set-list.vercel.app`, no slash at the end) is set **only on Netlify**, in step 7.4. Unset means no notice.

- [x] **Step 1: Write the failing tests**

```ts
// moveDevice.test.ts, each with a cleared localStorage
it("carries this app's settings across, and nothing else", () => {
  // old phone: "stereo-set:stage-notes:s1" = '[{"text":"señor 🎸 & #1"}]', "stereo-set:show-chords" = "off", "other" = "x"
  // link starts with "https://new.example/#move="
  // clear storage; receiveMove(new URL(link).hash, localStorage) → 2
  // both values are exactly as before; "other" is null
});
it("keeps what the new address already has, so following the link twice is safe", () => {
  // storage has "stereo-set:show-chords" = "on"; the link carries "off" → stays "on", returns 0
});
it("ignores a hash that isn't a move link, or a damaged one", () => {
  for (const h of ["", "#", "#chorus", "#move=", "#move=%", "#move=%7B", "#move=null", "#move=%5B1%5D"])
    expect(receiveMove(h, localStorage)).toBe(0);
  expect(localStorage.length).toBe(0);
});
it("stores only text under stereo-set: keys", () => {
  // { "evil": "x", "stereo-set:a": 5, "stereo-set:b": "ok" } → returns 1; only "stereo-set:b" is stored
});
it("doesn't stop the app when storage is blocked or full", () => {
  // storage.setItem throws → returns 0, doesn't throw
});

// NewAddressNotice.test.tsx
it("shows nothing without a new address", …);
it("shows nothing at the new address itself", …);   // address === location.origin
it("links to the new address with this phone's settings as they are when tapped", () => {
  // render, THEN set localStorage "stereo-set:show-chords" = "off", then click:
  // the link's href now contains encodeURIComponent('"stereo-set:show-chords":"off"')
  // (stop jsdom's navigation with preventDefault in a document listener)
});
```

- [x] **Step 2: Run them to make sure they fail**

Run: `npx vitest run tests/app/moveDevice.test.ts tests/app/NewAddressNotice.test.tsx`
Expected: FAIL, modules not found.

- [x] **Step 3: Implement `moveDevice.ts`**, with every read, parse and write inside `try`.

- [x] **Step 4: Implement `NewAddressNotice`.** Exact text: **"Stereo Set has a new address."** then "Your stage notes and settings on this phone come with you. Save your gigs for offline again there." and a link reading **"Go to the new address"**. The link is a normal `<a>`. Its `href` is worked out at render and refreshed on click, before the browser follows it.

- [x] **Step 5: Wire them in**
  - `main.tsx`, before `createRoot`: if `location.hash` starts with `#move=`, call `receiveMove(location.hash, localStorage)`, then `history.replaceState(null, "", location.pathname + location.search)`. It must run before the first render, because settings are read when components first appear.
  - `App.tsx`: `<NewAddressNotice address={import.meta.env.VITE_NEW_ADDRESS} />` directly under `</header>`, in the normal page flow and not floating. Style it like the existing notices in `styles.css`, and hide it in print. Check that stage mode covers it.
  - `vite-env.d.ts`: declare `readonly VITE_NEW_ADDRESS?: string` on `ImportMetaEnv`.

- [x] **Step 6: Run the checks**

Run: `npm test`, then `npm run build`, then `npm run check:covered`
Expected: all pass, including the glossary test. If the glossary test objects to a word, reword it to the glossary's term.

- [x] **Step 7: Look at it.** With nothing already on port 8888, run `$env:VITE_NEW_ADDRESS='https://example.com'; npm run dev`. On a phone-sized window the notice shows on Gigs and Songs, doesn't cover anything, and isn't on stage. Stop the server and run `Remove-Item Env:VITE_NEW_ADDRESS`.

- [x] **Step 8: Checkpoint**

---

### Task 4: Docs

**Files:** Modify `CLAUDE.md`, `README.md`, `CHANGELOG.md`

- [x] **Step 1: `CLAUDE.md`**
  - Architecture: the live site is on Vercel (project name, team `kla14`, Hobby, functions in `sin1`). `api/*.ts` are thin entry points to `netlify/functions/*.ts`; addresses are in `vercel.json`. A new function needs both, and `vercelRouting.test.ts` checks that. The Netlify site is the way back, on the same Supabase data.
  - Conventions: relative imports in `api/`, `netlify/functions/` and `src/shared/` end in `.js`, and why.
  - Environment quirks: `vercel build` and `vercel dev` can't run on this PC (symlinks), so local development stays on `netlify dev`.
  - Blobs can't be used on Vercel: there `STORAGE_BACKEND` must be `supabase`.
  - Write "live since" only in step 7.6, once it's true.
- [x] **Step 2: `README.md`:** replace "Deploy on Netlify" with "Deploy on Vercel", using the settings in Task 5. Correct the line that says data is stored in Netlify Blobs. Keep "Check after the first deploy", with "Netlify" changed to "Vercel".
- [x] **Step 3: `CHANGELOG.md`:** an Unreleased entry for the band: the site has a new address; the old one shows a link that brings your stage notes and settings; save gigs for offline again.
- [x] **Step 4: Full verification.** Run `npm test`, `npm run build` and `npm run check:covered`, and show the output.
- [x] **Step 5: Checkpoint.** Ask whether to commit and push the branch. **Don't open or merge a PR before Task 6 passes.**

---

### Task 5: Create the Vercel project (the user, in the dashboard)

The user has a Vercel account: team "KLA" (`kla14`), Hobby. Hobby is for non-commercial use.

- [x] **Step 5.1: Settle the address first.** The project name becomes the address (`<name>.vercel.app`), and changing it later loses everyone's phone settings again. Suggested: `stereo-set-list`; Vercel adds something to the name if it's taken. If the user wants a domain of their own, now is the best time: they would never have to move address again.
- [x] **Step 5.2:** Add New → Project → import `klarencemy-cloud/stereo-set-list`. Framework: Vite. Leave the build settings alone (`vercel.json` has them).
- [x] **Step 5.3: Add the settings before pressing Deploy.** The user copies the values from their own `.env` or the Supabase dashboard, never through the chat:

| Name | Production | Preview |
|---|---|---|
| `STORAGE_BACKEND` | `supabase` | `supabase` |
| `STORAGE_NAMESPACE` | **`prod`** | **`dev`** |
| `SUPABASE_URL` | `https://nlbagdhhyuzedyedtoam.supabase.co` | same |
| `SUPABASE_SECRET_KEY` (mark Sensitive) | the secret key | same |

  Set nothing for Development. Don't add `NETLIFY_*` or `VITE_NEW_ADDRESS`.
- [x] **Step 5.4:** Deploy. This first one builds `main`, which has no `api/` folder yet, so its pages open without any data. That's expected. Don't share the address yet.
- [x] **Step 5.5:** Settings → General → Node.js Version: **22.x**.
- [x] **Step 5.6 (agent):** With the Vercel tools, read the project back: linked to the right repository, Node 22.x, the four names present for both environments. Look at names only; never decrypt values.

---

### Task 6: Check a preview deployment

- [ ] **Step 6.1 (agent, only once the user has said to push):** Push `feat/vercel`. Vercel builds a preview. If the branch was pushed before Task 5, push again or redeploy it from the dashboard.
- [ ] **Step 6.2 (agent):** Read the build log. Expected: Ready, 7 functions, region `sin1`.
- [ ] **Step 6.3:** Previews are behind Vercel's own sign-in by default. Use the Vercel tools (`get_access_to_vercel_url`, `web_fetch_vercel_url`) or the user's signed-in browser. Leave the protection on.
- [ ] **Step 6.4 (agent): The addresses, first.**

| Ask for | Expected |
|---|---|
| `/api/songs` | 200, a JSON list of `dev` songs |
| `/api/songs/<an id from that list>` | 200, **that one song**, not the list |
| `/api/songs/none` | 404, `{"message":"Not found"}` |
| `/api/nope` | 404, not the app's page |
| `/songs/<id>` opened directly | the app |
| `/sw.js` | JavaScript, not HTML |

  Each answer has `X-Robots-Tag: noindex`, and the API ones have `sin1` in `x-vercel-id`.

  If `/api/songs/<id>` returns the list, the function isn't seeing the original address. **Stop and tell the user.** The fix is to pass the path in the rewrite and have `routeParts()` read it, which needs its own test. Don't improvise it on the live site.
- [ ] **Step 6.5 (agent and user): The app, on `dev` data.**
  1. Create, edit and transpose a song. Edit it in two tabs: the second save reports the conflict.
  2. Create a gig with a cover photo, reorder it, reload.
  3. Upload an mp3 over 3 MB, play it, seek near the end, delete it. (Vercel's limit is 4.5 MB per request; pieces are 3 MB.)
  4. Save a gig for offline, turn on flight mode, open it, open stage.
  5. Import from Ultimate Guitar and from a Spotify playlist, and paste a YouTube link. Those sites may refuse Vercel's servers. The paste box must then appear, as it does on Netlify. Tell the user if an import that works on Netlify fails here.
  6. If Task 3 was done: open `/#move=%7B%22stereo-set%3Ashow-chords%22%3A%22off%22%7D`. The address bar loses the `#…` part and song pages open with chords off.
- [ ] **Step 6.6 (agent):** Check the preview's runtime errors. Expected: none unexplained.
- [ ] **Step 6.7: Checkpoint.** Report what passed and what didn't, then ask whether to open the PR to `main`.

---

### Task 7: Go live

Both sites read and write the same `prod` data, and a save only lands if nobody changed the record since it was read. Bandmates can use either address on the same day.

- [ ] **Step 7.1 (user):** Merge the PR. Vercel and Netlify both deploy it. Not on the day of a gig.
- [ ] **Step 7.2 (agent):** On the Vercel address, repeat step 6.4 against production. Then compare `/api/songs`, `/api/gigs` and `/api/tracks` with the Netlify site: the same ids and `updatedAt` values. Confirm the address opens in a private window, without a Vercel sign-in.
- [ ] **Step 7.3 (user):** On a real phone at the new address: open a gig, play a recording, make one small edit, and see it on the old address after a reload.
- [ ] **Step 7.4 (user):** In Netlify's environment variables, set `VITE_NEW_ADDRESS` to the new address for **Production**, available to **Builds**. Trigger one deploy. When it's live, turn off automatic builds (Build settings → Stop builds), so later merges don't use up Netlify credits.
- [ ] **Step 7.5 (user):** Tell the band. Suggested message:

  > Stereo Set has a new address: <address>. Open the old one first and tap "Go to the new address", so your stage notes and settings come along. Then save your gigs for offline again and add the new one to your home screen. Don't delete the old icon yet: first open a song with stage notes from the new icon and check they're there. If they aren't, keep the old icon and tell me.

- [ ] **Step 7.6 (agent):** Update `CLAUDE.md` with the live date and address, then Checkpoint.

**If something is wrong:** the band goes back to the old address, which keeps working on the same data. Nothing needs copying. For a bad deploy on Vercel alone, use Instant Rollback; Hobby only goes back one deployment.

---

## Not in this plan

- **Login and sign-up.** The next project. Until then, anyone with the address can edit, as today.
- **Closing Netlify.** After a few weeks, once nobody uses the old address and the user says so: redirect it to the new one, then remove the Netlify-only code, move `netlify/functions/` to a neutral folder, drop Blobs, and replace `netlify dev`. Removing Blobs also ends that way back.

## Risks the user should know

- **iPhone home-screen icons.** On iPhone, an app added to the home screen keeps its own storage, apart from Safari. The link may open in a browser view, so settings may land there and not in a newly added home-screen app. This wasn't tested. Bandmates with stage notes they care about should keep the old icon until they've checked.
- **Phones see the notice late.** An installed app may show its saved copy once before it picks up the version with the notice.
- **Supabase's free plan still pauses** after about a week without visits, on either host.
