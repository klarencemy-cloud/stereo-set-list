import { isDate, isTime } from "../../../src/shared/calendar.js";
import { LIMITS } from "../../../src/shared/types.js";

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** The record changed since the client loaded it. `current` is what is stored now. */
export class ConflictError extends Error {
  current: unknown;
  constructor(message: string, current: unknown) {
    super(message);
    this.name = "ConflictError";
    this.current = current;
  }
}

export function checkString(field: string, v: unknown, max: number): string {
  if (typeof v !== "string") throw new ValidationError(`${field} must be text`);
  if (v.length > max) throw new ValidationError(`${field} is too long (max ${max} characters)`);
  return v;
}

/** A name that must be there: trimmed, 1 to `max` characters. */
export function checkName(field: string, v: unknown, max: number): string {
  const name = checkString(field, typeof v === "string" ? v.trim() : v, max);
  if (!name) throw new ValidationError(`${field} is required`);
  return name;
}

/** A random id as `crypto.randomUUID` and Supabase write them: nothing in it can reach another key. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The version the client loaded (its `updatedAt`), if it sent one. Empty means it doesn't know one. */
export function checkBaseVersion(input: unknown): string | undefined {
  const v = ((input ?? {}) as Record<string, unknown>).baseVersion;
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new ValidationError("baseVersion must be text");
  return v;
}

/**
 * Stops a save made from an out-of-date copy. A record stored before versions existed has no
 * version yet, so any base matches it; a client that sends no base skips the check (older clients).
 */
export function checkVersion(stored: string | undefined, base: string | undefined, what: string, current: unknown) {
  if (base !== undefined && stored && stored !== base) {
    throw new ConflictError(`Someone else changed this ${what}. Reload to see their changes.`, current);
  }
}

/** A new updatedAt, always later than `prev`, so two saves in the same millisecond still differ. */
export function nextStamp(prev?: string): string {
  const now = Date.now();
  const p = prev ? Date.parse(prev) : NaN;
  return new Date(Number.isFinite(p) && p >= now ? p + 1 : now).toISOString();
}

export function checkDate(field: string, v: unknown): string {
  if (!isDate(v)) throw new ValidationError(`${field} must be YYYY-MM-DD`);
  return v;
}

/** A start or an end: "" when there is none. */
export function checkTime(field: string, v: unknown): string {
  if (v !== "" && !isTime(v)) throw new ValidationError(`${field} must be empty or a time like 19:00`);
  return v;
}

export function checkLocation(v: unknown): string {
  return checkString("location", v, LIMITS.location).trim();
}
