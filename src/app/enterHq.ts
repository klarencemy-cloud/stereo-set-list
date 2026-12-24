import { otherHqs, type HqSummary } from "../shared/hq";
import { forgetHq, goToHq } from "./hq";
import { sayWelcome } from "./joined";
import { loadPage } from "./loadPage";
import { addHq, memoryMe } from "./me";

/**
 * Opens an HQ this person was just let into, as a new page load. False when this phone can't keep the choice and would
 * open another one: nothing is loaded then (say CANT_SWITCH).
 */
export function enterHq(hq: HqSummary, { joined = false } = {}): boolean {
  const added = addHq(hq, { leaving: true });
  if (added === "kept") {
    if (joined) sayWelcome(hq.id);
    if (goToHq(hq.id)) return true;
    if (joined) sayWelcome(null);
  }
  if (added !== "not-theirs") {
    const me = memoryMe();
    if (me && otherHqs(me, hq.id).length > 0) return false;
    // Their only one: the site opens it by itself.
    forgetHq();
  }
  loadPage("/", "assign");
  return true;
}
