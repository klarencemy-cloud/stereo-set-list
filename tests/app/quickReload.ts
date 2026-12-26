import fs, { readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

// Many tests load the whole app anew (vi.resetModules, then import), as a page load does. The app's own code starts
// anew in a few ms, but Vitest reads each of its files from the disk again, which took most of these tests' time on
// Windows. This remembers what was read. Every file still runs anew, so nothing one test leaves behind reaches the next.
// Each test file has a worker of its own, so a changed file is read again on the next run.

type Fetched = { id?: string; code?: string; externalize?: string };
type Worker = { rpc: { fetch(id: string, mode: string): Promise<Fetched> } };

// Vitest's own, so it may be gone after an update: the tests then only get slower.
const worker = (globalThis as { __vitest_worker__?: Partial<Worker> }).__vitest_worker__;
if (worker?.rpc?.fetch) {
  const { rpc } = worker;
  const fetched = new Map<string, Promise<Fetched>>();
  const fetch = async (id: string, mode: string): Promise<Fetched> => {
    const result = await rpc.fetch(id, mode);
    // `id` is where Vitest wrote the code. Given the code itself, it doesn't read that.
    return result.id && !result.externalize ? { code: readFileSync(result.id, "utf8") } : result;
  };
  const remembered = (id: string, mode: string) => {
    const key = `${mode} ${id}`;
    const known = fetched.get(key) ?? fetch(id, mode);
    fetched.set(key, known);
    known.catch(() => fetched.delete(key));
    return known;
  };
  worker.rpc = new Proxy(rpc, { get: (target, name) => (name === "fetch" ? remembered : Reflect.get(target, name)) });
}

// Vitest also asks whether a file is there each time another file imports it. Only a yes about the app's code is kept.
const APP_CODE = /[\\/]src[\\/](app|shared|sw)[\\/]/;
const existsSync = fs.existsSync;
const found = new Set<unknown>();
fs.existsSync = (path) => {
  if (found.has(path)) return true;
  const exists = existsSync(path);
  if (exists && typeof path === "string" && APP_CODE.test(path)) found.add(path);
  return exists;
};
syncBuiltinESMExports();
