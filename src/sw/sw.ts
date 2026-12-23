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
  dropOldestTrack,
  networkFirst,
  readApi,
  routeFor,
  savedAudioToDrop,
  serveTrackAudio,
  updateShell,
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
async function updateCopies(method: string, url: URL, res: Response): Promise<void> {
  await afterChange(method, url, res, await caches.open(API_CACHE), makeRoom);
  const audio = await caches.open(AUDIO_CACHE);
  const savedAudio = (await audio.keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
  await Promise.all(savedAudioToDrop(method, url, savedAudio).map((key) => audio.delete(key)));
}

sw.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  const route = routeFor(req.method, url, req.mode === "navigate", sw.location.origin);
  if (route === "pass") return;
  if (route === "mutate") {
    event.respondWith(
      fetch(req).then(async (res) => {
        // A saved change makes the saved copies it touches out of date. So does a 409: a bandmate changed it first.
        // The page gets the server's answer even when those copies can't be reached.
        if (res.ok || res.status === 409) await updateCopies(req.method, url, res.clone()).catch(() => {});
        return res;
      }),
    );
    return;
  }
  if (route === "audio") {
    event.respondWith(
      caches.open(AUDIO_CACHE).then((cache) =>
        serveTrackAudio(url.pathname, req.headers.get("Range"), cache, () => fetch(req), (work) => event.waitUntil(work)),
      ),
    );
    return;
  }
  const cacheName = route === "api" || route === "cover" ? API_CACHE : SHELL_CACHE;
  event.respondWith(
    caches.open(cacheName).then((cache) => {
      if (route === "asset" || route === "cover") return cacheFirst(url.pathname, cache, () => fetch(req));
      if (route === "api") {
        const fresh = req.headers.has(FRESH_HEADER);
        return readApi(url.pathname, cache, () => fetch(req), fresh, makeRoom, (work) => event.waitUntil(work));
      }
      if (route === "logo") return networkFirst(url.pathname, cache, () => fetch(req));
      // A new app page replaces the saved one only after its scripts are saved, in the background.
      return networkFirst(SHELL_KEY, cache, () => fetch(req), NETWORK_TIMEOUT_MS, async (res) => {
        event.waitUntil(updateShell(res, cache, (asset) => fetch(asset)).catch(() => {}));
      });
    }),
  );
});
