import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { canBePassword, PASSWORD_PROBLEM } from "../../../src/shared/password.js";
import { HttpError } from "./http.js";
import type { LoginProof } from "./people.js";
import { setting, type Env } from "./settings.js";

const MESSAGES = {
  wrong: "That email and password don't match. Try again.",
  unconfirmed: "Check your email first. We sent you a link.",
  "too-many": "Too many tries. Wait a few minutes and try again.",
  "link-ended": "This link has ended. Ask for a new one.",
  password: PASSWORD_PROBLEM,
  email: "That doesn't look like an email address.",
};
export type LoginProblem = keyof typeof MESSAGES;

/** Something the person logging in can put right. Never a 401: that means "this phone is logged out" and wipes its saved songs. */
export class LoginError extends HttpError {
  constructor(readonly problem: LoginProblem) {
    super(problem === "too-many" ? 429 : 400, MESSAGES[problem], { code: problem });
    this.name = "LoginError";
  }
}

/** Who is asking: `ip` is "" when it isn't known, `origin` is the address of the site they are on, for email links. */
export interface Visitor {
  ip: string;
  origin: string;
}

/**
 * The service that checks passwords and sends emails. It only proves who someone is; the login itself is ours (people.ts).
 * signUp, resend and sendReset end the same way whether or not the address has an account.
 */
export interface Logins {
  signUp(v: Visitor, p: { email: string; password: string; displayName: string; join?: string }): Promise<void>;
  logIn(v: Visitor, email: string, password: string): Promise<LoginProof>;
  resend(v: Visitor, email: string, join?: string): Promise<void>;
  /** Sets the password too: Supabase keeps the one an address was first signed up with, which may be a stranger's. */
  confirm(v: Visitor, tokenHash: string, password: string): Promise<LoginProof>;
  sendReset(v: Visitor, email: string): Promise<void>;
  resetPassword(v: Visitor, tokenHash: string, password: string): Promise<LoginProof>;
  /** Where to send the browser, and the secret it must bring back for googleFinish. */
  googleStart(v: Visitor): Promise<{ url: string; verifier: string }>;
  googleFinish(v: Visitor, code: string, verifier: string): Promise<LoginProof>;
  /** Whether there is no such account any more. Throws when the service can't say. */
  isGone(loginId: string): Promise<boolean>;
  remove(loginId: string): Promise<void>;
}

export function checkPassword(password: string): void {
  if (!canBePassword(password)) throw new LoginError("password");
}

// The pages email links open. There is always a query, because Supabase's email templates add "&token_hash=..." to it.
export const confirmPage = (v: Visitor, join?: string) => `${v.origin}/confirm?from=email${join ? `&join=${join}` : ""}`;
export const newPasswordPage = (v: Visitor) => `${v.origin}/new-password?from=email`;

/** What each of Supabase's error codes means to the person, for one kind of request. Any other is nobody's fault but ours. */
type Problems = Record<string, LoginProblem>;
const TOO_MANY: Problems = { over_request_rate_limit: "too-many" };
/** A wrong password is noticed before an unconfirmed address, but a blocked account before the password. */
const LOG_IN: Problems = {
  ...TOO_MANY,
  invalid_credentials: "wrong",
  validation_failed: "wrong",
  user_banned: "wrong",
  email_not_confirmed: "unconfirmed",
};
const LINK: Problems = {
  ...TOO_MANY,
  otp_expired: "link-ended",
  validation_failed: "link-ended",
  user_banned: "link-ended",
  user_not_found: "link-ended",
};
const NEW_PASSWORD: Problems = { weak_password: "password", validation_failed: "password" };
/** Only what Supabase says before it looks for the account. The password's length is checked here first, so the rest is the address. */
const SEND_EMAIL: Problems = { ...TOO_MANY, weak_password: "password", validation_failed: "email" };
const GOOGLE: Problems = {
  ...LINK,
  bad_code_verifier: "link-ended",
  flow_state_not_found: "link-ended",
  flow_state_expired: "link-ended",
};
/** Answers that everyone gets alike: Supabase can't be reached (520 to 530 are Cloudflare's), is down, or refuses our key. */
const sameForAll = (status: number) => [0, 401, 502, 503].includes(status) || (status >= 520 && status <= 530);

const CODE = /^[a-z0-9_]{1,60}$/;

/** What went wrong, safe to log: Supabase's own message may hold an email address, so only its status and code are kept. */
function failure(doing: string, e: unknown): { status: number; code: string; error: Error } {
  const { status, code } = (e ?? {}) as { status?: unknown; code?: unknown };
  const number = typeof status === "number" ? status : 0;
  const word = typeof code === "string" && CODE.test(code) ? code : "";
  return { status: number, code: word, error: new Error(`Supabase login service failed to ${doing}: ${number || "no answer"} ${word}`.trim()) };
}

type Failed = { error: unknown };
type DataOf<A> = A extends { data: infer D; error: null } ? D : never;

/** The answer's data, or throws: a LoginError when `problems` knows the code, else an error that is safe to log. */
async function ask<A extends Failed & { data: unknown }>(doing: string, problems: Problems, asking: Promise<A>): Promise<DataOf<A>> {
  let caught: unknown;
  try {
    const { data, error } = await asking;
    if (!error) return data as DataOf<A>;
    caught = error;
  } catch (e) {
    caught = e;
  }
  const { code, error } = failure(doing, caught);
  throw Object.hasOwn(problems, code) ? new LoginError(problems[code]) : error;
}

/**
 * For what sends an email. Supabase only tries to send one when the address has an account waiting for it, so its limit
 * per address, or a failure to send, would show that it has. Those are logged, and the person is told nothing.
 */
async function askQuietly(doing: string, asking: Promise<Failed>): Promise<void> {
  const caught = await asking.then(({ error }) => error, (e: unknown) => e);
  if (!caught) return;
  const { status, code, error } = failure(doing, caught);
  if (Object.hasOwn(SEND_EMAIL, code)) throw new LoginError(SEND_EMAIL[code]);
  if (sameForAll(status)) throw error;
  console.error(error);
}

/** Whether Supabase's answer about one account is that there is none. Any other failure throws. */
async function isMissing(doing: string, asking: Promise<Failed>): Promise<boolean> {
  const { error: caught } = await asking;
  if (!caught) return false;
  const { code, error } = failure(doing, caught);
  if (code !== "user_not_found") throw error;
  return true;
}

/** Who Supabase says it is. The names are what they typed when signing up, or their Google account's. */
function proofOf(user: User | null | undefined): LoginProof {
  if (!user?.id || !user.email) throw new Error("Supabase login service named nobody");
  const { display_name, full_name, name } = user.user_metadata ?? {};
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
  return { id: user.id, email: user.email, displayName: text(display_name), suggestedName: text(full_name) ?? text(name) };
}

/** Where a client keeps the verifier it makes, and looks for the one it needs. */
const STORAGE_KEY = "google";
const VERIFIER_KEY = `${STORAGE_KEY}-code-verifier`;

/** Logins over Supabase Auth. Errors never hold an email address, a password or a token. */
export function supabaseLogins(env: Env = process.env, fetchFn: typeof fetch = fetch): Logins {
  const url = setting(env, "SUPABASE_URL");
  const secretKey = setting(env, "SUPABASE_SECRET_KEY");

  /** A new client for each call, so that no two people ever share one. `kept` is only for Google. */
  function client(ip: string, kept?: Map<string, string>): SupabaseClient {
    return createClient(url, secretKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        // With "pkce" an email link would only work together with a verifier that this client made and nobody kept.
        flowType: kept ? "pkce" : "implicit",
        // The client only uses a storage of ours when told to persist. This one lasts as long as `kept`: one call.
        ...(kept
          ? {
              persistSession: true,
              storageKey: STORAGE_KEY,
              storage: {
                getItem: (k: string) => kept.get(k) ?? null,
                setItem: (k: string, v: string) => void kept.set(k, v),
                removeItem: (k: string) => void kept.delete(k),
              },
            }
          : { persistSession: false }),
      },
      // Supabase limits tries per address. Without this header they would all seem to come from our server.
      global: { fetch: fetchFn, headers: ip ? { "Sb-Forwarded-For": ip } : {} },
    });
  }

  /** Runs `work`, then ends the login Supabase opened for it: ours takes its place. */
  async function briefly<T>(db: SupabaseClient, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } finally {
      await db.auth.signOut({ scope: "local" }).catch(() => {});
    }
  }

  /** Opens the link of an email, and makes `password` the password of the account it is for. */
  function openLink(v: Visitor, type: "email" | "recovery", tokenHash: string, password: string): Promise<LoginProof> {
    checkPassword(password); // first, because looking at the link uses it up
    const db = client(v.ip);
    return briefly(db, async () => {
      const proof = proofOf((await ask("open a link", LINK, db.auth.verifyOtp({ token_hash: tokenHash, type }))).user);
      await ask("set a password", NEW_PASSWORD, db.auth.admin.updateUserById(proof.id, { password }));
      return proof;
    });
  }

  return {
    async signUp(v, { email, password, displayName, join }) {
      checkPassword(password);
      const db = client(v.ip);
      const options = { emailRedirectTo: confirmPage(v, join), data: { display_name: displayName } };
      // Supabase only opens a login here when it is set to ask for no confirmation.
      await briefly(db, () => askQuietly("sign up", db.auth.signUp({ email, password, options })));
    },

    async logIn(v, email, password) {
      const db = client(v.ip);
      return briefly(db, async () => proofOf((await ask("log in", LOG_IN, db.auth.signInWithPassword({ email, password }))).user));
    },

    async resend(v, email, join) {
      const { auth } = client(v.ip);
      await askQuietly("resend", auth.resend({ type: "signup", email, options: { emailRedirectTo: confirmPage(v, join) } }));
    },

    confirm: async (v, tokenHash, password) => openLink(v, "email", tokenHash, password),

    async sendReset(v, email) {
      const { auth } = client(v.ip);
      await askQuietly("send a reset", auth.resetPasswordForEmail(email, { redirectTo: newPasswordPage(v) }));
    },

    resetPassword: async (v, tokenHash, password) => openLink(v, "recovery", tokenHash, password),

    async googleStart(v) {
      const kept = new Map<string, string>();
      const options = { redirectTo: `${v.origin}/api/auth/callback`, skipBrowserRedirect: true };
      const { url: start } = await ask("start Google", {}, client(v.ip, kept).auth.signInWithOAuth({ provider: "google", options }));
      const verifier: unknown = JSON.parse(kept.get(VERIFIER_KEY) ?? "null");
      if (!start || typeof verifier !== "string") throw new Error("Supabase login service gave no way to Google");
      return { url: start, verifier };
    },

    async googleFinish(v, code, verifier) {
      const db = client(v.ip, new Map([[VERIFIER_KEY, JSON.stringify(verifier)]]));
      return briefly(db, async () => proofOf((await ask("finish Google", GOOGLE, db.auth.exchangeCodeForSession(code))).user));
    },

    isGone: (loginId) => isMissing("look for an account", client("").auth.admin.getUserById(loginId)),

    async remove(loginId) {
      await isMissing("remove an account", client("").auth.admin.deleteUser(loginId)); // already gone is fine: a second try can finish
    },
  };
}
