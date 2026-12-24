import { isIP } from "node:net";
import { bandAddress, guard, HttpError, noContent, notFound } from "./http.js";
import { makeHqs, type Hqs } from "./hqs.js";
import type { KV } from "./kv.js";
import { supabaseLogins, type Logins, type Visitor } from "./logins.js";
import { makePeople, personIdIn, SESSION_MS, type People, type Person, type Session } from "./people.js";
import { makeRepo, type Repo } from "./repo.js";
import { hqDataPrefix, scopedKV } from "./scopedKV.js";
import { storeKV } from "./store.js";

export type Handler = (req: Request) => Promise<Response>;

/** What the functions work with: the storage, and the people, HQs and logins kept in it. */
export interface Site {
  kv: KV;
  people: People;
  hqs: Hqs;
  logins: Logins;
}

export function siteOver(kv: KV, logins: Logins, now: () => number = Date.now): Site {
  const people = makePeople(kv, now);
  return { kv, people, hqs: makeHqs(kv, people, now), logins };
}

/**
 * The site the functions serve, made anew for each request: Netlify's storage client holds a token that may not last.
 * Call it inside guard(), never when a file loads, so that a missing setting is an error answer and not a crash.
 */
export function liveSite(): Site {
  return siteOver(storeKV(), supabaseLogins());
}

export const LOGIN_COOKIE = "stereo-set-login";

/** The Set-Cookie value that keeps someone logged in; "" logs them out. */
export function loginCookie(value: string, req: Request): string {
  return setCookie(LOGIN_COOKIE, value, req, { path: "/", seconds: value ? SESSION_MS / 1000 : 0 });
}

/** The answer that logs this phone out, and drops the photos and recordings its browser kept. */
export function loggedOut(req: Request): Response {
  const res = noContent();
  res.headers.append("Set-Cookie", loginCookie("", req));
  res.headers.set("Clear-Site-Data", '"cache"');
  return res;
}

/** A Set-Cookie value that no page can read, and that other sites can't send along with a change. */
export function setCookie(name: string, value: string, req: Request, { path, seconds }: { path: string; seconds: number }): string {
  // On this computer the site runs without https, where some browsers drop a Secure cookie.
  const secure = new URL(req.url).hostname === "localhost" ? "" : "; Secure";
  return `${name}=${value}; HttpOnly; SameSite=Lax; Path=${path}; Max-Age=${seconds}${secure}`;
}

/** The value of the cookie called `name`, or "". */
export function readCookie(req: Request, name: string): string {
  for (const pair of (req.headers.get("Cookie") ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return "";
}

/** The first of a header's values: each proxy on the way may add its own, and the first is about the person asking. */
const firstOf = (req: Request, header: string) => req.headers.get(header)?.split(",")[0].trim().toLowerCase() ?? "";

/** The address people see, as "https://<host>", when a proxy on the way passed it on; null when none did. */
function forwardedAddress(req: Request): string | null {
  const host = firstOf(req, "X-Forwarded-Host");
  if (!/^[a-z0-9.-]+(?::\d+)?$/.test(host)) return null;
  const proto = firstOf(req, "X-Forwarded-Proto") || new URL(req.url).protocol.slice(0, -1);
  try {
    return new URL(`${proto === "http" ? "http" : "https"}://${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * Who is asking, for the login service. The address goes into email links that log people in, so it must be ours: a
 * forwarded one counts only on Vercel, which writes that header itself. Elsewhere anyone could send their own.
 */
export function visitorOf(req: Request): Visitor {
  const ip = firstOf(req, "X-Forwarded-For");
  const forwarded = process.env.VERCEL ? forwardedAddress(req) : null;
  return { ip: isIP(ip) ? ip : "", origin: forwarded ?? new URL(req.url).origin };
}

/** Whether the page that sent this is one of ours. Only browsers say where a request comes from; anything else has no cookie to misuse. */
function fromThisSite(req: Request): boolean {
  const origin = req.headers.get("Origin");
  if (origin === null) return true;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false; // "null", which browsers send for a page with no address of its own
  }
  const forwarded = forwardedAddress(req);
  return host !== "" && (host === new URL(req.url).host || (forwarded !== null && host === new URL(forwarded).host));
}

/** Throws for a change sent from another site, whose pages could otherwise use the login of whoever opens them. */
export function refuseOtherSites(req: Request): void {
  if (req.method !== "GET" && req.method !== "HEAD" && !fromThisSite(req)) {
    throw new HttpError(403, "That came from another site, so nothing was changed.", { code: "origin" });
  }
}

/** Who is asking. Throws unless they are logged in, and for a change sent from another site. */
export async function requireLogin(site: Site, req: Request): Promise<{ person: Person; session: Session }> {
  refuseOtherSites(req);
  const session = await site.people.findSession(readCookie(req, LOGIN_COOKIE));
  const person = session && (await site.people.get(session.personId));
  if (!person) throw new HttpError(401, "Log in to see this.", { code: "login" });
  return { person, session };
}

/** `handler`, for people who are logged in. */
export function loggedIn(handler: Handler, site: () => Site = liveSite): Handler {
  return guard(async (req) => {
    await requireLogin(site(), req);
    return handler(req);
  });
}

/** One HQ's own data, for a member of it. The band cover photo is read when it is needed: an admin may have changed it since. */
export function bandRepo({ kv, hqs }: Site, hqId: string, personId: string): Repo {
  const bandCover = async () => (await hqs.open(hqId, personId)).hq.cover || undefined;
  return makeRepo(scopedKV(kv, hqDataPrefix(hqId)), { bandCover });
}

/** The handler `make` returns over one HQ's own data, for that HQ's members. The HQ is the one in the address. */
export function inHq(make: (repo: Repo) => Handler, site: () => Site = liveSite): Handler {
  return guard(async (req) => {
    const here = site();
    const address = bandAddress(req);
    // Asked for at the same time as the login, to save a wait, but the login's answer comes first.
    const opening = address && here.hqs.open(address.hqId, personIdIn(readCookie(req, LOGIN_COOKIE)));
    opening?.catch(() => {}); // not a failure of its own when the login is refused
    const { person } = await requireLogin(here, req);
    if (!opening) return notFound();
    const { hq } = await opening;
    return make(bandRepo(here, hq.id, person.id))(req);
  });
}
