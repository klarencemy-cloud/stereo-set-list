/** Where what isn't one band's own is kept. In a file of its own, so that the stores under `repo.ts` can use it too. */
export const PEOPLE = "people/";
export const SESSIONS = "sessions/";
export const HQS = "hqs/";
export const INVITES = "invites/";

/**
 * `key` as an error, a log or a script may show it. An invite's key holds the code that lets someone in, and a login's
 * holds its hash, so of those only the prefix is shown.
 */
export const shownKey = (key: string): string => [INVITES, SESSIONS].find((secret) => key.startsWith(secret)) ?? key;
