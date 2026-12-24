/** This page was left through loadPage. */
let left = false;

/**
 * The browser may keep a page that was left in memory, and have Back show it again just as it was. Loads it anew then if
 * loadPage left it (a button may still be off, waiting for the next page), or if it is `outdated` by now.
 */
export function reloadWhenRestored(outdated: () => boolean): void {
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && (left || outdated())) location.reload();
  });
}

/**
 * Opens `to`, an address in the app, as a new page load, so nothing of this one stays in memory. `how` is what Back does
 * after: "assign" returns to the address open now, "replace" to the one before it.
 */
export function loadPage(to: string, how: "assign" | "replace"): void {
  left = true;
  const next = new URL(to, location.href).href;
  const withoutHash = (address: string) => address.split("#")[0];
  if (withoutHash(next) !== withoutHash(location.href)) {
    location[how](to);
    return;
  }
  // The page that is open already: with a hash, the browser would only move within it.
  history.replaceState(history.state, "", to);
  location.reload();
}
