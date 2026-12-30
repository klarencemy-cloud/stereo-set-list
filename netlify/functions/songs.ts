import type { Config } from "@netlify/functions";
import type { BaseVersion, SongInput } from "../../src/shared/types.js";
import { inHq } from "./lib/access.js";
import { guard, json, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
import type { Repo } from "./lib/repo.js";

export function makeSongsHandler(repo: Repo) {
  return guard(async (req) => {
    const [id, extra] = routeParts(req);
    if (id === "batch" && extra === undefined && req.method === "POST") {
      const body = await readBody<{ tracks?: unknown; form?: unknown }>(req);
      return json(await repo.importSongs(body?.tracks, body?.form));
    }
    if (extra !== undefined) return notFound();
    if (id === undefined) {
      if (req.method === "GET") return json(await repo.listSongs());
      if (req.method === "POST") return json(await repo.createSong(await readBody<SongInput>(req)), 201);
      return methodNotAllowed();
    }
    if (req.method === "GET") {
      const s = await repo.getSong(id);
      return s ? json(s) : notFound();
    }
    if (req.method === "PUT") return json(await repo.updateSong(id, await readBody<Partial<SongInput> & BaseVersion>(req)));
    if (req.method === "DELETE") {
      await repo.deleteSong(id);
      return noContent();
    }
    return methodNotAllowed();
  });
}

export default inHq(makeSongsHandler);

export const config: Config = { path: ["/api/hq/:hqId/songs", "/api/hq/:hqId/songs/:id"] };
