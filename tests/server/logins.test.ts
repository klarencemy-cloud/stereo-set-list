import { makeAuthHandler } from "../../netlify/functions/auth.js";
import { siteOver } from "../../netlify/functions/lib/access.js";
import { memoryKV } from "../../netlify/functions/lib/kv.js";
import { LoginError, supabaseLogins, type Logins, type Visitor } from "../../netlify/functions/lib/logins.js";

const ENV = { SUPABASE_URL: "https://made-up.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_made_up" };
const VISITOR: Visitor = { ip: "203.0.113.7", origin: "https://band.test" };
const EMAIL = "sam@example.com";
const PASSWORD = "made-up-password";
const TOKEN_HASH = "made-up-token-hash";
const ACCESS_TOKEN = "made-up-access-token";
const REFRESH_TOKEN = "made-up-refresh-token";
const CODE = "made-up-google-code";
const VERIFIER = "f".repeat(112);
const JOIN = "K7QM-42XP";
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: EMAIL,
  aud: "authenticated",
  user_metadata: { display_name: "Sam", full_name: "Sam Google" },
};
const PROOF = { id: USER.id, email: EMAIL, displayName: "Sam", suggestedName: "Sam Google" };

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: Record<string, unknown>;
}
type Answer = { status: number; code?: string; body?: unknown };

/** A stand-in for Supabase Auth's web address. `answers` replaces what it says to the calls whose path starts so. */
function fakeAuth(answers: Record<string, Answer | Error> = {}) {
  const calls: Call[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const path = url.pathname.replace("/auth/v1", "");
    const text = await req.text();
    calls.push({ method: req.method, path, query: url.searchParams, headers: req.headers, body: text ? JSON.parse(text) : {} });
    const given = Object.entries(answers).find(([start]) => path.startsWith(start))?.[1];
    if (given instanceof Error) throw given;
    if (given) {
      // Supabase's own words can hold anything, so they must reach neither an answer nor a log.
      const body = given.body ?? { code: given.code, message: `Supabase says ${EMAIL} ${PASSWORD} ${TOKEN_HASH}` };
      return Response.json(body, { status: given.status, headers: { "X-Supabase-Api-Version": "2024-01-01" } });
    }
    if (path === "/logout") return new Response(null, { status: 204 });
    if (path === "/token" || path === "/verify") {
      return Response.json({ access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, token_type: "bearer", expires_in: 3600, user: USER });
    }
    if (path === "/signup" || path.startsWith("/admin/users/")) return Response.json(USER);
    return Response.json({});
  }) as typeof fetch;
  return { calls, logins: supabaseLogins(ENV, fetchFn) };
}

/** Every call there is, with what it asks Supabase for. */
const ALL: Record<Exclude<keyof Logins, "googleStart">, (l: Logins) => Promise<unknown>> = {
  signUp: (l) => l.signUp(VISITOR, { email: EMAIL, password: PASSWORD, displayName: "Sam", join: JOIN }),
  logIn: (l) => l.logIn(VISITOR, EMAIL, PASSWORD),
  resend: (l) => l.resend(VISITOR, EMAIL, JOIN),
  confirm: (l) => l.confirm(VISITOR, TOKEN_HASH, PASSWORD),
  sendReset: (l) => l.sendReset(VISITOR, EMAIL),
  resetPassword: (l) => l.resetPassword(VISITOR, TOKEN_HASH, PASSWORD),
  googleFinish: (l) => l.googleFinish(VISITOR, CODE, VERIFIER),
  isGone: (l) => l.isGone(USER.id),
  remove: (l) => l.remove(USER.id),
};
const SECRETS = [EMAIL, PASSWORD, TOKEN_HASH, ACCESS_TOKEN, REFRESH_TOKEN, CODE, VERIFIER, ENV.SUPABASE_SECRET_KEY, "Supabase says"];

/** Everything printed from now on, as text. */
function listen() {
  const printed: unknown[] = [];
  for (const level of ["error", "warn", "log", "info", "debug", "trace"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void printed.push(...args));
  }
  const seen = new Set<unknown>();
  // An error's own fields don't show in JSON, and its cause may be another one.
  const textOf = (v: unknown): string => {
    if (typeof v !== "object" || v === null || seen.has(v)) return String(v);
    seen.add(v);
    return Reflect.ownKeys(v).map((k) => `${String(k)}: ${textOf(Reflect.get(v, k))}`).join("\n");
  };
  return { text: () => (seen.clear(), printed.map(textOf).join("\n")) };
}

afterEach(() => vi.restoreAllMocks());

describe("supabaseLogins", () => {
  it.each(["SUPABASE_URL", "SUPABASE_SECRET_KEY"])("needs %s, whatever STORAGE_BACKEND says", (name) => {
    for (const STORAGE_BACKEND of [undefined, "blobs", "supabase"]) {
      expect(() => supabaseLogins({ ...ENV, STORAGE_BACKEND, [name]: "" })).toThrow(`${name} is not set`);
    }
  });

  it("every Supabase call carries the visitor's address", async () => {
    for (const [name, call] of Object.entries(ALL)) {
      const { calls, logins } = fakeAuth();
      await call(logins);
      expect(calls.length).toBeGreaterThan(0);
      for (const { path, headers } of calls) {
        // These two name an account by its id, on the site's own behalf: no visitor to count tries for.
        expect([name, path, headers.get("Sb-Forwarded-For")]).toEqual([name, path, ["isGone", "remove"].includes(name) ? null : VISITOR.ip]);
        expect([name, path, headers.get("apikey")]).toEqual([name, path, ENV.SUPABASE_SECRET_KEY]);
      }
    }
  });

  it("sends no address rather than an empty one", async () => {
    const { calls, logins } = fakeAuth();
    await logins.logIn({ ...VISITOR, ip: "" }, EMAIL, PASSWORD);
    expect(calls.map(({ headers }) => headers.has("Sb-Forwarded-For"))).toEqual([false, false]);
  });

  it("signing up sends the display name, and an email link that works in any browser", async () => {
    const { calls, logins } = fakeAuth();
    await ALL.signUp(logins);
    await ALL.resend(logins);
    await ALL.sendReset(logins);
    expect(calls.map(({ method, path, query }) => [method, path, query.get("redirect_to")])).toEqual([
      ["POST", "/signup", "https://band.test/confirm?from=email&join=K7QM-42XP"],
      ["POST", "/resend", "https://band.test/confirm?from=email&join=K7QM-42XP"],
      ["POST", "/recover", "https://band.test/new-password?from=email"],
    ]);
    expect(calls[0].body).toMatchObject({ email: EMAIL, password: PASSWORD, data: { display_name: "Sam" } });
    expect(calls[1].body).toMatchObject({ email: EMAIL, type: "signup" });
    // A code challenge would tie the link to this one call's own verifier, which nobody keeps.
    for (const { body } of calls) expect(body.code_challenge ?? null).toBeNull();
    await logins.resend(VISITOR, EMAIL);
    expect(calls.at(-1)!.query.get("redirect_to")).toBe("https://band.test/confirm?from=email");
  });

  it("logging in says who it is, and leave no Supabase login behind", async () => {
    const { calls, logins } = fakeAuth();
    expect(await ALL.logIn(logins)).toEqual(PROOF);
    expect(await ALL.googleFinish(logins)).toEqual(PROOF);
    expect(calls.map(({ path, query }) => [path, query.get("grant_type") ?? query.get("scope")])).toEqual([
      ["/token", "password"], ["/logout", "local"],
      ["/token", "pkce"], ["/logout", "local"],
    ]);
    expect(calls[2].body).toMatchObject({ auth_code: CODE, code_verifier: VERIFIER });
    for (const at of [1, 3]) expect(calls[at].headers.get("Authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it("signing up ends the login Supabase opens when it asks for no confirmation", async () => {
    const session = { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, token_type: "bearer", expires_in: 3600, user: USER };
    const { calls, logins } = fakeAuth({ "/signup": { status: 200, body: session } });
    await ALL.signUp(logins);
    expect(calls.map(({ path }) => path)).toEqual(["/signup", "/logout"]);
  });

  it("a failed goodbye to Supabase doesn't undo the login", async () => {
    listen();
    for (const answer of [{ status: 500 }, { status: 403, code: "bad_jwt" }, new TypeError("fetch failed")]) {
      expect(await ALL.logIn(fakeAuth({ "/logout": answer }).logins)).toEqual(PROOF);
    }
  });

  // Confirming too: Supabase keeps the password an address was first signed up with, which may be a stranger's.
  it.each([["confirm", "email"], ["resetPassword", "recovery"]] as const)("%s checks the link, then sets the password with our own key", async (name, type) => {
    const { calls, logins } = fakeAuth();
    expect(await ALL[name](logins)).toEqual(PROOF);
    expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /verify", `PUT /admin/users/${USER.id}`, "POST /logout"]);
    expect(calls[0].body).toMatchObject({ token_hash: TOKEN_HASH, type });
    expect(calls[1].body).toEqual({ password: PASSWORD });
    expect(calls[1].headers.get("apikey")).toBe(ENV.SUPABASE_SECRET_KEY);
    expect(calls[1].headers.get("Authorization") ?? "").not.toContain(ACCESS_TOKEN);
    expect(calls[2].query.get("scope")).toBe("local");
    expect(calls[2].headers.get("Authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it("a password that is too short or too long never reaches Supabase", async () => {
    const { calls, logins } = fakeAuth();
    // Supabase counts the longest in bytes: 37 of these letters are 74.
    for (const password of ["", "x".repeat(7), "x".repeat(73), "é".repeat(37)]) {
      await expect(logins.resetPassword(VISITOR, TOKEN_HASH, password)).rejects.toMatchObject({ problem: "password" });
      await expect(logins.confirm(VISITOR, TOKEN_HASH, password)).rejects.toMatchObject({ problem: "password" });
      await expect(logins.signUp(VISITOR, { email: EMAIL, password, displayName: "Sam" })).rejects.toMatchObject({ problem: "password" });
    }
    expect(calls).toEqual([]);
    for (const password of ["x".repeat(8), "x".repeat(72), "é".repeat(36)]) await logins.resetPassword(VISITOR, TOKEN_HASH, password);
  });

  it("Google gets our callback address, and the verifier is for the browser to keep", async () => {
    const { calls, logins } = fakeAuth();
    const { url, verifier } = await logins.googleStart(VISITOR);
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin + pathname).toBe("https://made-up.supabase.co/auth/v1/authorize");
    expect(searchParams.get("provider")).toBe("google");
    expect(searchParams.get("redirect_to")).toBe("https://band.test/api/auth/callback");
    expect(searchParams.get("code_challenge_method")).toBe("s256");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    expect(searchParams.get("code_challenge")).toBe(Buffer.from(digest).toString("base64url"));
    expect(url).not.toContain(verifier);
    expect((await logins.googleStart(VISITOR)).verifier).not.toBe(verifier);
    expect(calls).toEqual([]); // only an address is made
  });

  it("removing an account that is already gone is fine", async () => {
    const { calls, logins } = fakeAuth();
    await logins.remove(USER.id);
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: `/admin/users/${USER.id}` });
    await fakeAuth({ "/admin": { status: 404, code: "user_not_found" } }).logins.remove(USER.id);
    await expect(fakeAuth({ "/admin": { status: 503 } }).logins.remove(USER.id)).rejects.toThrow("503");
  });

  it("an account is gone only when Supabase says so", async () => {
    const { calls, logins } = fakeAuth();
    expect(await logins.isGone(USER.id)).toBe(false);
    expect(calls).toMatchObject([{ method: "GET", path: `/admin/users/${USER.id}` }]);
    expect(await fakeAuth({ "/admin": { status: 404, code: "user_not_found" } }).logins.isGone(USER.id)).toBe(true);
    for (const answer of [{ status: 503 }, { status: 401 }, { status: 404 }, new Error("no answer")]) {
      await expect(fakeAuth({ "/admin": answer }).logins.isGone(USER.id)).rejects.toThrow("failed to look for an account");
    }
  });

  it.each([
    ["logIn", 400, "invalid_credentials", "wrong"],
    ["logIn", 400, "email_not_confirmed", "unconfirmed"],
    ["logIn", 400, "user_banned", "wrong"], // said before the password is checked
    ["logIn", 429, "over_request_rate_limit", "too-many"],
    ["confirm", 403, "otp_expired", "link-ended"],
    ["confirm", 429, "over_request_rate_limit", "too-many"],
    ["resetPassword", 403, "otp_expired", "link-ended"],
    ["resetPassword", 404, "user_not_found", "link-ended"],
    ["googleFinish", 400, "bad_code_verifier", "link-ended"],
    ["googleFinish", 404, "flow_state_not_found", "link-ended"],
    ["signUp", 422, "weak_password", "password"],
    ["signUp", 400, "validation_failed", "email"],
    ["signUp", 429, "over_request_rate_limit", "too-many"],
    ["resend", 429, "over_request_rate_limit", "too-many"],
    ["sendReset", 429, "over_request_rate_limit", "too-many"],
  ] as const)("%s: %i %s is %s", async (name, status, code, problem) => {
    const error = await ALL[name](fakeAuth({ "/": { status, code } }).logins).catch((e) => e);
    expect(error).toBeInstanceOf(LoginError);
    expect((error as LoginError).problem).toBe(problem);
  });

  it("a password Supabase finds too weak is said to be the password's fault", async () => {
    for (const name of ["confirm", "resetPassword"] as const) {
      const { calls, logins } = fakeAuth({ "/admin": { status: 422, code: "weak_password" } });
      await expect(ALL[name](logins)).rejects.toMatchObject({ problem: "password" });
      expect(calls.at(-1)!.path).toBe("/logout");
    }
  });

  // These come only once Supabase has found the account and tries to send it an email.
  it.each([
    [429, "over_email_send_rate_limit"],
    [400, "email_address_invalid"],
    [400, "email_address_not_authorized"],
    [422, "user_already_exists"],
    [500, "unexpected_failure"],
    [504, "request_timeout"],
  ])("%i %s is never told, since it would show whether the address has an account", async (status, code) => {
    const logs = listen();
    for (const name of ["signUp", "resend", "sendReset"] as const) {
      await expect(ALL[name](fakeAuth({ "/": { status, code } }).logins)).resolves.toBeUndefined();
    }
    expect(logs.text()).toContain(String(status)); // but it is written down
  });

  it("a failure nobody caused is not a login problem", async () => {
    for (const [name, call] of Object.entries(ALL)) {
      for (const answer of [{ status: 503 }, { status: 520 }, { status: 525 }, { status: 530 }, { status: 401, code: "no_authorization" }, new TypeError("fetch failed")]) {
        const error = await call(fakeAuth({ "/": answer }).logins).catch((e) => e);
        expect([name, error instanceof Error, error instanceof LoginError]).toEqual([name, true, false]);
      }
    }
  });
});

it("no email address or token is ever logged", async () => {
  const logs = listen();
  const answers: (Answer | Error)[] = [
    ...[400, 401, 403, 404, 422, 429, 500, 503].flatMap((status) =>
      ["invalid_credentials", "over_email_send_rate_limit", "weak_password", "otp_expired", `odd ${EMAIL}`].map((code) => ({ status, code })),
    ),
    { status: 200, body: { odd: EMAIL } },
    { status: 200, body: "not what it should be" },
    Object.assign(new TypeError(`fetch failed for ${EMAIL} ${TOKEN_HASH}`), { cause: new Error(`${PASSWORD} ${CODE}`) }),
  ];
  const bodies = {
    signup: { email: EMAIL, password: PASSWORD, displayName: "Sam" },
    login: { email: EMAIL, password: PASSWORD },
    confirm: { tokenHash: TOKEN_HASH, password: PASSWORD },
    resend: { email: EMAIL },
    forgot: { email: EMAIL },
    reset: { tokenHash: TOKEN_HASH, password: PASSWORD },
  };
  let failures = 0;
  for (const answer of answers) {
    for (const path of ["/", "/logout", "/admin"]) {
      const handler = makeAuthHandler(() => siteOver(memoryKV(), fakeAuth({ [path]: answer }).logins));
      const requests = Object.entries(bodies).map(
        ([name, body]) => new Request(`https://band.test/api/auth/${name}`, { method: "POST", body: JSON.stringify(body) }),
      );
      requests.push(new Request(`https://band.test/api/auth/callback?code=${CODE}`, { headers: { Cookie: `stereo-set-google=${VERIFIER}:` } }));
      for (const req of requests) {
        const res = await handler(req);
        if (res.status >= 400) failures++;
        const said = `${await res.text()} ${res.headers.get("Location")}`;
        for (const secret of SECRETS) expect(said).not.toContain(secret);
      }
    }
  }
  expect(failures).toBeGreaterThan(100);
  expect(logs.text()).toMatch(/503/); // the spies really hear the failures
  for (const secret of SECRETS) expect(logs.text()).not.toContain(secret);
});
