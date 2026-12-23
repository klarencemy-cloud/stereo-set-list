import type { Config } from "@netlify/functions";
import { guard, json, methodNotAllowed, notFound, routeParts } from "./lib/http.js";
import { storeKV } from "./lib/store.js";
import { makeRepo, type Repo } from "./lib/repo.js";

/**
 * Gig cover photos. POST stores a photo (the phone has already shrunk it) and answers its id, which a gig save
 * then names in `cover`; GET serves one. Ids are random and a photo is never rewritten, so browsers keep them.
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
    const cover = await repo.getCover(id);
    if (!cover) return notFound();
    // "private" keeps the Netlify CDN from serving a deleted photo.
    return new Response(cover.bytes, {
      status: 200,
      headers: { "Content-Type": cover.type, "Cache-Control": "private, max-age=31536000, immutable" },
    });
  });
}

export default (req: Request) => makeCoversHandler(makeRepo(storeKV()))(req);

export const config: Config = { path: ["/api/covers", "/api/covers/:id"] };
