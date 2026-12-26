import { ApiError, messageOf } from "./api";

/** Why something that needs the site didn't happen without signal. `toDo` is what was asked for: "log in". */
export const needConnection = (toDo: string) => `You need a connection to ${toDo}.`;

/** The site wasn't reached. */
export const noConnection = (e: unknown) => e instanceof ApiError && e.status === 0;

/** What to say when `toDo` failed: that it needs a connection, else the site's own reason. */
export function failureOf(e: unknown, toDo: string): string {
  return noConnection(e) ? needConnection(toDo) : messageOf(e, "Something went wrong. Try again.");
}

/** What went wrong, in the words to say. */
export class Told extends Error {}
/** For `useSend`: a Told says its own words, anything else the usual ones. */
export const explain = (e: unknown) => (e instanceof Told ? e.message : undefined);
