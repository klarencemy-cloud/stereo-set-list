# Accounts and HQs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any band can sign up and keep its gigs, songs and recordings in an HQ that only its members can open.

**Architecture:** Supabase Auth proves who someone is; our functions then set their own `HttpOnly` login cookie. People, HQs and invites are records in the existing `KV` store, and each HQ's data sits under `hq-data/<hqId>/`, where today's `makeRepo` runs unchanged on a scoped view. The HQ id is part of every data address, and one check (`openHq`) stands in front of all of them.

**Tech Stack:** TypeScript 5.6, React 18, react-router 6.28, Vite 5, Vercel Functions (Node 22), Supabase (`@supabase/supabase-js` 2.120.1, already installed), Vitest. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-24-accounts-and-hqs-design.md`. Screens follow prototype A, https://claude.ai/artifact/3u912Uhah6QYhGTgja65TR; its wording is the reference for any text this plan doesn't quote.

**My proposals, not yet confirmed by the user:**

1. A link to a gig or song in another of the person's HQs switches to that HQ by itself (Task 11).
2. Losing access shows a bar and waits for the next move to another page, so a stage screen never blanks mid-song (Task 10).
3. A gig in an HQ without a band cover photo shows the HQ's letter tile (Task 13).
4. If a deleted HQ's owner has deleted their account, the admin who brings it back becomes its owner (Task 4).
5. Someone who leaves by choice doesn't end the current invite. Removing someone does (Task 4).

## Global Constraints

- **Never commit, push, open a PR or merge** unless the user explicitly says so. "Checkpoint" means: run the task's tests, show `git status` and the diff summary, then ask. Merging to `main` deploys the live site, so the merge itself is launch day (Task 18).
- No `Generated with Claude` or `Co-Authored-By` lines in any file, commit, issue or PR.
- Branch `feat/accounts-and-hqs` from a freshly fetched `origin/main`. Carry over the uncommitted `GLOSSARY.md` and this plan and spec.
- Never read, write or migrate the Supabase project `swroarnwyxuyfqykmwcz`. This site's is `nlbagdhhyuzedyedtoam`. Local work uses namespace `dev`, never `prod`.
- Secrets (Supabase key, Gmail app password, Google client secret, `CRON_SECRET`) never appear in `src/`, `dist/`, a commit, a log or the chat. The user types them into the dashboards.
- An email address goes only to its own person, in `/api/me`. No other response or log line holds one.
- Relative imports in `api/`, `netlify/functions/` and `src/shared/` end in `.js`. Each rule has one home. Files use LF (`GLOSSARY.md` is CRLF in the working copy; keep it so).
- On-screen words follow `GLOSSARY.md`. Saves never clear what was typed until they succeed.
- Keep Blobs in the code. Don't rename or remove `netlify/functions/`, `netlify.toml`, `public/_redirects` or `public/_headers`.
- Limits: display name 40 characters, HQ name 60, password 8 to 72, invite 24 hours, bring back 30 days, login cookie 400 days, 25 MB per recording as today.
- Before asking to open a PR: run `npm test`, `npm run build` and `npm run check:covered`, and show the output.

## Checked, and still to check

| Fact | State |
|---|---|
| Supabase counts login attempts per address; a server passes on the visitor's with `Sb-Forwarded-For`, a secret key and a dashboard setting | Documented: https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding |
| Supabase's built-in email only reaches the project's own team, so an email sender is required | Documented: https://supabase.com/docs/guides/deployment/going-into-prod |
| Email links can carry `{{ .TokenHash }}` and `{{ .RedirectTo }}` | Documented: https://supabase.com/docs/guides/auth/redirect-urls |
| Vercel runs crons only on production and sends `Authorization: Bearer <CRON_SECRET>` | Documented: https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs |
| A plain Gmail account can send for Supabase | **Not proven.** Supabase's guide is for Google Workspace. Step 16.3 tests it |
| 11 functions fit Vercel's free plan (believed limit 12), and it allows a daily cron | **Not confirmed.** Step 17.1 checks |
| Old Vercel deployments need a Vercel login to open | **Not confirmed.** Replacing the key covers it either way. Step 18.6 checks |

## Review Focus

1. **Two tabs, or a tab left open, on different HQs.** Switching HQ in one tab must not make the other save into the wrong band. Expected: a tab keeps the HQ it was loaded with. Pinned in Task 9.
2. **A storage failure or weak signal while checking a login.** Expected: an error or the saved copy, never a logout and never wiped songs. Pinned in Tasks 5, 8 and 10.
3. **A slow read that finishes after a logout or removal.** Expected: it isn't saved back onto the phone. Pinned in Task 8.
4. **Two people changing one HQ at the same moment** (a join while the invite is cancelled, two admins changing roles). Expected: both changes land, or the later one is refused. Pinned in Task 4.
5. **The band cover photo and the daily tidy-up of unused photos.** No gig names that photo, so today's tidy-up would delete it after 24 hours. Pinned in Task 2.

---

## File map

| File | Change | Responsibility |
|---|---|---|
| `src/shared/hq.ts` | new | Role rules, invite codes, time limits, the shapes the API sends |
| `netlify/functions/lib/records.ts` | new | JSON records over a `KV`, with safe concurrent changes (moved out of `repo.ts`) |
| `netlify/functions/lib/scopedKV.ts` | new | A view of the store limited to one prefix |
| `netlify/functions/lib/people.ts` | new | People and their logins |
| `netlify/functions/lib/hqs.ts` | new | HQs, members, invites, delete and bring back |
| `netlify/functions/lib/logins.ts` | new | The `Logins` interface and its Supabase version |
| `netlify/functions/lib/access.ts` | new | Cookie, login check, membership check |
| `netlify/functions/{auth,me,hq,invites}.ts`, `api/` twins | new | Endpoints |
| `netlify/functions/{songs,gigs,tracks,covers,import,playlist,video}.ts` | change | Behind the checks |
| `netlify/functions/lib/{repo,http}.ts`, `vercel.json` | change | Band cover option, key kinds, new errors, new addresses |
| `src/app/{hq,me,stageNotesOwner}.ts` | new | Which HQ this page is for; who is logged in; whose notes show |
| `src/app/{api,upload,cover,offline,moveDevice,main}.ts(x)`, `src/sw/strategy.ts` | change | HQ addresses, dropping saved copies |
| `src/app/pages/{Welcome,EmailLink,Name,NoHq,CreateHq,Join,Hq,Account,Moved}Page.tsx` | new | Screens |
| `src/app/components/{TopBar,HqPhoto,AccessBar}.tsx` | new | Switcher and account circle; band photo or letter tile; lost-access bar |
| `scripts/{backup-store,move-into-hq}.ts`, `scripts/lib/{folderKV,mirror}.ts` | new/change | Backup and the data move |

---

# Stage 1: the server

### Task 1: Role rules and invite codes

**Files:** Create `src/shared/hq.ts`. Modify `src/shared/types.ts` (`LIMITS`: `displayName: 40`, `hqName: 60`). Test `tests/shared/hq.test.ts`.

**Interfaces, produces:**

```ts
export type Role = "owner" | "admin" | "member";
export type HqAction = "rename" | "changeCover" | "delete" | "restore" | "makeAdmin" | "takeAdmin" | "handOver";
export function can(role: Role, action: HqAction): boolean;
export function canRemove(by: Role, target: Role): boolean;
export const CODE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // nothing that looks like something else
export function tidyInviteCode(typed: string): string | null;   // "K7QM-42XP", or null when it can't be a code
export const INVITE_MS: number;   // 24 hours
export const RESTORE_MS: number;  // 30 days
export interface HqSummary { id: string; name: string; cover: string; role: Role; deleted?: { until: string; canRestore: boolean } }
export interface HqDetails extends HqSummary {
  members: { id: string; name: string; role: Role; isYou: boolean }[];
  invite: { code: string; expiresAt: string } | null;
}
export interface InviteView { hqId: string; hqName: string; invitedBy: string; members: number; hasCover: boolean }
export interface Me { id: string; displayName: string; suggestedName: string; email: string; hqs: HqSummary[] }
```

- [ ] **Step 1: Failing tests**

```ts
it.each(["rename", "changeCover", "delete", "restore", "makeAdmin"] as const)("%s is for the owner and admins", (a) => {
  expect([can("owner", a), can("admin", a), can("member", a)]).toEqual([true, true, false]);
});
it.each(["takeAdmin", "handOver"] as const)("%s is for the owner only", (a) => {
  expect([can("owner", a), can("admin", a), can("member", a)]).toEqual([true, false, false]);
});
it("an admin removes members, only the owner removes an admin, nobody removes the owner", () => {
  expect(canRemove("admin", "member")).toBe(true);
  expect(canRemove("admin", "admin")).toBe(false);
  expect(canRemove("owner", "admin")).toBe(true);
  expect(canRemove("member", "member")).toBe(false);
  expect(canRemove("owner", "owner")).toBe(false);
});
it.each([["k7qm42xp", "K7QM-42XP"], [" K7QM - 42XP ", "K7QM-42XP"], ["K7QM-42X", null], ["K7QM-42X0", null]])(
  "reads the typed code %j as %j", (typed, code) => expect(tidyInviteCode(typed)).toBe(code));
```

- [ ] **Step 2:** `npx vitest run tests/shared/hq.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the interface above.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 2: One HQ's part of the store

**Files:** Create `lib/records.ts`, `lib/scopedKV.ts` (in `netlify/functions/`). Modify `lib/repo.ts` (use `records.ts`; `makeRepo` options; key kinds), `scripts/lib/mirror.ts` (use `kindOfKey`). Test `tests/server/scopedKV.test.ts`, `tests/server/covers.test.ts`, `tests/server/mirror.test.ts`.

**Interfaces, produces:**

```ts
// records.ts: moved from inside makeRepo, behaviour unchanged. WRITE_ATTEMPTS moves here too.
export function readJson<T>(kv: KV, key: string): Promise<T | null>;
export function writeJson(kv: KV, key: string, value: unknown): Promise<void>;
export function readAll<T>(kv: KV, prefix: string): Promise<T[]>;
export function modify<T>(kv: KV, key: string, change: (cur: T) => T | null): Promise<T | null>;
// scopedKV.ts
export function scopedKV(kv: KV, prefix: string): KV;   // list() returns keys without the prefix
export const hqDataPrefix: (hqId: string) => string;    // `hq-data/${hqId}/`
// repo.ts
export function makeRepo(kv: KV, opts?: { bandCover?: () => Promise<string | undefined> }): Repo;
export function kindOfKey(key: string): "text" | "bytes" | undefined;
export const BAND_PREFIXES: readonly string[];          // songs/ gigs/ tracks/ covers/ audio/
```

`STORED_KEY_KINDS` gains `people/`, `sessions/`, `hqs/`, `invites/` (all text). `kindOfKey` reads `hq-data/<id>/<rest>` as the kind of `<rest>`, and only when `<rest>` is band data. `bandCover` is asked at the moment of the tidy-up, not when the repo is made.

- [ ] **Step 1: Failing tests**

```ts
describe("scopedKV over memoryKV", () => { /* run the shared contract from kvContract.ts on scopedKV(memoryKV(), "hq-data/a/") */ });

it("two HQs never see each other's songs", async () => {
  const kv = memoryKV();
  const a = makeRepo(scopedKV(kv, hqDataPrefix("a"))), b = makeRepo(scopedKV(kv, hqDataPrefix("b")));
  await a.createSong(validSong({ title: "Only in A" }));
  expect(await b.listSongs()).toEqual([]);
  expect((await a.listSongs()).map((s) => s.title)).toEqual(["Only in A"]);
});
it("the tidy-up keeps the band cover photo and still deletes other unused photos", async () => {
  // With fake timers: store photos `band` and `loose`, wait 25 hours, trigger the tidy-up with bandCover: async () => band
  expect(await repo.getCover(band)).not.toBeNull();
  expect(await repo.getCover(loose)).toBeNull();
});
it.each([["hq-data/x/songs/1", "text"], ["hq-data/x/audio/1/0", "bytes"], ["hq-data/x/people/1", undefined], ["people/1", "text"], ["odd/1", undefined]])(
  "kindOfKey(%s) is %s", (key, kind) => expect(kindOfKey(key)).toBe(kind));
```

Use the song builder and the tidy-up trigger already used in `tests/server/repo.test.ts` and `covers.test.ts`.

- [ ] **Step 2:** `npx vitest run tests/server`. Expected: the new tests FAIL, the old ones pass.
- [ ] **Step 3:** Move the four helpers, then implement the rest. `mirror.ts` drops its own `prefixOf` for `kindOfKey`; `byPrefix` counts HQ data under `hq-data/`.
- [ ] **Step 4:** `npx vitest run tests/server`. Expected: PASS, with no existing test changed.
- [ ] **Step 5:** Checkpoint.

### Task 3: People and their logins

**Files:** Create `netlify/functions/lib/people.ts`. Test `tests/server/people.test.ts`.

**Interfaces.** Consumes `records.ts`. Produces:

```ts
export interface LoginProof { id: string; email: string; displayName?: string; suggestedName?: string }
export interface Person { id: string; email: string; displayName: string; suggestedName: string; hqIds: string[] }
export interface Session { personId: string; hash: string; startedAt: number }
export function makePeople(kv: KV, now?: () => number): {
  ensure(proof: LoginProof): Promise<Person>;                 // creates on first login; later logins update only the email
  get(id: string): Promise<Person | null>;
  setDisplayName(id: string, name: unknown): Promise<Person>; // trimmed; 1 to LIMITS.displayName, else ValidationError
  addHq(id: string, hqId: string): Promise<void>;
  dropHq(id: string, hqId: string): Promise<void>;
  startSession(personId: string): Promise<string>;            // the cookie value "<personId>.<token>"
  findSession(cookieValue: string): Promise<Session | null>;
  endSession(s: Session): Promise<void>;
  endAllSessions(personId: string): Promise<void>;
  clearOldSessions(): Promise<void>;                          // older than 400 days
  remove(id: string): Promise<void>;                          // sessions, then the person
};
export type People = ReturnType<typeof makePeople>;
```

The token is 32 random bytes in base64url; only its SHA-256 is stored. `findSession` checks that both halves have the expected shape before building a key from them.

- [ ] **Step 1: Failing tests**

```ts
it("stores no usable token", async () => {
  const cookie = await people.startSession(ID);
  const stored = [...(await kv.list("")), ...(await kv.getAllText("sessions/"))].join();
  expect(stored).not.toContain(cookie.split(".")[1]);
  expect((await people.findSession(cookie))?.personId).toBe(ID);
});
it.each(["", "x", `${ID}.`, `${ID}.wrong`, "../people.x", `${OTHER_ID}.${"a".repeat(43)}`])("refuses the cookie %j", async (c) =>
  expect(await people.findSession(c)).toBeNull());
it("refuses a login older than 400 days", …);            // now() moved on by 401 days → null
it("a storage failure is an error, not 'logged out'", async () => {
  await expect(makePeople(failingKV()).findSession(validCookie)).rejects.toThrow();
});
it("logging in again keeps the chosen display name", …);  // ensure() with another displayName leaves the first
it("ending all logins leaves other people's", …);
```

- [ ] **Step 2:** `npx vitest run tests/server/people.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `makePeople`.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 4: HQs, members and invites

**Files:** Create `netlify/functions/lib/hqs.ts`. Modify `lib/http.ts` (new error). Test `tests/server/hqs.test.ts`.

**Interfaces.** Consumes Tasks 1 to 3. Produces:

```ts
// http.ts; errorResponse turns it into { message, ...extra } with this status
export class HttpError extends Error { constructor(status: number, message: string, extra?: Record<string, unknown>) }
// hqs.ts
export interface HqRecord {
  id: string; name: string; cover: string; createdAt: string; deletedAt?: string;
  members: { id: string; role: Role; joinedAt: string }[];
  invite?: { code: string; by: string; expiresAt: string };   // `by` is a person id; names are read from people
}
export function makeHqs(kv: KV, people: People, now?: () => number): {
  create(by: string, name: unknown): Promise<HqRecord>;
  open(id: string, personId: string): Promise<{ hq: HqRecord; role: Role }>;
  listFor(person: Person): Promise<HqSummary[]>;
  details(id: string, personId: string): Promise<HqDetails>;
  rename(id: string, by: string, name: unknown): Promise<HqRecord>;
  setCover(id: string, by: string, coverId: string): Promise<HqRecord>;   // "" removes it
  newInvite(id: string, by: string): Promise<HqRecord>;
  cancelInvite(id: string, by: string): Promise<HqRecord>;
  findInvite(typed: string): Promise<InviteView & { cover: string }>;
  join(typed: string, personId: string): Promise<HqRecord>;
  setRole(id: string, by: string, target: string, role: "admin" | "member"): Promise<HqRecord>;
  handOver(id: string, by: string, target: string): Promise<HqRecord>;
  removeMember(id: string, by: string, target: string): Promise<HqRecord>;
  leave(id: string, personId: string): Promise<void>;
  leaveAll(person: Person): Promise<void>;   // for deleting an account; HttpError 409 while they own an HQ that isn't deleted
  remove(id: string, by: string, typedName: unknown): Promise<HqRecord>;
  restore(id: string, by: string): Promise<HqRecord>;
  clearDeleted(): Promise<number>;   // HQs past 30 days, with all their data and invites; also ended invites
};
```

Errors, as `HttpError`:

| When | Status and extra |
|---|---|
| Not a member, or no such HQ (same answer, so ids can't be probed) | 403 `{ code: "not-member" }` |
| The HQ is deleted, asked by a member | 410 `{ code: "deleted", name, until, canRestore }` |
| The role doesn't allow it | 403 `{ code: "role" }` |
| Unknown, ended or replaced invite, or a deleted HQ's | 410 `{ code: "invite-ended" }` |

Every change re-checks role and membership **inside** `modify`, on the record as it is then. A join adds to the person's `hqIds` first and the HQ last; leaving and removal do the HQ first. `listFor` leaves out ids whose HQ doesn't list the person. Joining twice changes nothing.

- [ ] **Step 1: Failing tests.** One test per line, each checking the stored record or the exact error:

```ts
// invites
"a code works for several people until 24 hours have passed"        // second join OK at 23 h 59 min; at 24 h → invite-ended
"making a new invite ends the old one", "cancelling ends it", "removing a member ends it", "leaving keeps it"
"joining twice keeps one membership and its role"
"an invite cancelled while someone is joining refuses them"         // cancel between their read and write, through a KV wrapper
// roles
"two admins changing different members at once both land"
"an admin demoted meanwhile can't finish removing someone"
"handing over makes the old owner an admin and leaves one owner"
"the owner can't leave", "leaveAll refuses an owner before changing anything, and takes an owner out of an HQ that is already deleted"
"a member can't rename, delete or change the photo", "an admin can't take admin away"
// deleting
"deleting needs the HQ's exact name"                                // wrong name → ValidationError, still open
"a member of a deleted HQ gets 410 with canRestore false, an admin true"
"after 30 days the HQ, its songs, recordings, photos and invites are gone, and another HQ is untouched"
"an admin who brings back an HQ whose owner is gone becomes its owner"
"a stranger and a made-up id get the same answer"
```

- [ ] **Step 2:** `npx vitest run tests/server/hqs.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `makeHqs`. `clearDeleted` deletes the data first and the HQ record last, so a run cut short is finished by the next one.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 5: The checks in front of everything

**Files:** Create `netlify/functions/lib/access.ts`. Modify `lib/http.ts` (`routeParts`), `songs.ts`, `gigs.ts`, `tracks.ts`, `covers.ts`, `import.ts`, `playlist.ts`, `video.ts`, `vercel.json`. Test `tests/server/access.test.ts`; rework `functionStorage.test.ts`, `vercelRouting.test.ts`.

**Interfaces, produces:**

```ts
export type Handler = (req: Request) => Promise<Response>;
export interface Site { kv: KV; people: People; hqs: Hqs; logins: Logins }     // Logins: Task 6; until then a one-line empty interface
export function siteOver(kv: KV, logins: Logins, now?: () => number): Site;    // tests use this with memoryKV()
export function liveSite(): Site;                                              // storeKV() and supabaseLogins()
export const LOGIN_COOKIE = "stereo-set-login";
export function loginCookie(value: string, req: Request): string;              // "" clears it
export function requireLogin(site: Site, req: Request): Promise<{ person: Person; session: Session }>;
export function loggedIn(handler: Handler, site?: () => Site): Handler;
export function inHq(make: (repo: Repo) => Handler, site?: () => Site): Handler;
```

- `requireLogin` throws `HttpError(401, "Log in to see this.", { code: "login" })` with no valid login. For anything but GET it first refuses, with 403 `{ code: "origin" }`, an `Origin` header whose host is neither the request's own nor its `X-Forwarded-Host`.
- `inHq` reads the login and the HQ at the same time, then calls `make(makeRepo(scopedKV(kv, hqDataPrefix(id)), { bandCover }))`.
- `routeParts` skips four segments for `/api/hq/<id>/(songs|gigs|tracks|covers)`, otherwise two, so the existing handlers don't change.
- Cookie: `HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000`, plus `Secure` unless the host is `localhost`.
- `covers.ts` and `tracks.ts` send `Cache-Control: private, max-age=86400` instead of a year. The service worker keeps its own copies.

`vercel.json` rewrites, in this order (Netlify gets the same through each `config.path`):

```json
{ "source": "/api/hq/([^/]+)/(songs|gigs|tracks|covers)(.*)", "destination": "/api/$2" },
{ "source": "/api/(auth|hq|invites|video)/(.*)", "destination": "/api/$1" },
{ "source": "/((?!api/).*)", "destination": "/index.html" }
```

- [ ] **Step 1: Failing tests**

```ts
const PATHS = ["songs", "songs/x", "gigs", "gigs/x", "tracks", "tracks/x/audio", "covers/x"];
it.each(PATHS)("%s: 401 logged out, 403 for a stranger, 410 when deleted", …);   // through each function's real handler
it("the old addresses no longer answer", …);                                     // no function's config.path matches /api/songs or /api/tracks/x/audio
it("a change sent from another site is refused, a same-site one isn't", …);
it("a storage failure while checking the login is a 500, never a 401", …);
it("import, playlist and video need a login", …);
```

`functionStorage.test.ts` becomes: every file in `netlify/functions/` except `auth.ts`, `me.ts`, `hq.ts` and `invites.ts` has `export default inHq(` or `export default loggedIn(`, and none names a backend directly. In `vercelRouting.test.ts`, `rewritten` replaces `$1` and `$2`, with cases for `/api/hq/ID/tracks/T/parts/2` → `/api/tracks`, `/api/hq/ID/members/P` → `/api/hq`, `/api/invites/K7QM-42XP/join` → `/api/invites`, `/join/K7QM-42XP` → `/index.html`.

- [ ] **Step 2:** `npx vitest run tests/server`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. `makeSongsHandler(repo)` and the others keep their signatures, so their existing tests stay as they are.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 6: Logging in, signing up, emails and Google

**Files:** Create `lib/logins.ts`, `netlify/functions/auth.ts`, `api/auth.ts`, `tests/server/fakeLogins.ts`. Test `tests/server/auth.test.ts`, `tests/server/logins.test.ts`.

**Interfaces, produces:**

```ts
export type LoginProblem = "wrong" | "unconfirmed" | "too-many" | "link-ended" | "password" | "email";
export class LoginError extends Error { constructor(readonly problem: LoginProblem) }
export interface Visitor { ip: string; origin: string }        // origin of the page, for email links
export interface Logins {
  signUp(v: Visitor, p: { email: string; password: string; displayName: string; join?: string }): Promise<void>;
  logIn(v: Visitor, email: string, password: string): Promise<LoginProof>;
  resend(v: Visitor, email: string, join?: string): Promise<void>;
  confirm(v: Visitor, tokenHash: string, password: string): Promise<LoginProof>;
  sendReset(v: Visitor, email: string): Promise<void>;
  resetPassword(v: Visitor, tokenHash: string, password: string): Promise<LoginProof>;
  googleStart(v: Visitor): Promise<{ url: string; verifier: string }>;
  googleFinish(v: Visitor, code: string, verifier: string): Promise<LoginProof>;
  remove(personId: string): Promise<void>;
}
export function supabaseLogins(env?: Env, fetchFn?: typeof fetch): Logins;
export function makeAuthHandler(site: () => Site): Handler;
```

| Address | Body | Success |
|---|---|---|
| `POST /api/auth/signup` | email, password, displayName, join? | 202 |
| `POST /api/auth/login` | email, password | 204 + cookie |
| `POST /api/auth/confirm` | tokenHash, password | 204 + cookie. The password typed here becomes the account's: Supabase keeps the first one an address was signed up with, which may be a stranger's |
| `POST /api/auth/resend`, `forgot` | email (join? for resend) | 202, the same whether or not the address has an account |
| `POST /api/auth/reset` | tokenHash, password | 204 + cookie; every other login of that person ends |
| `POST /api/auth/logout` | none | 204, cookie cleared, `Clear-Site-Data: "cache"` |
| `GET /api/auth/google?join=` | none | 302 to Google + a 10-minute `HttpOnly` cookie holding verifier and join code |
| `GET /api/auth/callback?code=` | none | 302 to `/` or `/join/<code>` + cookie; on any failure 302 to `/?login=google-failed` |

`LoginError` answers 400 `{ code, message }`, except `too-many`, which is 429. A wrong password is **not** a 401: a 401 means "this phone is logged out" and wipes saved songs. Messages: `wrong` "That email and password don't match. Try again."; `unconfirmed` "Check your email first. We sent you a link."; `too-many` "Too many tries. Wait a few minutes and try again."; `link-ended` "This link has ended. Ask for a new one."; `password` "Use 8 to 72 characters."; `email` "That doesn't look like an email address."

Supabase details that the tests can't settle:

- A new client for every call, with `persistSession: false`, `autoRefreshToken: false`, `flowType: "pkce"` and headers `Sb-Forwarded-For: <ip>`. The ip is the first entry of `x-forwarded-for`.
- PKCE applies to Google only. Email links use `verifyOtp({ token_hash, type })`, with type `email` for confirming and `recovery` for a new password, so a link opened in another browser works.
- The verifier comes from a small in-memory `auth.storage` given to that client.
- Email links return to `<origin>/confirm?from=email[&join=CODE]` and `<origin>/new-password?from=email`. The query is always there because the templates add `&token_hash=…`.
- `resetPassword` checks the length first, then `verifyOtp`, then `auth.admin.updateUserById`. After any call that opened a Supabase session: `signOut({ scope: "local" })`, ignoring failure.
- Display name goes in `options.data.display_name`; Google's name becomes `suggestedName`.

- [ ] **Step 1: Failing tests** (`auth.test.ts` with `fakeLogins`, `logins.test.ts` with a fake `fetch`)

```ts
"signing up, confirming and logging in gives a cookie that opens /api/me's login check"
"the invite code survives sign-up"                       // fakeLogins receives join; the confirm link holds it
"forgot answers the same for a known and an unknown address"
"a new password ends the other phones' logins and keeps this one"
"a password of 7 or 73 characters is refused before the link is used"
"a wrong password is a 400 with code wrong, not a 401"
"logging out twice is still a 204"
"a join value that isn't a code is dropped"              // no open redirect from callback: join=//evil.example → "/"
"Google coming back without our cookie goes to /?login=google-failed"
"every Supabase call carries the visitor's address"      // logins.test.ts: Sb-Forwarded-For on each request
"no email address or token is ever logged"               // console spies across all failures
```

- [ ] **Step 2:** `npx vitest run tests/server/auth.test.ts tests/server/logins.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. `liveSite()` now uses `supabaseLogins()`, which throws when `SUPABASE_URL` or `SUPABASE_SECRET_KEY` is missing, whatever `STORAGE_BACKEND` says.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 7: Endpoints for people, HQs and invites

**Files:** Create `netlify/functions/{me,hq,invites}.ts` and `api/` twins. Modify `vercel.json` (cron), `.env.example` (`CRON_SECRET=`). Test `tests/server/hqApi.test.ts`.

**Interfaces, produces:** `makeMeHandler(site)`, `makeHqHandler(site, cronSecret: string | undefined)`, `makeInvitesHandler(site)`, each taking `() => Site`.

| Address | Does |
|---|---|
| `GET /api/me` | `Me`. Also renews a login over 30 days old: same cookie value, set again for 400 days, with its start date moved to now |
| `PUT /api/me` | `{ displayName }` → `Me` |
| `DELETE /api/me` | 409 `{ code: "owner", hqs: [{ id, name }] }` while they own an HQ that isn't deleted; else `leaveAll`, deletes the login, then the person; clears the cookie |
| `POST /api/hq` | `{ name }` → 201 `HqDetails` |
| `GET`, `PUT`, `DELETE /api/hq/:id` | details; `{ name }` and/or `{ cover }`; `{ name }` typed to confirm. A `cover` must exist in that HQ; the replaced photo is deleted |
| `POST /api/hq/:id/restore`, `/leave`, `/owner` | the last takes `{ personId }` |
| `POST`, `DELETE /api/hq/:id/invite` | new invite, cancel |
| `PUT`, `DELETE /api/hq/:id/members/:personId` | `{ role }`; remove |
| `GET /api/hq/clean-up` | needs `Authorization: Bearer <CRON_SECRET>`, else 404. Runs `clearDeleted` and `clearOldSessions` |
| `GET /api/invites/:code` | `InviteView`, no login needed |
| `GET /api/invites/:code/photo` | the band cover photo, no login needed, while the invite works |
| `POST /api/invites/:code/join` | needs a login → `HqDetails` |

Cron: `"crons": [{ "path": "/api/hq/clean-up", "schedule": "0 19 * * *" }]` (3 AM in the Philippines).

- [ ] **Step 1: Failing tests**

```ts
"no answer but the person's own /api/me holds an email address"   // two members; scan every response body in this file
"a login over 30 days old is renewed, and two requests at once both work"
"renewing never brings back a login that was just ended"
"deleting an account that owns an HQ is refused and changes nothing"
"deleting an account keeps its songs in the band and removes it from the members"
"a failed login deletion can be tried again"                      // logins.remove throws once; the person is still logged in
"clean-up is a 404 without the secret, and when no secret is set"
"an ended invite shows neither its HQ's name nor its photo"
"setting a cover from another HQ is refused"
"every row of the role table in the spec, through the addresses"  // it.each over role × action × status
```

- [ ] **Step 2:** `npx vitest run tests/server/hqApi.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the three handlers.
- [ ] **Step 4:** `npx vitest run tests/server`. Expected: PASS, including `vercelRouting`.
- [ ] **Step 5:** Checkpoint.

---

# Stage 2: the app

### Task 8: Saved copies per HQ in the service worker

**Files:** Modify `src/sw/strategy.ts`, `src/sw/sw.ts`. Test `tests/sw/*.test.ts` (addresses move to `/api/hq/h1/…`), new `tests/sw/forget.test.ts`.

**Interfaces, produces:** in `strategy.ts`

```ts
/** What an answer means for the saved copies: all of them, one HQ's (its "/api/hq/<id>/" prefix), or none. */
export function copiesToForget(method: string, path: string, status: number, code: string | undefined): "all" | string | null;
export function forgetCopies(which: "all" | string, api: CacheLike, audio: AudioCacheLike): Promise<void>;
```

- `"all"`: `POST /api/auth/logout` that succeeded, or a 401 with code `login`.
- One HQ: 403 `not-member` or 410 `deleted` from `/api/hq/<id>…`.
- Cache names become `-v2`; the existing activate step then deletes `-v1`. The app's own files are kept on "all".
- `/api/me`, `/api/auth/…`, `/api/invites/…` and `/api/hq/<id>` itself are never saved.
- `forgetCopies` marks reads already under way as overtaken, through the existing `reads` set.
- `othersStaleAfter` and `songsIn` work within the changed address's own HQ prefix.

- [ ] **Step 1: Failing tests**

```ts
"being removed from h1 deletes h1's songs and recordings and keeps h2's"
"a read that finishes after logging out isn't saved"
"a read of h1 that finishes after removal from h1 isn't saved, one of h2 is"
it.each([500, 502, 503])("a %s never forgets anything", …);
"no signal never forgets anything"
"a wrong password (400) forgets nothing"
"a song changed in h1 leaves h2's saved list alone"
```

- [ ] **Step 2:** `npx vitest run tests/sw`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. `sw.ts` still imports only `./strategy`.
- [ ] **Step 4:** `npx vitest run tests/sw && npm run build`. Expected: PASS; `dist/sw.js` has no `import`.
- [ ] **Step 5:** Checkpoint.

### Task 9: The app's addresses

**Files:** Create `src/app/hq.ts`. Modify `src/app/{api,upload,cover,offline}.ts`. Test `tests/app/hq.test.ts`, existing `api`, `upload`, `offline` tests, `tests/sw/changes.test.ts`.

**Interfaces, produces:**

```ts
// hq.ts. The id is read from localStorage ("stereo-set:hq") once, when the page loads.
export function currentHqId(): string | null;
export function hqAddress(path: string): string;          // "/songs" → "/api/hq/<id>/songs"; throws when no HQ is open
export function goToHq(id: string, to?: string): void;    // remembers it, then location.assign(to ?? "/")
export function forgetHq(): void;
// api.ts
export class ApiError { /* as now, plus */ code?: string; details?: Record<string, unknown> }
export function onAccessLost(fn: (lost: AccessLost) => void): () => void;
export type AccessLost = { why: "login" } | { why: "not-member"; hqId: string } | { why: "deleted"; hqId: string; until: string; canRestore: boolean };
api.me, api.saveMe, api.deleteMe, api.auth.*, api.hq.*, api.invites.*     // one method per address in Tasks 6 and 7
```

- [ ] **Step 1: Failing tests**

```ts
it("a tab keeps its HQ when another tab switches", () => {
  // loaded with h1; then localStorage says h2, as another tab would leave it
  localStorage.setItem("stereo-set:hq", "h2");
  expect(hqAddress("/songs")).toBe("/api/hq/h1/songs");
});
it("no file in src/ outside hq.ts builds a band data address itself", …);   // scan for /api/(songs|gigs|tracks|covers)
it.each([[401, "login"], [403, "not-member"], [410, "deleted"]])("a %s %s tells the app access is lost", …);
it("a 403 for a role doesn't", …);
```

- [ ] **Step 2:** `npx vitest run tests/app tests/sw/changes.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. Set an open HQ in `tests/app/setup.ts` so existing page tests keep working.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 10: Who is logged in, and whose notes show

**Files:** Create `src/app/me.ts`, `src/app/stageNotesOwner.ts`, `src/app/components/AccessBar.tsx`. Modify `src/app/App.tsx`, `src/app/moveDevice.ts`. Test `tests/app/me.test.tsx`, `tests/app/stageNotesOwner.test.ts`, `tests/app/moveDevice.test.ts`.

**Interfaces, produces:**

```ts
// me.ts. The last answer is kept in "stereo-set:me", so the app opens with no signal.
export type MeState = { is: "loading" } | { is: "out" } | { is: "unreachable" } | { is: "in"; me: Me };
export function useMe(): { state: MeState; reload(): Promise<void> };
export function setPerson(me: Me | null): void;              // the only place that changes who this phone belongs to
export function logOut(): Promise<boolean>;                  // false when it couldn't reach the site: nothing changed
// stageNotesOwner.ts
export function hideStageNotes(personId: string, storage: Storage): void;  // stereo-set:stage-notes:* → stereo-set:kept:<personId>:*
export function showStageNotes(personId: string, storage: Storage): void;  // and back; a song with notes in both keeps both, once per note id
```

- With a kept `me`, the app draws at once and checks in the background. `unreachable` appears only when there is no kept `me`: "Can't reach the site. Check your signal and try again."
- `setPerson` hides the previous person's notes and shows the new one's when the person changes. A phone that has notes but never had a login gives them to the first person to log in.
- After `onAccessLost`, `AccessBar` shows "You've been logged out." or "You're no longer in {HQ}." or "{HQ} was deleted.", with a "Continue" button. The page stays. "Continue", or the next move to another page, opens the matching screen. Unsaved text keeps its existing warning.
- `receiveMove` ignores `stereo-set:me` and `stereo-set:hq`.

- [ ] **Step 1: Failing tests**

```ts
"no signal with a kept person opens the app as them"
"a 500 from /api/me keeps the person logged in"
"a 401 logs out and hides their notes"
"logging out without signal changes nothing and says so"          // "You need a connection to log out."
"A's notes are hidden from B and come back for A"
"notes from before logins existed go to the first person only"
"a storage error half-way through hiding loses no note"           // setItem throws on the 2nd key: every note is under one key or the other
"losing access on the stage screen keeps the lyrics up until Continue"
"a move link can't set who is logged in"
```

- [ ] **Step 2:** `npx vitest run tests/app`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. In hiding and showing, write the new key before removing the old one.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 11: Which page opens

**Files:** Modify `src/app/App.tsx`, `src/app/pages/{GigPage,SongPage}.tsx`. Create `src/app/findInHqs.ts`. Test `tests/app/App.test.tsx`, `tests/app/findInHqs.test.ts`.

**Interfaces, produces:** `findInHqs(kind: "gigs" | "songs", id: string, me: Me, current: string): Promise<string | null>` (the id of another of the person's HQs that has it).

| Who | Sees |
|---|---|
| Logged out | `/`: Welcome. `/tools`: Tools. `/join/:code`, `/confirm`, `/new-password`, `/forgot`: those pages. Anything else: Welcome, and the same address again after logging in |
| Logged in, `displayName` empty | the name page first, whatever the address |
| Logged in, no HQ | `/`: "Where's your band?". `/hq/new`, `/join`, `/join/:code`, `/account`, `/tools` |
| Logged in, HQ open | everything as today, plus `/hq` and the four above |
| The remembered HQ is gone from `me.hqs` | the "You're no longer in {HQ}" screen; its "Go to another HQ" shows only when there is one |

- [ ] **Step 1: Failing tests:** one per table row, and:

```ts
"a gig link from my other HQ switches there"          // goToHq("h2", "/gigs/g1")
"a gig in none of my HQs says it wasn't found, as today"
"a gig page opened with no signal doesn't search other HQs"
"with one HQ and nothing remembered, that HQ opens"   // a new phone
```

- [ ] **Step 2:** `npx vitest run tests/app/App.test.tsx tests/app/findInHqs.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement, with one-line page components for the screens of Tasks 12 to 14. Logging in and switching HQ load the page anew.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 12: Login screens

**Files:** Create `src/app/pages/{WelcomePage,EmailLinkPage,NamePage}.tsx` (`WelcomePage` holds log in, sign up, forgot password and "Check your email"; `EmailLinkPage` holds `/confirm` and `/new-password`). Modify `ToolsPage.tsx`, `styles.css`. Test `tests/app/WelcomePage.test.tsx`, `tests/app/EmailLinkPage.test.tsx`.

- [ ] **Step 1: Failing tests**

```ts
"a wrong password keeps the email and password typed and shows the message"
"logging in before confirming shows Check your email with Send it again"
"signing up from an invite says You're joining Stereobloc HQ and sends its code"
"opening an email link uses nothing until the button is pressed"        // no request on render
"an ended link offers a new one"
"a password under 8 characters is refused before sending"
"password boxes have the right autocomplete"                            // current-password, new-password, username
"/?login=google-failed says Google login didn't work. Try again, or use your email."
"Tools logged out shows Log in and Sign up"
"without signal: You need a connection to log in."
```

- [ ] **Step 2:** `npx vitest run tests/app/WelcomePage.test.tsx tests/app/EmailLinkPage.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Build the screens from prototype A. Add to "Check your email": "Already have an account? Log in", because Supabase sends nothing to an address that has one. `/confirm` asks for a password, with the line "Type the password you want to use." and the button "Finish signing up": the password typed there becomes the account's, because someone else may have signed up with that address first.
- [ ] **Step 4:** Run again, plus `npx vitest run tests/shared/glossary.test.ts`. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 13: Band photo, top bar, creating and joining

**Files:** Create `src/app/components/{HqPhoto,TopBar}.tsx`, `src/app/pages/{NoHqPage,CreateHqPage,JoinPage}.tsx`. Modify `GigCover.tsx`, `GigPage.tsx`, `GigsPage.tsx`, `cover.ts`, `styles.css`. Test `tests/app/{HqPhoto,TopBar,CreateHqPage,JoinPage,GigCover}.test.tsx`.

**Interfaces, produces:** `<HqPhoto hq={{ name, cover }} shape="square" | "banner" src?={string} />` (`src` is for the invite photo address); `<TopBar />`. `GigCover` shows the gig's photo, else the band cover photo, else the letter tile, also when a photo fails to load.

The banner shows the whole photo with no JavaScript measuring:

```css
.hq-banner { position: relative; overflow: hidden; isolation: isolate; }
.hq-banner::before { content: ""; position: absolute; inset: -30px; z-index: -1; background: inherit; background-size: cover; filter: blur(18px) brightness(.7); }
.hq-banner::after { content: ""; position: absolute; inset: 0; background: inherit; background-size: contain; background-repeat: no-repeat; background-color: transparent; }
```

- [ ] **Step 1: Failing tests**

```ts
"a gig with no photo shows the band cover photo, and one with a photo its own"
"a gig in an HQ without a photo shows its first letter"        // also for names starting with an emoji or a small letter
"the switcher lists every HQ with its role and marks the open one"
"a photo that fails to upload still leaves the new HQ, and says so"
"a typed code in small letters without the dash opens the invite page"
"joining opens that HQ", "an ended invite says This invite has ended"
"someone already in the HQ is taken straight into it"
"the invite page tells people inside Messenger or Facebook to open Chrome or Safari"
```

- [ ] **Step 2:** `npx vitest run tests/app`. Expected: the new tests FAIL.
- [ ] **Step 3:** Build from prototype A. Create the HQ, then upload the photo to it, then set it. The new code needs the new HQ's address, so `api.uploadCover` takes an optional HQ id.
- [ ] **Step 4:** Run again, with the glossary test. Expected: PASS.
- [ ] **Step 5:** Checkpoint.

### Task 14: HQ page and Account page

**Files:** Create `src/app/pages/{HqPage,AccountPage}.tsx`. Modify `styles.css`, `GLOSSARY.md`. Test `tests/app/{HqPage,AccountPage}.test.tsx`.

- [ ] **Step 1: Failing tests**

```ts
"a member sees no Rename, Delete, photo or Manage buttons"     // and an admin sees no Hand over or Take admin away
"an ended invite shows Create an invite, not the old code"
"Copy link copies the full address; when copying is blocked the link is shown to copy by hand"
"making a new invite asks first only when one still works"
"Delete HQ stays off until the exact name is typed"
"a refused change shows the reason and the HQ as it is now"    // 403 role: demoted meanwhile
"handing over with nobody else says Nobody else is in this HQ yet"
"an owner deleting their account is sent to the HQ they own"
"Change password sends the email and says to check it"
"offline, the HQ page says it needs a connection"
```

- [ ] **Step 2:** `npx vitest run tests/app/HqPage.test.tsx tests/app/AccountPage.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Build from prototype A, showing buttons through `can` and `canRemove`. Write the photo tip as "Any shape works. The whole photo shows." In `GLOSSARY.md`: "Admin" also removes members, and only the owner takes admin away; "Gig cover photo": a gig without one shows the band cover photo.
- [ ] **Step 4:** Extend `tests/browser/server.ts` with a made-up person and HQ, and add the welcome, HQ and account pages, the open switcher and a long HQ name to `nothingCovered.test.ts`. Run `npm test`, `npm run build`, `npm run check:covered`. Expected: all PASS.
- [ ] **Step 5:** Look at every new screen in phone and desktop size, light and dark, beside the prototype. Checkpoint.

---

# Stage 3: data, settings and launch

### Task 15: Backup, data move and the "we've moved" page

**Files:** Create `scripts/lib/folderKV.ts`, `scripts/backup-store.ts`, `scripts/lib/moveIntoHq.ts`, `scripts/move-into-hq.ts`, `src/app/pages/MovedPage.tsx`. Modify `src/app/main.tsx`; replace `NewAddressNotice.tsx` and its test. Modify `README.md`, `CLAUDE.md`, `CHANGELOG.md`; create `docs/adr/0005-our-own-login-cookie.md`, `docs/adr/0006-each-hq-has-its-own-part-of-the-store.md`. Test `tests/server/moveIntoHq.test.ts`, `tests/server/folderKV.test.ts`, `tests/app/MovedPage.test.tsx`.

**Interfaces, produces:**

```ts
export function folderKV(dir: string): KV;    // passes kvContract.ts; one file per key
export function moveIntoHq(kv: KV, hqId: string, opts: { dryRun: boolean; log?: (line: string) => void }): Promise<MirrorReport>;
```

`backup-store --namespace <ns> --to <new empty folder>`; `move-into-hq --namespace <ns> --hq <id> [--dry-run]`. Both reuse `mirrorStore`, which compares every item after copying. `move-into-hq` reads only `BAND_PREFIXES` and never deletes.

- [ ] **Step 1: Failing tests**

```ts
"copies every song, gig, recording, photo and audio part, with the same ids"
"leaves the originals, people and logins untouched"
"a dry run writes nothing"
"refuses an HQ that doesn't exist or is deleted"
"refuses when the HQ holds anything that isn't in the original data"
"refuses when a song in the HQ was edited since an earlier run"     // it would be overwritten
"a run cut short can be run again to the end"
"backup refuses a folder that isn't empty"
"the moved page shows only the message and the button, whatever the address"
"the moved page's button carries this phone's notes and settings"
"the moved page takes the old saved copies and service worker off the phone"
```

- [ ] **Step 2:** Run the three test files. Expected: FAIL.
- [ ] **Step 3:** Implement. With `VITE_NEW_ADDRESS` set, `main.tsx` draws `MovedPage` instead of `App` and registers no service worker.
- [ ] **Step 4:** Update the docs: README's "no login" lines; CLAUDE.md's architecture, addresses, "no auth by design" line, Netlify's new role and the rule "a new data function goes through `inHq`". Run `npm test` and `npm run build`. Expected: PASS.
- [ ] **Step 5:** Try the whole move on `dev` with made-up data: dry run, real run, open the HQ, compare counts. Checkpoint.

### Task 16: Settings (the user, with the agent beside them)

Nothing here changes what the band sees today. The agent gives each value and never asks for a secret.

- [ ] **16.1 Gmail.** The user makes a new Gmail account for the site, turns on 2-step verification and makes an app password (https://supabase.com/docs/guides/troubleshooting/using-google-smtp-with-supabase-custom-smtp-ZZzU4Y).
- [ ] **16.2 Supabase, project `stereo-set-list`.** Authentication settings:
  - SMTP: `smtp.gmail.com`, port 465, the Gmail address, the app password, sender name "Stereo Set".
  - Email on, "Confirm email" on, minimum password length 8.
  - Rate Limits: "Enable IP address forwarding" on.
  - Site URL `https://stereo-set-list.vercel.app`. Redirect addresses: `https://stereo-set-list.vercel.app/**`, `https://*-kla14.vercel.app/**` (check the team's real address ending first), `http://localhost:8888/**`.
  - Templates. Confirm: subject "Finish signing up to Stereo Set", link `{{ .RedirectTo }}&token_hash={{ .TokenHash }}`. Reset: subject "Choose a new Stereo Set password", the same link form.
- [ ] **16.3 Prove the email.** Run the site locally and sign up with an address outside the Supabase team. Expected: the email arrives within 2 minutes, from the new Gmail, and its button finishes the sign-up. Do the same for a forgotten password. If Gmail refuses: **stop**, tell the user, and agree on another sender before launch.
- [ ] **16.4 Google.** In Google Cloud the user makes a project, an "External" consent screen with only email and profile, sets it to "In production", and makes a Web client with callback `https://nlbagdhhyuzedyedtoam.supabase.co/auth/v1/callback`. They paste its id and secret into Supabase. Expected: "Continue with Google" works locally with an account that isn't theirs in Google Cloud.
- [ ] **16.5 Vercel.** The user adds `CRON_SECRET` (a long random value) to Production.

### Task 17: Preview test

- [ ] **17.1** Check in Vercel's own pages that 11 functions and one daily cron fit the free plan. If not, merge `me` into `auth` (functions) or run the clean-up when an HQ list is read (cron), and tell the user.
- [ ] **17.2** With the user's go-ahead, push the branch and open a PR. Its preview uses namespace `dev`.
- [ ] **17.3** On the preview, with made-up data: `/api/hq/<id>/tracks/<id>/audio` plays and seeks (proves the rewrites); sign up, confirm and log in with email and with Google; create an HQ with a square photo; invite.
- [ ] **17.4** On two real phones, one iPhone and one Android: join by link and by code; open the invite from Messenger; go offline and open a saved song; remove one phone's person and see its songs go; log out and in and see stage notes return.
- [ ] **17.5** Run `/security-review` and a code review on the branch. Fix what is real, after reproducing it. Run the three final checks and show the output.

### Task 18: Launch day (each step needs the user's yes)

The site is empty for the band from step 18.3 until 18.5 is done. Tell them beforehand not to edit anything that day.

- [ ] **18.1 Backup.** `backup-store --namespace prod --to <folder outside the repo>`. Expected: 0 mismatches, and the counts of songs, gigs, recordings and photos match the live site.
- [ ] **18.2 New key.** The user makes a new Supabase secret key and puts it in Vercel (Production and Preview) and in the local `.env`. The old key still works.
- [ ] **18.3 Go live.** Merge. Expected: the live site shows the welcome page and `/api/songs` no longer answers.
- [ ] **18.4 Close the old doors.** The user deletes the **old** secret key. Expected: the live site still works, and an older Vercel deployment and the Netlify site can no longer read any data. From here no version can change the original data.
- [ ] **18.5 Move the data.** The user signs up, creates Stereobloc HQ without a band cover photo, adds nothing to it until the move is done (either would stop the move), and gives the agent its id. Dry run, show the counts, then the real run. Expected: 0 mismatches. The user opens a gig, plays a recording, opens a song on their phone, and invites the band.
- [ ] **18.6 Old address.** The user turns Netlify's builds on for one deploy of `main`, removes the Supabase settings there, and turns builds off again. Expected: any address there shows "Stereo Set has a new address". The user then deletes the older Netlify deploys, because those from before 2026-12-19 read Netlify's own storage. Check that old Vercel deployment links show no data.
- [ ] **18.7 Next day.** Check that the clean-up ran (Vercel's cron log) and that no errors show. Update `CHANGELOG.md` and the project notes.

**The way back.** The original data stays where it was until the user says it can go.

- Before 18.4: Vercel's rollback to the previous deployment brings the old site back in about a minute.
- After 18.4: that deployment holds the deleted key. Revert the merge and let Vercel build again; it uses the new key and the original data. Anything added in HQs since then stays stored but doesn't show on the old version.
