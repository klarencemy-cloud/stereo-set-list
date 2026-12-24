import { createHash, timingSafeEqual } from "node:crypto";
import type { Config } from "@netlify/functions";
import { bandRepo, liveSite, requireLogin, type Handler, type Site } from "./lib/access.js";
import { guard, json, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
import { UUID, ValidationError } from "./lib/repo.js";
import { setting } from "./lib/settings.js";

type Body = Record<string, unknown>;

interface Asked {
  site: Site;
  req: Request;
  /** The person asking. */
  by: string;
  /** The HQ and the member in the address; "" when it names none. hqs.ts checks both. */
  id: string;
  target: string;
}
type Action = (asked: Asked) => Promise<unknown>;
/** What an address does, by method. */
type Methods = Map<string, (asked: Asked) => Promise<Response>>;

const detailsOf = async ({ site, by }: Asked, id: string, status = 200) => json(await site.hqs.details(id, by), status);

/** Answers with the HQ as it is after the change. */
const changing = (change: Action) => async (asked: Asked) => {
  await change(asked);
  return detailsOf(asked, asked.id);
};
/** For a change after which the person can't open the HQ any more. */
const ending = (change: Action) => async (asked: Asked) => {
  await change(asked);
  return noContent();
};

const edit: Action = async ({ site, req, by, id }) => {
  const { name, cover } = await readBody<Body>(req);
  if (name === undefined && cover === undefined) throw new ValidationError("name or cover is required");
  const { hq } = await site.hqs.open(id, by);
  const repo = bandRepo(site, hq.id, by);
  // Before the name is saved, so a refused photo leaves nothing half done. A refused name stops here too.
  const coverId = cover === undefined ? undefined : await repo.checkBandCover(cover);
  if (name !== undefined) await site.hqs.rename(id, by, name);
  if (coverId === undefined) return;
  await site.hqs.setCover(id, by, coverId);
  await repo.dropReplacedBandCover(hq.cover);
};

const handOver: Action = async ({ site, req, by, id }) => {
  const { personId } = await readBody<Body>(req);
  if (typeof personId !== "string" || !UUID.test(personId)) throw new ValidationError("personId must be a person's id");
  await site.hqs.handOver(id, by, personId);
};

const ALL: Methods = new Map([
  ["POST", async (asked) => {
    const { name } = await readBody<Body>(asked.req);
    const { id } = await asked.site.hqs.create(asked.by, name);
    return detailsOf(asked, id, 201);
  }],
]);
const ONE: Methods = new Map([
  ["GET", (asked) => detailsOf(asked, asked.id)],
  ["PUT", changing(edit)],
  ["DELETE", ending(async ({ site, req, by, id }) => site.hqs.remove(id, by, (await readBody<Body>(req)).name))],
]);
const PARTS = new Map<string, Methods>([
  ["restore", new Map([["POST", changing(({ site, by, id }) => site.hqs.restore(id, by))]])],
  ["leave", new Map([["POST", ending(({ site, by, id }) => site.hqs.leave(id, by))]])],
  ["owner", new Map([["POST", changing(handOver)]])],
  ["invite", new Map([
    ["POST", changing(({ site, by, id }) => site.hqs.newInvite(id, by))],
    ["DELETE", changing(({ site, by, id }) => site.hqs.cancelInvite(id, by))],
  ])],
]);
const MEMBER: Methods = new Map([
  ["PUT", changing(async ({ site, req, by, id, target }) => {
    const { role } = await readBody<Body>(req);
    // setRole refuses anything but these two.
    await site.hqs.setRole(id, by, target, role as "admin" | "member");
  })],
  ["DELETE", changing(({ site, by, id, target }) => site.hqs.removeMember(id, by, target))],
]);

/** What the address after /api/hq can do; undefined when there is no such address. */
function methodsAt([id, part, target, ...rest]: string[]): Methods | undefined {
  if (id === undefined) return ALL;
  if (part === undefined) return ONE;
  if (target === undefined) return PARTS.get(part);
  return part === "members" && !rest.length ? MEMBER : undefined;
}

/** Whether this is our own daily call. Hashed first, so neither the time it takes nor an error tells anything about the secret. */
function isCron(req: Request, secret: string | undefined): boolean {
  const hash = (text: string) => createHash("sha256").update(text).digest();
  const sent = req.headers.get("Authorization") ?? "";
  return !!secret && timingSafeEqual(hash(sent), hash(`Bearer ${secret}`));
}

/** Removes what is past its time. One part failing doesn't stop the other; guard() logs what failed. */
async function cleanUp({ hqs, people }: Site): Promise<Response> {
  const results = await Promise.allSettled([hqs.clearDeleted(), people.clearOldSessions()]);
  const failed = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
  const errors = failed.flatMap((e) => (e instanceof AggregateError ? e.errors : [e]));
  if (errors.length) throw new AggregateError(errors, "The daily clean-up couldn't finish");
  return noContent();
}

/** /api/hq: HQs themselves, their members and their invite. What a band keeps in one is behind inHq(). */
export function makeHqHandler(site: () => Site, cronSecret: string | undefined): Handler {
  return guard(async (req) => {
    const parts = routeParts(req);
    if (parts.length === 1 && parts[0] === "clean-up") {
      // Like an address that isn't there, for anyone else.
      return req.method === "GET" && isCron(req, cronSecret) ? cleanUp(site()) : notFound();
    }
    const methods = methodsAt(parts);
    if (!methods) return notFound();
    const action = methods.get(req.method);
    if (!action) return methodNotAllowed();
    const here = site();
    const { person } = await requireLogin(here, req);
    const [id = "", , target = ""] = parts;
    return action({ site: here, req, by: person.id, id, target });
  });
}

/** Undefined when it isn't set: the clean-up is then closed to everyone, and the rest still works. */
function cronSecret(): string | undefined {
  try {
    return setting(process.env, "CRON_SECRET");
  } catch {
    return undefined;
  }
}

const handler: Handler = (req) => makeHqHandler(liveSite, cronSecret())(req);
export default handler;

// Each one by name: "/api/hq/:id/:part" would also take the addresses of the band's songs, gigs and so on.
export const config: Config = {
  path: [
    "/api/hq",
    "/api/hq/:id",
    "/api/hq/:id/restore",
    "/api/hq/:id/leave",
    "/api/hq/:id/owner",
    "/api/hq/:id/invite",
    "/api/hq/:id/members/:personId",
  ],
};
