import type { AudioCacheLike } from "../../src/sw/strategy";

/** The browser's cache over a Map the test can look into. As in the browser, keys come back as whole addresses. */
export function mapCache(store: Map<string, Response>): AudioCacheLike {
  return {
    match: async (key) => store.get(key)?.clone(),
    put: async (key, res) => void store.set(key, res),
    keys: async () => [...store.keys()].map((key) => ({ url: new URL(key, "https://band.test").href })),
    delete: async (key) => store.delete(key),
  };
}
