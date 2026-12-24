import type { Config } from "@netlify/functions";
import type { Me } from "../../src/shared/hq.js";
import { liveSite, loggedOut, LOGIN_COOKIE, loginCookie, readCookie, requireLogin, type Handler, type Site } from "./lib/access.js";
import { guard, json, methodNotAllowed, notFound, readBody, routeParts } from "./lib/http.js";
import type { Person } from "./lib/people.js";

/** The only answer that holds an email address: the person's own. */
async function meOf({ hqs }: Site, person: Person): Promise<Response> {
  const { id, displayName, suggestedName, email } = person;
  const me: Me = { id, displayName, suggestedName, email, hqs: await hqs.listFor(person) };
  return json(me);
}

/** /api/me: the person who is logged in. */
export function makeMeHandler(site: () => Site): Handler {
  return guard(async (req) => {
    if (routeParts(req).length) return notFound();
    if (!["GET", "PUT", "DELETE"].includes(req.method)) return methodNotAllowed();
    const here = site();
    const { person, session } = await requireLogin(here, req);
    const { people, hqs, logins } = here;

    if (req.method === "PUT") {
      const { displayName } = await readBody<{ displayName?: unknown }>(req);
      return meOf(here, await people.setDisplayName(person.id, displayName));
    }
    if (req.method === "DELETE") {
      await hqs.leaveAll(person);
      // Before their record, so that when this fails they are still logged in and can try again.
      await logins.remove(person.id);
      await people.remove(person.id);
      return loggedOut(req);
    }
    const res = await meOf(here, person);
    // Not worth failing for: the login still works, and the next visit tries again.
    const renewed = await people.renewSession(session).catch((e) => {
      console.error(e);
      return false;
    });
    if (renewed) res.headers.append("Set-Cookie", loginCookie(readCookie(req, LOGIN_COOKIE), req));
    return res;
  });
}

export default makeMeHandler(liveSite);

export const config: Config = { path: "/api/me" };
