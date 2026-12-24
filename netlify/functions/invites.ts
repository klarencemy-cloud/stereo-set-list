import type { Config } from "@netlify/functions";
import { liveSite, requireLogin, type Handler, type Site } from "./lib/access.js";
import { guard, json, methodNotAllowed, notFound, photo, routeParts } from "./lib/http.js";
import { makeRepo } from "./lib/repo.js";
import { hqDataPrefix, scopedKV } from "./lib/scopedKV.js";

/** /api/invites/<code>: what an invite shows to anyone who has it, and joining with it. */
export function makeInvitesHandler(site: () => Site): Handler {
  return guard(async (req) => {
    const [code, part, ...rest] = routeParts(req);
    if (code === undefined || rest.length || ![undefined, "photo", "join"].includes(part)) return notFound();
    if (req.method !== (part === "join" ? "POST" : "GET")) return methodNotAllowed();
    const here = site();
    const { kv, hqs } = here;
    if (part === "join") {
      const { person } = await requireLogin(here, req);
      const { id } = await hqs.join(code, person.id);
      return json(await hqs.details(id, person.id));
    }
    const { cover, ...view } = await hqs.findInvite(code);
    if (part === undefined) return json(view);
    // Never kept on the way or on the phone: it stops working when the invite ends.
    return photo(await makeRepo(scopedKV(kv, hqDataPrefix(view.hqId))).getCover(cover));
  });
}

export default makeInvitesHandler(liveSite);

export const config: Config = { path: ["/api/invites/:code", "/api/invites/:code/photo", "/api/invites/:code/join"] };
