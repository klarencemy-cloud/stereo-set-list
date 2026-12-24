import type { Me } from "../shared/hq";
import { api } from "./api";
import { loadPage } from "./loadPage";
import { logIn, setPerson } from "./me";

/**
 * After the site let someone in (a password, or a link from an email): finds out who, and opens `to` as a new page load.
 * Resolves "leaving": that page is on its way, so nothing more is sent from this one.
 */
export async function finishLogin(to: string): Promise<"leaving"> {
  let me: Me;
  try {
    me = await api.me();
  } catch {
    // They are logged in all the same. The new page asks again, and has its own words for a site it can't reach.
    setPerson(null);
    loadPage(to, "replace");
    return "leaving";
  }
  logIn(me, to);
  return "leaving";
}
