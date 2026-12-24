import type { Config } from "@netlify/functions";
import { tidyInviteCode } from "../../src/shared/hq.js";
import { LIMITS } from "../../src/shared/types.js";
import {
  liveSite,
  loggedOut,
  loginCookie,
  LOGIN_COOKIE,
  readCookie,
  refuseOtherSites,
  setCookie,
  visitorOf,
  type Handler,
  type Site,
} from "./lib/access.js";
import { guard, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
import { LoginError } from "./lib/logins.js";
import { checkDisplayName, type LoginProof } from "./lib/people.js";

type Body = Record<string, unknown>;

/** Holds the verifier and the invite code while someone is at Google. */
const GOOGLE_COOKIE = "stereo-set-google";
const GOOGLE_SECONDS = 10 * 60;
/** "<verifier>:<invite code or nothing>" */
const GOOGLE_VALUE = /^([A-Za-z0-9._~-]{43,128}):(.*)$/;
const googleCookie = (value: string, req: Request) =>
  setCookie(GOOGLE_COOKIE, value, req, { path: "/api/auth", seconds: value ? GOOGLE_SECONDS : 0 });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailIn({ email }: Body): string {
  const tidy = typeof email === "string" ? email.trim() : "";
  if (tidy.length > LIMITS.email || !EMAIL.test(tidy)) throw new LoginError("email");
  return tidy;
}

const textIn = (v: unknown) => (typeof v === "string" ? v : "");
/** An invite code, tidied. Anything else is dropped, since it ends up in a link and in a redirect. */
const joinIn = (v: unknown) => tidyInviteCode(textIn(v)) ?? undefined;

function tokenHashIn({ tokenHash }: Body): string {
  const hash = textIn(tokenHash);
  if (!hash) throw new LoginError("link-ended");
  return hash;
}

/** The answer to anything that sends an email: the same whether or not the address has an account. */
const accepted = () => new Response(null, { status: 202 });

function redirect(to: string, cookies: string[]): Response {
  const res = new Response(null, { status: 302, headers: { Location: to } });
  for (const cookie of cookies) res.headers.append("Set-Cookie", cookie);
  return res;
}

/** Logs in the person `proof` is about, and returns the cookie for it. */
async function startLogin({ people }: Site, proof: LoginProof, req: Request, { endOthers = false } = {}): Promise<string> {
  const { id } = await people.ensure(proof);
  // Tried twice: the password has changed by now and the link is used up, so the person can't simply do it again.
  if (endOthers) await people.endAllSessions(id).catch(() => people.endAllSessions(id));
  return loginCookie(await people.startSession(id), req);
}

function loggedInWith(cookie: string): Response {
  const res = noContent();
  res.headers.append("Set-Cookie", cookie);
  return res;
}

type Action = (site: Site, req: Request) => Promise<Response>;

/** For an email's link, which sets a password. Whoever knew the old one may still be logged in somewhere. */
const withLink = (open: "confirm" | "resetPassword"): Action => async (site, req) => {
  const body = await readBody<Body>(req);
  const proof = await site.logins[open](visitorOf(req), tokenHashIn(body), textIn(body.password));
  return loggedInWith(await startLogin(site, proof, req, { endOthers: true }));
};

/** What is asked for by a page of ours. */
const POSTS = new Map<string, Action>([
  ["signup", async ({ logins }, req) => {
    const body = await readBody<Body>(req);
    const email = emailIn(body);
    const displayName = checkDisplayName(body.displayName);
    await logins.signUp(visitorOf(req), { email, password: textIn(body.password), displayName, join: joinIn(body.join) });
    return accepted();
  }],
  ["login", async (site, req) => {
    const body = await readBody<Body>(req);
    const email = emailIn(body);
    const password = textIn(body.password);
    if (!password) throw new LoginError("wrong");
    return loggedInWith(await startLogin(site, await site.logins.logIn(visitorOf(req), email, password), req));
  }],
  ["confirm", withLink("confirm")],
  ["resend", async ({ logins }, req) => {
    const body = await readBody<Body>(req);
    await logins.resend(visitorOf(req), emailIn(body), joinIn(body.join));
    return accepted();
  }],
  ["forgot", async ({ logins }, req) => {
    await logins.sendReset(visitorOf(req), emailIn(await readBody<Body>(req)));
    return accepted();
  }],
  ["reset", withLink("resetPassword")],
  ["logout", async ({ people }, req) => {
    const session = await people.findSession(readCookie(req, LOGIN_COOKIE));
    if (session) await people.endSession(session);
    return loggedOut(req);
  }],
]);

/** Sends the browser to Google. Only the browser that has this cookie can finish the login. */
const startGoogle: Action = async ({ logins }, req) => {
  const join = joinIn(new URL(req.url).searchParams.get("join")) ?? "";
  const { url, verifier } = await logins.googleStart(visitorOf(req));
  return redirect(url, [googleCookie(`${verifier}:${join}`, req)]);
};

/**
 * Google sends the browser back here with a code. It is worth nothing without the verifier in our cookie, so a link to
 * this address made by someone else can't log anyone in to their account.
 */
async function finishGoogle(site: () => Site, req: Request): Promise<Response> {
  const [, verifier = "", join = ""] = GOOGLE_VALUE.exec(readCookie(req, GOOGLE_COOKIE)) ?? [];
  const code = new URL(req.url).searchParams.get("code");
  const done = (to: string, ...cookies: string[]) => redirect(to, [...cookies, googleCookie("", req)]);
  try {
    if (!code || !verifier) return done("/?login=google-failed");
    const here = site();
    const cookie = await startLogin(here, await here.logins.googleFinish(visitorOf(req), code, verifier), req);
    const invite = joinIn(join);
    return done(invite ? `/join/${invite}` : "/", cookie);
  } catch (e) {
    if (!(e instanceof LoginError)) console.error(e);
    return done("/?login=google-failed");
  }
}

/** /api/auth/<action>: everything that makes or ends a login. */
export function makeAuthHandler(site: () => Site): Handler {
  return guard(async (req) => {
    const [name = "", ...rest] = routeParts(req);
    const post = POSTS.get(name);
    if (rest.length || !(post || name === "google" || name === "callback")) return notFound();
    if (req.method !== (post ? "POST" : "GET")) return methodNotAllowed();
    refuseOtherSites(req);
    if (post) return post(site(), req);
    return name === "google" ? startGoogle(site(), req) : finishGoogle(site, req);
  });
}

export default makeAuthHandler(liveSite);

export const config: Config = { path: "/api/auth/:action" };
