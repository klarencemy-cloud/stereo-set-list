import { vi } from "vitest";

const ORIGIN = "http://localhost";

/**
 * The browser's address, at `path`, telling a page load from a move within the page as a browser does: an address with a
 * hash that is otherwise the one already open only moves. jsdom can't load pages. Undone by vi.unstubAllGlobals.
 */
export function fakeLocation(path: string, onLoad = () => {}) {
  let href = new URL(path, ORIGIN).href;
  /** Every page load, by the address it opened. */
  const loads: string[] = [];
  const address = () => href.slice(ORIGIN.length);
  const withoutHash = (url: string) => url.split("#")[0];
  const load = () => {
    onLoad();
    loads.push(address());
  };
  const go = (to: string) => {
    const next = new URL(to, href).href;
    const moves = next.includes("#") && withoutHash(next) === withoutHash(href);
    href = next;
    if (!moves) load();
  };
  vi.stubGlobal("location", { origin: ORIGIN, get href() { return href; }, assign: go, replace: go, reload: load });
  vi.stubGlobal("history", { state: null, replaceState: (_state: unknown, _title: string, to: string) => void (href = new URL(to, href).href) });
  return { loads, address };
}
