// Caching rules for the service worker, kept free of worker globals so they can be tested in Node.

export const SHELL_CACHE = "stereo-set-shell-v1";
export const API_CACHE = "stereo-set-api-v1";
/** Pieces of streamed mp3s, so playing a song again doesn't fetch it again. */
export const AUDIO_CACHE = "stereo-set-audio-v1";
/**
 * The size of each stored piece of an mp3, as the server cuts its answers. A copy of CHUNK_SIZE in
 * src/shared/types.ts: this file can't import it (sw.js must stay one file), so a test pins the two.
 */
export const AUDIO_PART_SIZE = 3_145_728;
/** How many songs' audio the phone keeps; saving another drops the one saved longest ago. */
export const MAX_SAVED_TRACKS = 20;
/** How long to wait on a weak signal before showing the saved copy. */
export const NETWORK_TIMEOUT_MS = 4000;
/** Every page of the app is the same index.html, stored under this key. */
export const SHELL_KEY = "/index.html";
/** A request with this header waits for the server instead of falling back after a timeout. */
export const FRESH_HEADER = "X-Fresh";
/** Marks a saved copy from before a change on this phone: shown only when the server can't be reached at all. */
export const OUTDATED_HEADER = "X-Outdated";

export interface CacheLike {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

export type Route = "asset" | "api" | "audio" | "cover" | "logo" | "mutate" | "navigate" | "pass";

/** The band's logo in the top bar, and in place of a gig cover photo that can't load. */
const LOGOS = ["/logo-64.png", "/logo-192.png"];

const CACHED_API = /^\/api\/(songs|gigs)(\/[^/]+)?$/;

/** A gig cover photo. Its id changes whenever the photo does, so a saved copy never goes out of date. */
const COVER = /^\/api\/covers\/[^/]+$/;

/** A track's streamed mp3. */
const TRACK_AUDIO = /^\/api\/tracks\/[^/]+\/audio$/;

/** Changes to a recording: they also change its song page and the song list. */
const TRACK_CHANGE = /^\/api\/tracks\/[^/]+(\/(song|parts\/\d+))?$/;

export function routeFor(method: string, url: URL, isNavigation: boolean, origin: string): Route {
  if (url.origin !== origin) return "pass";
  // Songs and gigs are cached: tracks are large mp3s, and import goes to another site.
  // Changing a track still counts as a mutation, so the saved songs it touches are marked outdated.
  const cachedApi = CACHED_API.test(url.pathname);
  if (method !== "GET") return cachedApi || TRACK_CHANGE.test(url.pathname) ? "mutate" : "pass";
  if (url.pathname.startsWith("/assets/")) return "asset";
  if (LOGOS.includes(url.pathname)) return "logo";
  if (COVER.test(url.pathname)) return "cover";
  if (TRACK_AUDIO.test(url.pathname)) return "audio";
  if (cachedApi) return "api";
  // Other /api/ paths opened in a tab (an mp3 part, say) are not the app page.
  return isNavigation && !url.pathname.startsWith("/api/") ? "navigate" : "pass";
}

/** A song, gig or list on its way from the server, and what a change has done to it since it was asked for. */
interface Read {
  key: string;
  overtaken?: "changed" | "deleted";
}

/**
 * The reads on their way, so a change can tell them their answer is from before it. Kept in memory only: a worker that is
 * stopped takes its reads with it, and a new version takes over only once this one has none left (`background` in readApi).
 */
const reads = new Set<Read>();

let lastTurn: Promise<unknown> = Promise.resolve();

/** Runs `work` once the work before it is done, so a read being saved and a change never write over each other halfway. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = lastTurn.then(work);
  lastTurn = turn.catch(() => {});
  return turn;
}

/** Waits until all of an answer is here (`res` can still be read), so that a slow one doesn't hold up the others' turns. */
const arrived = (res: Response) => res.clone().arrayBuffer().catch(() => {});

/**
 * Saves the answer to a read. One overtaken by a change is older than what the change left, so it never replaces a saved
 * copy. With none saved it is kept, marked outdated: it still opens the gig without signal. Unless the change deleted it.
 */
async function saveRead(read: Read, res: Response, cache: CacheLike, makeRoom?: () => Promise<boolean>): Promise<void> {
  await arrived(res);
  await inTurn(async () => {
    if (!read.overtaken) await store(cache, read.key, res, makeRoom);
    else if (read.overtaken === "changed" && !(await cache.match(read.key))) await store(cache, read.key, outdated(res), makeRoom);
  });
}

/**
 * Brings the saved copies up to date after a change the server accepted, or refused because a bandmate saved first (409);
 * `res` is its answer. A changed song or gig is saved as the server has it now, and a deleted one goes. When its new
 * version isn't known or doesn't fit, the old copy is only marked outdated, as are the other copies the change touches
 * (`othersStaleAfter`). Marked, never dropped: without signal at the gig, an old list still opens the gig, and no list at
 * all doesn't. Reads still on their way that the change touches are told so (`saveRead`). `makeRoom` is asked to drop
 * something when storage is full.
 */
export async function afterChange(
  method: string,
  url: URL,
  res: Response,
  cache: AudioCacheLike,
  makeRoom?: () => Promise<boolean>,
): Promise<void> {
  await arrived(res);
  await inTurn(async () => {
    const saved = (await cache.keys()).map((r) => new URL(r.url).pathname);
    const item = CACHED_API.exec(url.pathname)?.[2] ? url.pathname : null;
    const current = item && method === "PUT" ? await versionIn(res) : null;
    if (item && current && !(await store(cache, item, current, makeRoom))) {
      // No room beside the old copy, which mustn't pass for the new one: it goes, and may leave room enough.
      const old = await cache.match(item);
      await cache.delete(item);
      if (!(await store(cache, item, current)) && old) await store(cache, item, outdated(old));
    }
    if (item && method === "DELETE") await cache.delete(item);
    const stale = new Set(await othersStaleAfter(method, url.pathname, res, [...saved, ...[...reads].map((read) => read.key)]));
    if (item && !current) stale.add(item);
    for (const read of reads) {
      if (read.key === item && method === "DELETE") read.overtaken = "deleted";
      else if (read.key === item || stale.has(read.key)) read.overtaken ??= "changed";
    }
    await Promise.all([...stale].map((key) => markOutdated(cache, key, makeRoom)));
  });
}

/**
 * The song or gig as the server has it now, from its answer to a save. A 409 carries the bandmate's version as `current`,
 * the same as a normal read gives; null when it has none (the gig is gone, say).
 */
async function versionIn(res: Response): Promise<Response | null> {
  if (res.status !== 409) return res;
  const current = (await res.json().catch(() => null))?.current;
  return current ? new Response(JSON.stringify(current), { headers: { "Content-Type": "application/json" } }) : null;
}

/** The same copy, marked as from before a change. */
function outdated(copy: Response): Response {
  const headers = new Headers(copy.headers);
  headers.set(OUTDATED_HEADER, "1");
  return new Response(copy.body, { status: 200, headers });
}

async function markOutdated(cache: CacheLike, key: string, makeRoom?: () => Promise<boolean>): Promise<void> {
  const copy = await cache.match(key);
  if (!copy || copy.headers.has(OUTDATED_HEADER)) return;
  await store(cache, key, outdated(copy), makeRoom);
}

/**
 * What a change makes out of date besides the song or gig it names: the paths of lists, songs and gigs. `answer` is the
 * server's to the change, `known` the paths this phone has copies of, or is reading now.
 * The app has the same rule for its own copies (the `Change` each method of src/app/api.ts gives), which this file can't
 * import (sw.js must stay one file): tests/sw/changes.test.ts fails when the two disagree.
 */
async function othersStaleAfter(method: string, path: string, answer: Response, known: string[]): Promise<string[]> {
  if (path.startsWith("/api/gigs")) return ["/api/gigs"];
  if (method === "DELETE") {
    // A deleted song leaves every setlist. A deleted recording takes its song along, and nothing here says which one.
    const anySong = TRACK_CHANGE.test(path);
    return ["/api/songs", ...known.filter((p) => p.startsWith("/api/gigs") || (anySong && p.startsWith("/api/songs")))];
  }
  return ["/api/songs", ...(await songsIn(path, answer)).map((id) => `/api/songs/${id}`)];
}

/** The ids of the songs a change reached that its address doesn't name: an import's, or a recording's own. */
async function songsIn(path: string, answer: Response): Promise<string[]> {
  const isImport = path === "/api/songs/batch";
  if (!isImport && !TRACK_CHANGE.test(path)) return [];
  // An uploaded part is answered with nothing at all.
  const body = await answer.clone().json().catch(() => null);
  if (isImport) return Array.isArray(body) ? body.map((song) => song.id) : [];
  const id = path.endsWith("/song") ? body?.id : body?.songId;
  return id ? [id] : [];
}

/** A cache that can also list and drop what it holds, as the browser's does. */
export interface AudioCacheLike extends CacheLike {
  keys(): Promise<readonly { url: string }[]>;
  delete(key: string): Promise<boolean>;
}

/** Path and query of a saved entry, which is how the keys here are written. */
const keyOf = (entry: { url: string }) => {
  const u = new URL(entry.url);
  return u.pathname + u.search;
};

/** The saved pieces a change to a track makes useless: all of a deleted track's. */
export function savedAudioToDrop(method: string, url: URL, savedKeys: string[]): string[] {
  const track = url.pathname.match(/^\/api\/tracks\/([^/]+)$/);
  if (method !== "DELETE" || !track) return [];
  return savedKeys.filter((k) => k.startsWith(`/api/tracks/${track[1]}/audio?`));
}

/** "bytes 0-99/500" -> [0, 99, 500]. */
function contentRange(res: Response): [number, number, number] | null {
  const m = res.headers.get("Content-Range")?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * A byte range of a track's mp3 (`path` is /api/tracks/:id/audio). From a saved piece when the
 * range starts in one; otherwise from the network, exactly as asked, and an answer that is one
 * whole piece is saved in the background (via `background`) so it never slows the player.
 * Requests with no start (no Range, or a range from the end) always go to the network.
 */
export async function serveTrackAudio(
  path: string,
  rangeHeader: string | null,
  cache: AudioCacheLike,
  load: () => Promise<Response>,
  background: (work: Promise<unknown>) => void,
): Promise<Response> {
  const asked = rangeHeader?.match(/^bytes=(\d+)-(\d*)$/);
  if (!asked) return load();
  const start = Number(asked[1]);
  const part = Math.floor(start / AUDIO_PART_SIZE);
  const key = `${path}?part=${part}`;

  const saved = await cache.match(key);
  const savedRange = saved && contentRange(saved);
  if (saved && savedRange) {
    const [partStart, partEnd, size] = savedRange;
    const end = Math.min(asked[2] === "" ? partEnd : Number(asked[2]), partEnd);
    const bytes = (await saved.arrayBuffer()).slice(start - partStart, end - partStart + 1);
    const headers = new Headers(saved.headers);
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(bytes.byteLength));
    return new Response(bytes, { status: 206, headers });
  }

  const res = await load();
  const got = res.status === 206 ? contentRange(res) : null;
  const wholePiece =
    got && got[0] === part * AUDIO_PART_SIZE && (got[1] - got[0] + 1 === AUDIO_PART_SIZE || got[1] === got[2] - 1);
  if (wholePiece) background(saveAudioPiece(cache, key, res.clone()));
  return res;
}

/** The song an audio key belongs to. */
const songOf = (key: string) => key.split("?")[0];

/** The songs with saved audio, the one saved longest ago first: keys come back in the order they were saved. */
async function savedTracks(cache: AudioCacheLike): Promise<{ keys: string[]; songs: string[] }> {
  const keys = (await cache.keys()).map(keyOf);
  return { keys, songs: [...new Set(keys.map(songOf))] };
}

async function dropTracks(cache: AudioCacheLike, keys: string[], songs: string[]): Promise<void> {
  await Promise.all(keys.filter((k) => songs.includes(songOf(k))).map((k) => cache.delete(k)));
}

/** Makes room by dropping the audio saved longest ago (never `keep`'s, a song's path). False when there is none to drop. */
export async function dropOldestTrack(cache: AudioCacheLike, keep?: string): Promise<boolean> {
  const { keys, songs } = await savedTracks(cache);
  const oldest = songs.find((s) => s !== keep);
  if (oldest === undefined) return false;
  await dropTracks(cache, keys, [oldest]);
  return true;
}

/** Saves one piece, then drops the songs saved longest ago beyond `MAX_SAVED_TRACKS`. */
async function saveAudioPiece(cache: AudioCacheLike, key: string, res: Response): Promise<void> {
  // The Cache API refuses partial (206) answers: save the same bytes and headers as a 200.
  // Its Content-Range still says where the piece sits in the file.
  await store(cache, key, new Response(res.body, { status: 200, headers: res.headers }), () => dropOldestTrack(cache, songOf(key)));
  const { keys, songs } = await savedTracks(cache);
  await dropTracks(cache, keys, songs.slice(0, Math.max(0, songs.length - MAX_SAVED_TRACKS)));
}

/**
 * Saves a good response under `key`. When storage is full, `makeRoom` drops something less needed, as often as it takes;
 * it resolves false when nothing is left to drop. Resolves whether the response was saved.
 */
async function store(cache: CacheLike, key: string, res: Response, makeRoom?: () => Promise<boolean>): Promise<boolean> {
  if (!res.ok) return false;
  for (;;) {
    try {
      await cache.put(key, res.clone());
      return true;
    } catch (e) {
      // Storage unavailable, or full with nothing to drop: the response is still served, it just isn't saved.
      if ((e as Error)?.name !== "QuotaExceededError" || !makeRoom || !(await makeRoom().catch(() => false))) return false;
    }
  }
}

/**
 * True for a web page. The site answers with its own page (and a 200) for any address it doesn't have, so a script that
 * is gone after a deploy arrives as one: it must never be saved as the script.
 */
const isPage = (res: Response) => (res.headers.get("Content-Type") ?? "").includes("text/html");

/** For files whose names change on every build: once saved, they never change. */
export async function cacheFirst(key: string, cache: CacheLike, load: () => Promise<Response>): Promise<Response> {
  const saved = await cache.match(key);
  if (saved && !isPage(saved)) return saved;
  const res = await load();
  if (!isPage(res)) await store(cache, key, res);
  return res;
}

/**
 * Fresh from the network when it answers in time; otherwise the saved copy.
 * With nothing saved, or only a copy marked outdated, it keeps waiting on the network. `timeoutMs: Infinity` waits for the
 * network and uses the saved copy only if the network fails. `save`, if given, receives a
 * copy of each good response in place of storing it under `key`. `background`, if given, receives the wait for the
 * network, which can go on after the saved copy was used; it never fails.
 */
export async function networkFirst(
  key: string,
  cache: CacheLike,
  load: () => Promise<Response>,
  timeoutMs: number = NETWORK_TIMEOUT_MS,
  save?: (res: Response) => Promise<unknown>,
  background?: (work: Promise<unknown>) => void,
): Promise<Response> {
  const net = load().then(async (res) => {
    if (save) {
      if (res.ok) await save(res.clone()).catch(() => {});
    } else {
      await store(cache, key, res);
    }
    return res;
  });
  // A failure is handled below; avoid an unhandled rejection if we answer from the cache.
  const settled = net.catch(() => {});
  background?.(settled);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    if (Number.isFinite(timeoutMs)) timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    const first = await Promise.race([net, timedOut]);
    if (first !== "timeout") return first;
  } catch (e) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const saved = await cache.match(key);
  if (saved && !saved.headers.has(OUTDATED_HEADER)) return saved;
  try {
    return await net;
  } catch (e) {
    if (saved) return saved;
    throw e;
  }
}

/**
 * A song, gig or list for a page: networkFirst, and the saved copy also when the server answers but is failing (its
 * storage paused or down), which is no better than no signal. With `fresh` (Edit song), it waits for the server however
 * long that takes, and an error is passed on: an edit mustn't start from an old copy the server didn't confirm.
 * `makeRoom` is asked to drop something when storage is full: the words to a gig matter more than a saved recording.
 * `background` must keep the worker on until the answer is saved, or a new version of it could take over that doesn't know
 * of this read, and save a change the read is then stored over.
 */
export async function readApi(
  key: string,
  cache: CacheLike,
  load: () => Promise<Response>,
  fresh: boolean,
  makeRoom?: () => Promise<boolean>,
  background?: (work: Promise<unknown>) => void,
): Promise<Response> {
  const read: Read = { key };
  reads.add(read);
  const res = await networkFirst(
    key,
    cache,
    load,
    fresh ? Infinity : NETWORK_TIMEOUT_MS,
    (r) => saveRead(read, r, cache, makeRoom),
    (work) => {
      void work.then(() => reads.delete(read));
      background?.(work);
    },
  );
  if (res.status < 500 || fresh) return res;
  return (await cache.match(key)) ?? res;
}

/**
 * Saves a freshly loaded app page, but only once every script and stylesheet it needs is
 * saved too. Until then the previous page stays, so an offline start never gets a page
 * whose scripts are missing. Responses that are not HTML are ignored.
 */
export async function saveShell(
  res: Response,
  cache: CacheLike,
  loadAsset: (url: string) => Promise<Response>,
): Promise<void> {
  if (!isPage(res)) return;
  const html = await res.clone().text();
  for (const url of assetUrlsFromHtml(html)) {
    const saved = await cache.match(url);
    if (saved && !isPage(saved)) continue;
    const asset = await loadAsset(url);
    if (!asset.ok || isPage(asset)) throw new Error(`Could not save ${url} (${asset.status})`);
    await cache.put(url, asset);
  }
  await cache.put(SHELL_KEY, res);
}

/**
 * Saves a new version of the app (saveShell) with the logos, then drops the scripts and styles it replaces, or each
 * deploy would leave its own on the phone for good. The version just before stays: a tab may still be showing it. So
 * does any file the page doesn't name (the stage PDF's libraries, loaded when needed), as nothing tells if it is in use.
 */
export async function updateShell(res: Response, cache: AudioCacheLike, load: (url: string) => Promise<Response>): Promise<void> {
  if (!isPage(res)) return;
  const inUse = assetUrlsFromHtml(await res.clone().text());
  const before = await cache.match(SHELL_KEY);
  const had = before ? assetUrlsFromHtml(await before.text()) : [];
  await saveShell(res, cache, load);
  for (const logo of LOGOS) {
    if (!(await cache.match(logo))) await load(logo).then((r) => store(cache, logo, r), () => {});
  }
  // The same page again: the version before it was sorted out when it was new.
  if (inUse.join() === had.join()) return;
  const keep = new Set([...inUse, ...had]);
  const replaced = new Set(inUse.map(unhashed));
  const saved = (await cache.keys()).map(keyOf);
  await Promise.all(saved.filter((k) => k.startsWith("/assets/") && !keep.has(k) && replaced.has(unhashed(k))).map((k) => cache.delete(k)));
}

/** An asset's name without the part that changes with every build: "/assets/main-CkIgArnx.js" -> "/assets/main.js". */
const unhashed = (asset: string) => asset.replace(/-[\w-]{8}(\.\w+)$/, "$1");

/** The built /assets/ files a page references, so they can be saved on install. */
export function assetUrlsFromHtml(html: string): string[] {
  const found = new Set<string>();
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) found.add(m[1]);
  return [...found];
}
