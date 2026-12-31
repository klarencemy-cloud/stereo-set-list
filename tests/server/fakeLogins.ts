import {
  checkPassword,
  confirmPage,
  LoginError,
  newPasswordPage,
  type Logins,
  type Visitor,
} from "../../netlify/functions/lib/logins.js";
import type { IsGone, LoginProof } from "../../netlify/functions/lib/people.js";

interface Account {
  proof: LoginProof;
  password: string;
  confirmed: boolean;
}

/** For tests about something else: the login service still has everyone. */
export const nobodyIsGone: IsGone = async () => false;

/**
 * A stand-in for Supabase Auth, in memory: accounts, the emails it would send, and Google. It answers by the rules of
 * supabaseLogins(), which logins.test.ts checks.
 */
export function fakeLogins() {
  const accounts = new Map<string, Account>();
  const links = new Map<string, { kind: "confirm" | "reset"; email: string }>();
  /** Codes Google gives out: each only works with the verifier of the browser that asked. */
  const codes = new Map<string, { verifier: string; proof: LoginProof }>();
  const emails: { to: string; url: string; tokenHash: string }[] = [];
  const visitors: Visitor[] = [];
  const joins: (string | undefined)[] = [];
  let made = 0;

  function send(kind: "confirm" | "reset", to: string, page: string) {
    const tokenHash = `token-hash-${++made}`;
    links.set(tokenHash, { kind, email: to });
    emails.push({ to, url: `${page}&token_hash=${tokenHash}`, tokenHash });
  }
  function useForPassword(kind: "confirm" | "reset", tokenHash: string, password: string): LoginProof {
    checkPassword(password);
    const link = links.get(tokenHash);
    if (link?.kind !== kind) throw new LoginError("link-ended");
    links.delete(tokenHash);
    const account = accounts.get(link.email)!;
    account.confirmed = true;
    account.password = password;
    return account.proof;
  }

  const logins: Logins = {
    async signUp(v, { email, password, displayName, join }) {
      visitors.push(v);
      joins.push(join);
      checkPassword(password);
      const known = accounts.get(email);
      if (known?.confirmed) return;
      // Someone still waiting to confirm keeps the first password, name and id: signing up again only sends a new link.
      if (!known) accounts.set(email, { proof: { id: crypto.randomUUID(), email, displayName }, password, confirmed: false });
      send("confirm", email, confirmPage(v, join));
    },
    async logIn(v, email, password) {
      visitors.push(v);
      const account = accounts.get(email);
      if (!account || account.password !== password) throw new LoginError("wrong");
      if (!account.confirmed) throw new LoginError("unconfirmed");
      return account.proof;
    },
    async resend(v, email, join) {
      visitors.push(v);
      joins.push(join);
      if (accounts.get(email)?.confirmed === false) send("confirm", email, confirmPage(v, join));
    },
    async confirm(v, tokenHash, password) {
      visitors.push(v);
      return useForPassword("confirm", tokenHash, password);
    },
    async sendReset(v, email) {
      visitors.push(v);
      if (accounts.has(email)) send("reset", email, newPasswordPage(v));
    },
    async resetPassword(v, tokenHash, password) {
      visitors.push(v);
      return useForPassword("reset", tokenHash, password);
    },
    async googleStart(v) {
      visitors.push(v);
      return { url: "https://accounts.google.test/start", verifier: `${++made}`.padStart(64, "f") };
    },
    async googleFinish(v, code, verifier) {
      visitors.push(v);
      const given = codes.get(code);
      if (given?.verifier !== verifier) throw new LoginError("link-ended");
      codes.delete(code);
      const { proof } = given;
      if (!accounts.has(proof.email)) accounts.set(proof.email, { proof, password: crypto.randomUUID(), confirmed: true });
      return proof;
    },
    async isGone(supabaseId) {
      return ![...accounts.values()].some(({ proof }) => proof.id === supabaseId);
    },
    async remove(supabaseId) {
      for (const [email, { proof }] of accounts) if (proof.id === supabaseId) accounts.delete(email);
    },
  };

  return {
    logins,
    emails,
    visitors,
    joins,
    /** Someone picked a Google account: the code Google sends their browser back with. */
    googleCode(verifier: string, proof: LoginProof): string {
      const code = `google-code-${++made}`;
      codes.set(code, { verifier, proof });
      return code;
    },
  };
}
