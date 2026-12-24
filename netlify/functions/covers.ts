import type { Config } from "@netlify/functions";
import { inHq } from "./lib/access.js";
import { guard, json, methodNotAllowed, notFound, photo, routeParts } from "./lib/http.js";
import type { Repo } from "./lib/repo.js";

/**
 * Gig cover photos. POST stores a photo (the phone has already shrunk it) and answers its id, which a gig save
 * then names in `cover`; GET serves one. Ids are random and a photo is never rewritten, so browsers keep them for a
 * day: not longer, as someone can leave the HQ.
 */
export function makeCoversHandler(repo: Repo) {
  return guard(async (req) => {
    const [id, extra] = routeParts(req);
    if (extra !== undefined) return notFound();
    if (id === undefined) {
      if (req.method === "POST") return json({ id: await repo.saveCover(await req.arrayBuffer()) }, 201);
      return methodNotAllowed();
    }
    if (req.method !== "GET") return methodNotAllowed();
    // "private" keeps the hosts' own caches from serving it to someone who isn't a member.
    return photo(await repo.getCover(id), { "Cache-Control": "private, max-age=86400" });
  });
}

export default inHq(makeCoversHandler);

export const config: Config = { path: ["/api/hq/:hqId/covers", "/api/hq/:hqId/covers/:id"] };
