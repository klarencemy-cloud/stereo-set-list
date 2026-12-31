import { createHash, randomBytes } from "node:crypto";
import { LIMITS } from "../../../src/shared/types.js";
import { PEOPLE, SESSIONS } from "./keys.js";
import type { KV } from "./kv.js";
import { modify, readAll, readJson, writeJson } from "./records.js";
import { checkName, NotFoundError, UUID, ValidationError } from "./checks.js";

/** What a login proves about someone. `id` is their Supabase user id, and Supabase has checked that the email is theirs. */
export interface LoginProof {
  id: string;
  email: string;
  displayName?: string;
  suggestedName?: string;
}

/** Whether the login service no longer has the account with this id. Throws when it can't say. */
export type IsGone = (supabaseId: string) => Promise<boolean>;

export interface Person {
  /** Their first Supabase user id. It never changes: HQs, logins and what a phone keeps all name them by it. */
  id: string;
  /** Their Supabase user id now, when Supabase lost the first one and made them another. */
  supabaseId?: string;
  email: string;
  /** "" until they have picked one. */
  displayName: string;
  suggestedName: string;
  hqIds: string[];
}

/** One login on one phone. `hash` is the SHA-256 of its token, which is never stored. */
export interface Session {
  personId: string;
  hash: string;
  startedAt: number;
}

export const SESSION_MS = 400 * 24 * 60 * 60 * 1000;

/** A login older than this is renewed when it is used, so that only one nobody uses runs out. */
const RENEW_MS = 30 * 24 * 60 * 60 * 1000;

/** 32 random bytes in base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Who they are to Supabase. */
export const supabaseIdOf = ({ id, supabaseId }: Person) => supabaseId ?? id;

const personKey = (id: string) => `${PEOPLE}${id}`;
const sessionsOf = (personId: string) => `${SESSIONS}${personId}/`;
const sessionKey = (personId: string, hash: string) => `${sessionsOf(personId)}${hash}`;
/** Whose login a cookie value says it is. Only `findSession` tells whether that is true. */
export const personIdIn = (cookieValue: string) => cookieValue.split(".")[0];
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export const checkDisplayName = (name: unknown) => checkName("display name", name, LIMITS.displayName);

/** A name a login came with, tidied; "" when there is none or it can't be used. */
function proofName(name: string | undefined): string {
  try {
    return checkDisplayName(name);
  } catch (e) {
    if (e instanceof ValidationError) return "";
    throw e;
  }
}

export function makePeople(kv: KV, now: () => number = Date.now) {
  const isOld = (s: Session) => now() - s.startedAt > SESSION_MS;

  /** The changed record, or null when there is no such person. `change` returns null to leave it alone. */
  const update = (id: string, change: (p: Person) => Person | null) => modify<Person>(kv, personKey(id), change);

  async function updateExisting(id: string, change: (p: Person) => Person | null): Promise<Person> {
    const person = await update(id, change);
    if (!person) throw new NotFoundError("person not found");
    return person;
  }

  /** Someone we know under another id than this login's: from an earlier login with it, or by email if theirs is gone. */
  async function knownOtherwise({ id, email }: LoginProof, isGone: IsGone): Promise<Person | null> {
    const everyone = await readAll<Person>(kv, PEOPLE);
    const known = everyone.find((p) => p.supabaseId === id);
    if (known) return known;
    // Whoever has the most HQs first, so that an empty account can't stand in the way of one with a band.
    const sameEmail = everyone.filter((p) => p.email === email).sort((a, b) => b.hqIds.length - a.hqIds.length);
    for (const p of sameEmail) if (await isGone(supabaseIdOf(p))) return p;
    return null;
  }

  const deleteAll = async (keys: string[]) => void (await Promise.all(keys.map((k) => kv.delete(k))));
  const endSession = (s: Session) => kv.delete(sessionKey(s.personId, s.hash));

  const endAllSessions = async (personId: string) => deleteAll(await kv.list(sessionsOf(personId)));

  return {
    /**
     * The person this login is for: created on their first one, later ones update only the email. `isGone` says whether
     * the login service has lost an account, as when it was deleted there or on a preview: whoever then logs in with
     * the same email is the same person, and their earlier logins end. When it can't say, it throws and nothing changes,
     * because a second person made now would stay.
     */
    async ensure(proof: LoginProof, isGone: IsGone): Promise<Person> {
      const { id, email, displayName, suggestedName } = proof;
      const known = await update(id, (p) => (p.email === email ? null : { ...p, email }));
      if (known) return known;
      const earlier = await knownOtherwise(proof, isGone);
      if (earlier) {
        // Listed before looking again: a login at the same moment may have done all this, and its own session must stay.
        const sessions = await kv.list(sessionsOf(earlier.id));
        const current = await readJson<Person>(kv, personKey(earlier.id));
        // Ended first, so that when it fails the next try does it again.
        if (current && supabaseIdOf(current) !== id) await deleteAll(sessions);
        const kept = await update(earlier.id, (p) => (p.supabaseId === id && p.email === email ? null : { ...p, email, supabaseId: id }));
        if (kept) return kept;
      }
      const person: Person = {
        id,
        email,
        displayName: proofName(displayName),
        suggestedName: proofName(suggestedName),
        hqIds: [],
      };
      await writeJson(kv, personKey(id), person);
      return person;
    },

    get: (id: string): Promise<Person | null> => readJson<Person>(kv, personKey(id)),

    async setDisplayName(id: string, name: unknown): Promise<Person> {
      const displayName = checkDisplayName(name);
      return updateExisting(id, (p) => ({ ...p, displayName }));
    },

    async addHq(id: string, hqId: string): Promise<void> {
      await updateExisting(id, (p) => (p.hqIds.includes(hqId) ? null : { ...p, hqIds: [...p.hqIds, hqId] }));
    },

    async dropHq(id: string, hqId: string): Promise<void> {
      await update(id, (p) => (p.hqIds.includes(hqId) ? { ...p, hqIds: p.hqIds.filter((h) => h !== hqId) } : null));
    },

    /** Starts a login and returns the cookie value for it, "<personId>.<token>". */
    async startSession(personId: string): Promise<string> {
      const token = randomBytes(32).toString("base64url");
      const session: Session = { personId, hash: hashOf(token), startedAt: now() };
      await writeJson(kv, sessionKey(personId, session.hash), session);
      return `${personId}.${token}`;
    },

    /** The login a cookie value belongs to, or null. A storage failure throws: it doesn't mean "logged out". */
    async findSession(cookieValue: string): Promise<Session | null> {
      const [personId = "", token = "", ...rest] = cookieValue.split(".");
      // Both halves are checked before a key is built from them.
      if (rest.length || !UUID.test(personId) || !TOKEN.test(token)) return null;
      const session = await readJson<Session>(kv, sessionKey(personId, hashOf(token)));
      return session && !isOld(session) ? session : null;
    },

    /**
     * Starts the 400 days again for a login over 30 days old, under the same cookie value. Resolves whether the cookie
     * is to be sent again: not for one that isn't due, or that was ended meanwhile, which stays ended.
     */
    async renewSession(s: Session): Promise<boolean> {
      const isDue = ({ startedAt }: Session) => now() - startedAt > RENEW_MS;
      if (!isDue(s)) return false;
      // Null when it is no longer there. One that another request has just renewed is left as it is.
      return (await modify<Session>(kv, sessionKey(s.personId, s.hash), (cur) => (isDue(cur) ? { ...cur, startedAt: now() } : null))) !== null;
    },

    endSession,
    endAllSessions,

    async clearOldSessions(): Promise<void> {
      const old = (await readAll<Session>(kv, SESSIONS)).filter(isOld);
      await Promise.all(old.map(endSession));
    },

    /**
     * Their record goes first. If that fails they are still logged in and can try again; if ending their logins fails,
     * all that is left is logins of nobody, which open nothing, say nothing about them, and are cleared once too old.
     * The other way round, a failure would leave their email and name with nobody logged in to try again.
     */
    async remove(id: string): Promise<void> {
      await kv.delete(personKey(id));
      await endAllSessions(id);
    },
  };
}

export type People = ReturnType<typeof makePeople>;
