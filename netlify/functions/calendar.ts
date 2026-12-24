import type { Config } from "@netlify/functions";
import type { CategoryInput, EventInput, NewEvents } from "../../src/shared/calendar.js";
import type { BaseVersion } from "../../src/shared/types.js";
import { inHq } from "./lib/access.js";
import { bandAddress, guard, json, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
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

export function makeCategoriesHandler(repo: Repo) {
  return guard(async (req) => {
    const [id, extra] = routeParts(req);
    if (extra !== undefined) return notFound();
    if (id === undefined) {
      if (req.method === "GET") return json(await repo.listCategories());
      if (req.method === "POST") return json(await repo.createCategory(await readBody<CategoryInput>(req)), 201);
      return methodNotAllowed();
    }
    if (req.method === "PUT") return json(await repo.updateCategory(id, await readBody<Partial<CategoryInput> & BaseVersion>(req)));
    if (req.method === "DELETE") {
      // Its events go to this category: /categories/<id>?moveTo=<other id>
      await repo.deleteCategory(id, new URL(req.url).searchParams.get("moveTo") ?? undefined);
      return noContent();
    }
    return methodNotAllowed();
  });
}

/** One function for both: Vercel's free plan allows twelve. */
export function makeCalendarHandler(repo: Repo) {
  const events = makeEventsHandler(repo);
  const categories = makeCategoriesHandler(repo);
  return (req: Request) => (bandAddress(req)?.resource === "categories" ? categories(req) : events(req));
}

export default inHq(makeCalendarHandler);

export const config: Config = {
  path: ["/api/hq/:hqId/events", "/api/hq/:hqId/events/:id", "/api/hq/:hqId/categories", "/api/hq/:hqId/categories/:id"],
};
