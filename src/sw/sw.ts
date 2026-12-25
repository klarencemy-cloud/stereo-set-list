// Service worker entry, built to dist/sw.js. It must import only from ./strategy so the
// build emits one self-contained file (a classic worker cannot import modules).
import {
  API_CACHE,
  AUDIO_CACHE,
  FRESH_HEADER,
  NETWORK_TIMEOUT_MS,
  SHELL_CACHE,
  SHELL_KEY,
  afterChange,
  cacheFirst,
  copiesToForget,
  dropOldestTrack,
  forgetCopies,
  forgetHqsNotIn,
  gainsHq,
  networkFirst,
  readApi,
  readCover,
  routeFor,
  savedAudioToDrop,
  serveTrackAudio,
  underway,
  updateShell,
  type Read,
} from "./strategy";

// A narrow view of the worker globals we use; the "webworker" lib clashes with "DOM" in one tsconfig.
interface ExtendableEvent extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  respondWith(r: Promise<Response>): void;
}
const sw = self as unknown as {
  location: Location;
  addEventListener(type: "install" | "activate", fn: (e: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", fn: (e: FetchEvent) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
};

sw.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      // Fetch "/" rather than "/index.html": a host may redirect the latter, and a
      // redirected response can't be used to answer a page navigation.
      const res = await fetch("/", { cache: "no-store" });
      if (res.ok) await updateShell(res, shell, (url) => fetch(url));
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, API_CACHE, AUDIO_CACHE]);
      for (const name of await caches.keys()) {
        if (name.startsWith("stereo-set-") && !keep.has(name)) await caches.delete(name);
      }
      await sw.clients.claim();
    })(),
  );
});

/** Drops the recording saved longest ago: the words to a gig matter more. */
const makeRoom = async () => dropOldestTrack(await caches.open(AUDIO_CACHE));

/** Brings what this phone keeps up to date with a change; `res` is the server's answer to it. */
async function updateCopies(method: string, url: URL, res: Response, change: Read): Promise<void> {
  await afterChange(method, url, res, await caches.open(API_CACHE), makeRoom, change);
  const audio = await caches.open(AUDIO_CACHE);
  const savedAudio = (await audio.keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
  await Promise.all(savedAudioToDrop(method, url, savedAudio).map((key) => audio.delete(key)));
}

/** The refusals that can mean copies must go, by their `code` (`copiesToForget`). No other answer's body is read for it. */
const REFUSALS = [401, 403, 410];

/** How many HQs this person has made, joined or brought back since the worker started. */
let gained = 0;

/** Deletes the saved copies that the server's answer `res` says this person has lost. `gainedBefore` is `gained` when it was asked for. */
async function forgetAfter(method: string, path: string, res: Response, gainedBefore: number): Promise<void> {
  const open = (name: string) => caches.open(name);
  if (method === "GET" && path === "/api/me" && res.ok) {
    const me = await res.clone().json();
    // A list from before a new HQ doesn't have it, and would take its new copies. The next list counts again.
    if (gained === gainedBefore) await forgetHqsNotIn(me, open);
    return;
  }
  const body = REFUSALS.includes(res.status) ? await res.clone().json().catch(() => null) : null;
  const which = copiesToForget(method, path, res.status, body?.code);
  if (which) await forgetCopies(which, open);
}

/**
 * The server's answer to a request to /api/, just as it came. The copies it takes away are gone before the page has it, so
 * a reload straight after finds none. When they can't be reached, the page still gets its answer.
 */
async function answerTo(req: Request, url: URL, load = () => fetch(req)): Promise<Response> {
  const gainedBefore = gained;
  const res = await load();
  if (res.ok && gainsHq(req.method, url.pathname)) gained++;
  await forgetAfter(req.method, url.pathname, res, gainedBefore).catch(() => {});
  return res;
}

/**
 * The same for a cover photo or a recording, which the browser itself may keep for a day: one kept from before its copies
 * were forgotten would be saved again. A new request, as changing the page's own for a recording loses its Range, and with
 * it jumping to another place in the song.
 */
function freshAnswerTo(req: Request, url: URL): Promise<Response> {
  const range = req.headers.get("Range");
  const headers = range ? { Range: range } : undefined;
  return answerTo(req, url, () => fetch(url.href, { headers, mode: "same-origin", cache: "no-store", signal: req.signal }));
}

sw.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  const route = routeFor(req.method, url, req.mode === "navigate", sw.location.origin);
  if (route === "pass") return;
  if (route === "watch") {
    event.respondWith(answerTo(req, url));
    return;
  }
  if (route === "mutate") {
    event.respondWith(
      underway(url.pathname, async (change) => {
        const res = await answerTo(req, url);
        // A saved change makes the saved copies it touches out of date. So does a 409 (a bandmate
        // changed it first) and a 404 (it was deleted).
        // The page gets the server's answer even when those copies can't be reached.
        if (res.ok || res.status === 409 || res.status === 404) await updateCopies(req.method, url, res.clone(), change).catch(() => {});
        return res;
      }),
    );
    return;
  }
  if (route === "audio") {
    event.respondWith(
      caches.open(AUDIO_CACHE).then((cache) =>
        serveTrackAudio(url.pathname, req.headers.get("Range"), cache, () => freshAnswerTo(req, url), (work) => event.waitUntil(work)),
      ),
    );
    return;
  }
  const cacheName = route === "api" || route === "cover" ? API_CACHE : SHELL_CACHE;
  event.respondWith(
    caches.open(cacheName).then((cache) => {
      if (route === "asset") return cacheFirst(url.pathname, cache, () => fetch(req));
      if (route === "cover") return readCover(url.pathname, cache, () => freshAnswerTo(req, url));
      if (route === "api") {
        const fresh = req.headers.has(FRESH_HEADER);
        return readApi(url.pathname, cache, () => answerTo(req, url), fresh, makeRoom, (work) => event.waitUntil(work));
      }
      if (route === "logo") return networkFirst(url.pathname, cache, () => fetch(req));
      // A new app page replaces the saved one only after its scripts are saved, in the background.
      return networkFirst(SHELL_KEY, cache, () => fetch(req), NETWORK_TIMEOUT_MS, async (res) => {
        event.waitUntil(updateShell(res, cache, (asset) => fetch(asset)).catch(() => {}));
      });
    }),
  );
});
