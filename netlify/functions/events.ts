import type { Config } from "@netlify/functions";
import type { EventInput, NewEvents } from "../../src/shared/calendar.js";
import type { BaseVersion } from "../../src/shared/types.js";
import { inHq } from "./lib/access.js";
import { guard, json, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
import type { Repo } from "./lib/repo.js";

export function makeEventsHandler(repo: Repo) {
  return guard(async (req) => {
    const [id, extra] = routeParts(req);
    if (extra !== undefined) return notFound();
    if (id === undefined) {
      if (req.method === "GET") return json(await repo.listEvents());
      if (req.method === "POST") return json(await repo.createEvents(await readBody<NewEvents>(req)), 201);
      return methodNotAllowed();
    }
    if (req.method === "PUT") return json(await repo.updateEvent(id, await readBody<Partial<EventInput> & BaseVersion>(req)));
    if (req.method === "DELETE") {
      await repo.deleteEvent(id);
      return noContent();
    }
    return methodNotAllowed();
  });
}

export default inHq(makeEventsHandler);

export const config: Config = { path: ["/api/hq/:hqId/events", "/api/hq/:hqId/events/:id"] };
