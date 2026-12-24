import { PASSWORD } from "./types.js";

/** What to say about a password that can't be one. */
export const PASSWORD_PROBLEM = `Use ${PASSWORD.min} to ${PASSWORD.max} characters.`;

/** Supabase, which keeps the passwords, counts the shortest in letters and the longest in bytes. */
export function canBePassword(password: string): boolean {
  return [...password].length >= PASSWORD.min && new TextEncoder().encode(password).length <= PASSWORD.max;
}
