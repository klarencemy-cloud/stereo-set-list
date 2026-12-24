import { ApiError, messageOf } from "./api";

/** Why something that needs the site didn't happen without signal. `toDo` is what was asked for: "log in". */
export const needConnection = (toDo: string) => `You need a connection to ${toDo}.`;

/** What to say when `toDo` failed: that it needs a connection, else the site's own reason. */
export function failureOf(e: unknown, toDo: string): string {
  return e instanceof ApiError && e.status === 0 ? needConnection(toDo) : messageOf(e, "Something went wrong. Try again.");
}
