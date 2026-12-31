import { makeAuthHandler } from "../../netlify/functions/auth.js";
import { LOGIN_COOKIE, requireLogin, siteOver, type Site } from "../../netlify/functions/lib/access.js";
import { memoryKV } from "../../netlify/functions/lib/kv.js";
import { LoginError, type Logins } from "../../netlify/functions/lib/logins.js";
import { fakeLogins } from "./fakeLogins.js";

const HOST = "https://band.test";
const EMAIL = "sam@example.com";
const PASSWORD = "made-up-password";
const GOOGLE_COOKIE = "stereo-set-google";
const FAILED = "/?login=google-failed";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

interface Asking {
  body?: unknown;
  cookie?: string;
  method?: string;
  headers?: Record<string, string>;
}

function setup() {
  const fake = fakeLogins();
  const site = siteOver(memoryKV(), fake.logins);
  const handler = makeAuthHandler(() => site);
  const ask = (path: string, { body, cookie, method = "POST", headers = {} }: Asking = {}) =>
    handler(
      new Request(`${HOST}/api/auth/${path}`, {
        method,
        headers: { ...(cookie && { Cookie: cookie }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  const get = (path: string, asking: Asking = {}) => ask(path, { ...asking, method: "GET" });

  /** A confirmed account, and the cookie its first login gave. */
  async function account(email = EMAIL) {
    await ask("signup", { body: { email, password: PASSWORD, displayName: "Sam" } });
    return pairOf(await ask("confirm", { body: { tokenHash: fake.emails.at(-1)!.tokenHash, password: PASSWORD } }), LOGIN_COOKIE);
  }
  const logIn = async (email = EMAIL, password = PASSWORD) =>
    pairOf(await ask("login", { body: { email, password } }), LOGIN_COOKIE);
  return { ...fake, site, handler, ask, get, account, logIn };
}

const setCookie = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) ?? "";
/** "name=value", as a browser sends it back. */
const pairOf = (res: Response, name: string) => setCookie(res, name).split(";")[0];

/** Whose login a cookie is, by the check every other function makes; null when it is nobody's. */
async function whoIs(site: Site, cookie: string) {
  try {
    return (await requireLogin(site, new Request(`${HOST}/api/me`, { headers: { Cookie: cookie } }))).person;
  } catch {
    return null;
  }
}

const failsWith = (error: () => unknown): Logins =>
  new Proxy({} as Logins, { get: () => () => Promise.reject(error()) });

describe("signing up and logging in", () => {
  it("signing up, confirming and logging in gives a cookie that opens /api/me's login check", async () => {
    const { ask, emails, site } = setup();
    const body = { email: ` ${EMAIL} `, password: PASSWORD, displayName: "Sam" };
    const signedUp = await ask("signup", { body });
    expect(signedUp.status).toBe(202);
    expect(signedUp.headers.getSetCookie()).toEqual([]); // not before the address is confirmed
    expect(emails.map((e) => e.to)).toEqual([EMAIL]);

    const early = await ask("login", { body });
    expect(early.status).toBe(400);
    expect(await early.json()).toEqual({ code: "unconfirmed", message: "Check your email first. We sent you a link." });
    // Only the right password finds out that an account waits to be confirmed.
    expect((await (await ask("login", { body: { ...body, password: "another-one" } })).json()).code).toBe("wrong");

    const confirmed = await ask("confirm", { body: { tokenHash: emails[0].tokenHash, password: PASSWORD } });
    const loggedIn = await ask("login", { body });
    for (const res of [confirmed, loggedIn]) {
      expect(res.status).toBe(204);
      expect(setCookie(res, LOGIN_COOKIE)).toMatch(/; HttpOnly; SameSite=Lax; Path=\/; Max-Age=34560000; Secure$/);
      expect(await whoIs(site, pairOf(res, LOGIN_COOKIE))).toMatchObject({ email: EMAIL, displayName: "Sam" });
    }
    expect(pairOf(confirmed, LOGIN_COOKIE)).not.toBe(pairOf(loggedIn, LOGIN_COOKIE));
  });

  it("the invite code survives sign-up", async () => {
    const { ask, emails, joins } = setup();
    await ask("signup", { body: { email: EMAIL, password: PASSWORD, displayName: "Sam", join: "k7qm 42xp" } });
    await ask("resend", { body: { email: EMAIL, join: "K7QM42XP" } });
    expect(joins).toEqual(["K7QM-42XP", "K7QM-42XP"]);
    for (const { url, tokenHash } of emails) {
      expect(url).toBe(`${HOST}/confirm?from=email&join=K7QM-42XP&token_hash=${tokenHash}`);
    }
    expect(emails).toHaveLength(2);
  });

  it.each(["//evil.example", "", 7, null, ["K7QM-42XP"], { a: 1 }])("a join value that isn't a code is dropped at sign-up: %j", async (join) => {
    const { ask, joins } = setup();
    expect((await ask("signup", { body: { email: EMAIL, password: PASSWORD, displayName: "Sam", join } })).status).toBe(202);
    expect((await ask("resend", { body: { email: EMAIL, join } })).status).toBe(202);
    expect(joins).toEqual([undefined, undefined]);
  });

  it("a wrong password is a 400 with code wrong, not a 401", async () => {
    const { ask, account } = setup();
    await account();
    const answers = [];
    for (const [email, password] of [[EMAIL, "not-the-password"], ["nobody@example.com", PASSWORD], [EMAIL, ""], [EMAIL, 7]]) {
      const res = await ask("login", { body: { email, password } });
      answers.push([res.status, await res.json()]);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    const wrong = [400, { code: "wrong", message: "That email and password don't match. Try again." }];
    expect(answers).toEqual([wrong, wrong, wrong, wrong]);
  });

  it.each(["", "sam", "sam@", "@example.com", "a b@example.com", 7, undefined, `${"a".repeat(250)}@example.com`])("%j isn't an email address", async (email) => {
    const { ask, visitors } = setup();
    for (const path of ["signup", "login", "resend", "forgot"]) {
      const res = await ask(path, { body: { email, password: PASSWORD, displayName: "Sam" } });
      expect([path, res.status, await res.json()]).toEqual([path, 400, { code: "email", message: "That doesn't look like an email address." }]);
    }
    expect(visitors).toEqual([]);
  });

  it("signing up needs a display name, and no more than 40 letters of one", async () => {
    const { ask, visitors } = setup();
    for (const displayName of [undefined, "", "  ", "x".repeat(41)]) {
      expect((await ask("signup", { body: { email: EMAIL, password: PASSWORD, displayName } })).status).toBe(400);
    }
    expect(visitors).toEqual([]);
  });

  it("a link works once, and a made-up one never", async () => {
    const { ask, account, emails } = setup();
    await account();
    for (const tokenHash of [emails[0].tokenHash, "made-up", "", undefined, 7]) {
      const res = await ask("confirm", { body: { tokenHash, password: PASSWORD } });
      expect([res.status, await res.json()]).toEqual([400, { code: "link-ended", message: "This link has ended. Ask for a new one." }]);
    }
  });

  it("whoever confirms the address sets its password, not whoever signed it up first", async () => {
    const { ask, emails, site } = setup();
    const signUp = (password: string) => ask("signup", { body: { email: EMAIL, password, displayName: "Sam" } });
    await signUp("the-strangers-password");
    await signUp(PASSWORD);
    const confirmed = await ask("confirm", { body: { tokenHash: emails.at(-1)!.tokenHash, password: PASSWORD } });
    expect(confirmed.status).toBe(204);
    expect(await whoIs(site, pairOf(confirmed, LOGIN_COOKIE))).toMatchObject({ email: EMAIL });
    const stranger = await ask("login", { body: { email: EMAIL, password: "the-strangers-password" } });
    expect([stranger.status, (await stranger.json()).code]).toEqual([400, "wrong"]);
    expect((await ask("login", { body: { email: EMAIL, password: PASSWORD } })).status).toBe(204);
  });

  it("confirming ends that person's other logins", async () => {
    const { ask, emails, site } = setup();
    await ask("signup", { body: { email: EMAIL, password: PASSWORD, displayName: "Sam" } });
    await ask("resend", { body: { email: EMAIL } });
    const confirm = async (at: number) =>
      pairOf(await ask("confirm", { body: { tokenHash: emails[at].tokenHash, password: PASSWORD } }), LOGIN_COOKIE);
    const first = await confirm(0);
    const second = await confirm(1);
    expect(await whoIs(site, first)).toBeNull();
    expect(await whoIs(site, second)).toMatchObject({ email: EMAIL });
  });

  it("too many tries is a 429", async () => {
    const handler = makeAuthHandler(() => siteOver(memoryKV(), failsWith(() => new LoginError("too-many"))));
    const res = await handler(new Request(`${HOST}/api/auth/login`, { method: "POST", body: JSON.stringify({ email: EMAIL, password: PASSWORD }) }));
    expect([res.status, await res.json()]).toEqual([429, { code: "too-many", message: "Too many tries. Wait a few minutes and try again." }]);
  });
});

describe("a forgotten password", () => {
  it("forgot answers the same for a known and an unknown address", async () => {
    const { ask, account, emails } = setup();
    await account();
    await ask("signup", { body: { email: "waiting@example.com", password: PASSWORD, displayName: "Sam" } });
    const sent = emails.length;
    const answer = async (path: string, email: string) => {
      const res = await ask(path, { body: { email, password: PASSWORD, displayName: "Sam" } });
      return [res.status, [...res.headers], await res.text()];
    };
    for (const path of ["forgot", "resend", "signup"]) {
      const unknown = await answer(path, `${path}-nobody@example.com`);
      expect(unknown[0]).toBe(202);
      expect(await answer(path, EMAIL)).toEqual(unknown);
      expect(await answer(path, "waiting@example.com")).toEqual(unknown);
    }
    expect(emails.length).toBeGreaterThan(sent); // some of them really had an account
  });

  it("a new password ends the other phones' logins and keeps this one", async () => {
    const { ask, account, logIn, emails, site } = setup();
    const stranger = await account("other@example.com");
    const phones = [await account(), await logIn(), await logIn()];
    await ask("forgot", { body: { email: EMAIL } });
    const { url, tokenHash } = emails.at(-1)!;
    expect(url).toBe(`${HOST}/new-password?from=email&token_hash=${tokenHash}`);

    const res = await ask("reset", { body: { tokenHash, password: "a-new-password" }, cookie: phones[0] });
    expect(res.status).toBe(204);
    expect(await whoIs(site, pairOf(res, LOGIN_COOKIE))).toMatchObject({ email: EMAIL });
    for (const phone of phones) expect(await whoIs(site, phone)).toBeNull();
    expect(await whoIs(site, stranger)).toMatchObject({ email: "other@example.com" });
    expect((await ask("login", { body: { email: EMAIL, password: PASSWORD } })).status).toBe(400);
    expect((await ask("login", { body: { email: EMAIL, password: "a-new-password" } })).status).toBe(204);
  });

  it.each(["confirm", "reset"])("a password of 7 or 73 characters is refused before the link is used: %s", async (path) => {
    const { ask, account, emails } = setup();
    if (path === "reset") {
      await account();
      await ask("forgot", { body: { email: EMAIL } });
    } else {
      await ask("signup", { body: { email: EMAIL, password: PASSWORD, displayName: "Sam" } });
    }
    const { tokenHash } = emails.at(-1)!;
    for (const password of ["x".repeat(7), "x".repeat(73), undefined]) {
      const res = await ask(path, { body: { tokenHash, password } });
      expect([res.status, await res.json()]).toEqual([400, { code: "password", message: "Use 8 to 72 characters." }]);
    }
    expect((await ask(path, { body: { tokenHash, password: "x".repeat(8) } })).status).toBe(204);
  });

  it.each([[1, 204], [2, 500]])("ending the other logins fails %i time(s): %i", async (failures, status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ask, account, emails, site } = setup();
    const phone = await account();
    await ask("forgot", { body: { email: EMAIL } });
    const ending = vi.spyOn(site.people, "endAllSessions");
    for (let i = 0; i < failures; i++) ending.mockRejectedValueOnce(new Error("storage is down"));
    const res = await ask("reset", { body: { tokenHash: emails.at(-1)!.tokenHash, password: "a-new-password" } });
    expect([res.status, ending.mock.calls.length]).toEqual([status, 2]);
    expect(setCookie(res, LOGIN_COOKIE) !== "").toBe(status === 204);
    expect((await whoIs(site, phone)) === null).toBe(status === 204);
  });
});

describe("logging out", () => {
  it("logging out twice is still a 204", async () => {
    const { ask, account, logIn, site } = setup();
    const other = await account();
    const cookie = await logIn();
    for (const sent of [cookie, cookie, undefined, `${LOGIN_COOKIE}=nonsense`]) {
      const res = await ask("logout", { cookie: sent });
      expect(res.status).toBe(204);
      expect(setCookie(res, LOGIN_COOKIE)).toBe(`${LOGIN_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure`);
      expect(res.headers.get("Clear-Site-Data")).toBe('"cache"');
      expect(await whoIs(site, cookie)).toBeNull();
    }
    expect(await whoIs(site, other)).not.toBeNull();
  });
});

describe("Google", () => {
  const PROOF = { id: "11111111-1111-4111-8111-111111111111", email: EMAIL, suggestedName: "Sam Google" };

  it("someone whose account the login service lost is still the owner of their HQ", async () => {
    const { account, logins, get, googleCode, site } = setup();
    const before = (await whoIs(site, await account()))!;
    const hq = await site.hqs.create(before.id, "Made Up HQ");
    await logins.remove(before.id); // as when it is deleted in Supabase, or on a preview

    const { cookie, verifier } = await start(get);
    const back = await get(`callback?code=${googleCode(verifier, PROOF)}`, { cookie });
    const after = (await whoIs(site, pairOf(back, LOGIN_COOKIE)))!;
    expect(after).toMatchObject({ id: before.id, displayName: "Sam", supabaseId: PROOF.id });
    expect(await site.hqs.listFor(after)).toMatchObject([{ id: hq.id, role: "owner" }]);
  });

  it("coming back with Google stays the same person", async () => {
    const { get, googleCode, logins, site } = setup();
    for (let i = 0; i < 2; i++) {
      const { cookie, verifier } = await start(get);
      const back = await get(`callback?code=${googleCode(verifier, PROOF)}`, { cookie });
      expect((await whoIs(site, pairOf(back, LOGIN_COOKIE)))!.id).toBe(PROOF.id);
    }
    expect(await logins.isGone(PROOF.id)).toBe(false);
  });

  it("when the login service can't say whether the old account is gone, nobody is logged in and nothing is made", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { account, logins, get, googleCode, site } = setup();
    await account();
    vi.spyOn(logins, "isGone").mockRejectedValueOnce(new Error("no answer"));
    const { cookie, verifier } = await start(get);
    const back = await get(`callback?code=${googleCode(verifier, PROOF)}`, { cookie });
    expect([back.headers.get("Location"), setCookie(back, LOGIN_COOKIE)]).toEqual([FAILED, ""]);
    expect(await site.people.get(PROOF.id)).toBeNull();
  });

  /** Starts in one browser: what it holds afterwards. */
  async function start(get: ReturnType<typeof setup>["get"], query = "") {
    const res = await get(`google${query}`);
    const cookie = pairOf(res, GOOGLE_COOKIE);
    return { res, cookie, verifier: /f+\d+/.exec(cookie)![0] };
  }

  it("goes to Google and comes back logged in", async () => {
    const { get, site, googleCode } = setup();
    const { res, cookie, verifier } = await start(get);
    expect([res.status, res.headers.get("Location")]).toEqual([302, "https://accounts.google.test/start"]);
    expect(setCookie(res, GOOGLE_COOKIE)).toMatch(/; HttpOnly; SameSite=Lax; Path=\/api\/auth; Max-Age=600; Secure$/);

    const back = await get(`callback?code=${googleCode(verifier, PROOF)}`, { cookie });
    expect([back.status, back.headers.get("Location")]).toEqual([302, "/"]);
    expect(await whoIs(site, pairOf(back, LOGIN_COOKIE))).toMatchObject({ id: PROOF.id, displayName: "", suggestedName: "Sam Google" });
    expect(setCookie(back, GOOGLE_COOKIE)).toBe(`${GOOGLE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0; Secure`);
  });

  it("the invite code survives Google", async () => {
    const { get, googleCode } = setup();
    const { cookie, verifier } = await start(get, "?join=k7qm42xp");
    const back = await get(`callback?code=${googleCode(verifier, PROOF)}`, { cookie });
    expect(back.headers.get("Location")).toBe("/join/K7QM-42XP");
  });

  it("a join value that isn't a code is dropped", async () => {
    const { get, googleCode } = setup();
    for (const join of ["//evil.example", "https://evil.example", "/evil", "K7QM-42XP; Path=/", "%0d%0aX: y", ""]) {
      const { res, cookie, verifier } = await start(get, `?join=${encodeURIComponent(join)}`);
      expect(setCookie(res, GOOGLE_COOKIE)).not.toMatch(/evil|K7QM/);
      const back = await get(`callback?code=${googleCode(verifier, PROOF)}`, { cookie });
      expect([join, back.headers.get("Location")]).toEqual([join, "/"]);
      // Nor when it was put in the cookie, or in the address on the way back.
      const forged = await get(`callback?code=${googleCode(verifier, PROOF)}&join=//evil.example`, { cookie: `${GOOGLE_COOKIE}=${verifier}:${join.split(";")[0]}x` });
      expect([join, forged.headers.get("Location")]).toEqual([join, "/"]);
    }
  });

  it("Google coming back without our cookie goes to /?login=google-failed", async () => {
    const { get, googleCode, visitors } = setup();
    const { cookie, verifier } = await start(get);
    const code = googleCode(verifier, PROOF);
    const asked = visitors.length;
    for (const without of [undefined, `${GOOGLE_COOKIE}=`, `${GOOGLE_COOKIE}=short:`, `x${cookie}`]) {
      const back = await get(`callback?code=${code}`, { cookie: without });
      expect([back.status, back.headers.get("Location")]).toEqual([302, FAILED]);
      expect(setCookie(back, LOGIN_COOKIE)).toBe("");
      expect(setCookie(back, GOOGLE_COOKIE)).toMatch(/Max-Age=0/);
    }
    expect(visitors).toHaveLength(asked); // the code is still unused
    expect((await get(`callback?code=${code}`, { cookie })).headers.get("Location")).toBe("/");
  });

  it("someone else's callback link logs nobody in, even while this browser is on its way to Google", async () => {
    const { get, googleCode } = setup();
    const attacker = await start(get);
    const victim = await start(get);
    const code = googleCode(attacker.verifier, { ...PROOF, email: "attacker@example.com" });
    const back = await get(`callback?code=${code}`, { cookie: victim.cookie });
    expect(back.headers.get("Location")).toBe(FAILED);
    expect(setCookie(back, LOGIN_COOKIE)).toBe("");
    expect(setCookie(back, GOOGLE_COOKIE)).toMatch(/Max-Age=0/);
  });

  it("no code, or a failure of any kind, goes to /?login=google-failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { get } = setup();
    const { cookie } = await start(get);
    expect((await get("callback?error=access_denied", { cookie })).headers.get("Location")).toBe(FAILED);

    const request = () => new Request(`${HOST}/api/auth/callback?code=x`, { headers: { Cookie: cookie } });
    const broken = siteOver(memoryKV(), failsWith(() => new Error("down")));
    const noSettings = () => {
      throw new Error("SUPABASE_URL is not set");
    };
    for (const site of [() => broken, noSettings]) {
      const back = await makeAuthHandler(site)(request());
      expect([back.status, back.headers.get("Location")]).toEqual([302, FAILED]);
      expect(setCookie(back, GOOGLE_COOKIE)).toMatch(/Max-Age=0/);
    }
  });
});

describe("every auth address", () => {
  const POSTS = ["signup", "login", "confirm", "resend", "forgot", "reset", "logout"];
  const GETS = ["google", "callback"];

  it("refuses a change from another site before anything is done", async () => {
    const { ask, account, site, visitors } = setup();
    const cookie = await account();
    const asked = visitors.length;
    for (const path of POSTS) {
      for (const Origin of ["https://evil.test", "null"]) {
        const res = await ask(path, { cookie, headers: { Origin }, body: { email: EMAIL, password: PASSWORD } });
        expect([path, res.status, (await res.json()).code]).toEqual([path, 403, "origin"]);
        expect(res.headers.getSetCookie()).toEqual([]);
      }
    }
    expect(visitors).toHaveLength(asked);
    expect(await whoIs(site, cookie)).not.toBeNull();
    expect((await ask("login", { headers: { Origin: HOST }, body: { email: EMAIL, password: PASSWORD } })).status).toBe(204);
  });

  it("answers 405 for another method and 404 for another address", async () => {
    const { ask } = setup();
    const status = async (path: string, method: string) => [path, method, (await ask(path, { method })).status];
    for (const path of POSTS) for (const method of ["GET", "HEAD", "PUT", "DELETE"]) expect(await status(path, method)).toEqual([path, method, 405]);
    for (const path of GETS) for (const method of ["POST", "HEAD", "DELETE"]) expect(await status(path, method)).toEqual([path, method, 405]);
    for (const path of ["", "x", "login/x", "constructor", "toString", "__proto__", "%zz"]) {
      for (const method of ["GET", "POST"]) expect(await status(path, method)).toEqual([path, method, 404]);
    }
  });

  it("is never stored on the way", async () => {
    const { ask } = setup();
    for (const path of [...POSTS, "x"]) expect([path, (await ask(path)).headers.get("Cache-Control")]).toEqual([path, "private, no-store"]);
    for (const path of GETS) expect([path, (await ask(path, { method: "GET" })).headers.get("Cache-Control")]).toEqual([path, "private, no-store"]);
  });

  it("answers 400 for a body that isn't one", async () => {
    const { ask } = setup();
    for (const path of POSTS.filter((p) => p !== "logout")) for (const body of [undefined, [], "x", null]) {
      expect([path, (await ask(path, { body })).status]).toEqual([path, 400]);
    }
  });

  it("tells the login service who is asking, and an address of ours for its emails", async () => {
    const { ask, visitors } = setup();
    const body = { email: EMAIL };
    const forwarded = { "X-Forwarded-Host": "site.test, inner.test", "X-Forwarded-Proto": "https,http" };
    await ask("forgot", { body, headers: { "X-Forwarded-For": "203.0.113.7, 10.0.0.1" } });
    await ask("forgot", { body });
    await ask("forgot", { body, headers: { "X-Forwarded-For": "not an address" } });
    // Only Vercel is known to write this header itself; elsewhere anyone could send their own.
    await ask("forgot", { body, headers: forwarded });
    vi.stubEnv("VERCEL", "1");
    await ask("forgot", { body, headers: forwarded });
    for (const host of ["evil.test/x", "a@evil.test", "evil.test?x", "", "a b"]) await ask("forgot", { body, headers: { "X-Forwarded-Host": host } });
    expect(visitors).toEqual([
      { ip: "203.0.113.7", origin: HOST },
      { ip: "", origin: HOST },
      { ip: "", origin: HOST },
      { ip: "", origin: HOST },
      { ip: "", origin: "https://site.test" },
      ...Array(5).fill({ ip: "", origin: HOST }),
    ]);
  });

  it("an unexpected failure is a 500 that says nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = makeAuthHandler(() => siteOver(memoryKV(), failsWith(() => new Error("Supabase logIn failed: 503"))));
    for (const path of ["signup", "login", "confirm", "resend", "forgot", "reset"]) {
      const body = JSON.stringify({ email: EMAIL, password: PASSWORD, displayName: "Sam", tokenHash: "x" });
      const res = await handler(new Request(`${HOST}/api/auth/${path}`, { method: "POST", body }));
      expect([path, res.status, await res.json()]).toEqual([path, 500, { message: "Something went wrong" }]);
    }
  });
});
