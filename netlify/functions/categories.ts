import type { Config } from "@netlify/functions";
import type { CategoryInput } from "../../src/shared/calendar.js";
import type { BaseVersion } from "../../src/shared/types.js";
import { inHq } from "./lib/access.js";
import { guard, json, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
import type { Repo } from "./lib/repo.js";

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

export default inHq(makeCategoriesHandler);

export const config: Config = { path: ["/api/hq/:hqId/categories", "/api/hq/:hqId/categories/:id"] };
