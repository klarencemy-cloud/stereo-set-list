/** An HQ's rules, shared by the screens (what to offer) and the server (what to allow). */

export type Role = "owner" | "admin" | "member";
export const ROLE_NAMES: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };
export type HqAction = "rename" | "changeCover" | "delete" | "restore" | "makeAdmin" | "takeAdmin" | "handOver";

/** Everything else an admin may do too. */
const OWNER_ONLY: readonly HqAction[] = ["takeAdmin", "handOver"];

export function can(role: Role, action: HqAction): boolean {
  return role === "owner" || (role === "admin" && !OWNER_ONLY.includes(action));
}

/** What the HQ page offers this role under "This HQ", in that order. The owner hands the HQ over instead of leaving. */
export type HqChoice = "rename" | "handOver" | "leave" | "delete";
export const hqChoices = (role: Role): HqChoice[] =>
  (["rename", "handOver", "leave", "delete"] as const).filter((choice) => (choice === "leave" ? role !== "owner" : can(role, choice)));

/** Removing a member goes with making admins, removing an admin with taking admin away. */
export function canRemove(by: Role, target: Role): boolean {
  if (target === "owner") return false;
  return can(by, target === "admin" ? "takeAdmin" : "makeAdmin");
}

export const CODE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // nothing that looks like something else
const CODE = new RegExp(`^[${CODE_LETTERS}]{8}$`);

/** A typed invite code as "K7QM-42XP", or null when it can't be a code. Case, spaces and dashes don't matter. */
export function tidyInviteCode(typed: string): string | null {
  const letters = typed.replace(/[\s-]/g, "").toUpperCase();
  return CODE.test(letters) ? `${letters.slice(0, 4)}-${letters.slice(4)}` : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysIn = (ms: number) => (ms === DAY_MS ? "one day" : `${ms / DAY_MS} days`);
export const INVITE_MS = DAY_MS;
export const INVITE_TIME = daysIn(INVITE_MS);
export const RESTORE_MS = 30 * DAY_MS;
export const RESTORE_TIME = daysIn(RESTORE_MS);
export const restoreEnds = (deletedAt: number) => new Date(deletedAt + RESTORE_MS);

export interface HqSummary {
  id: string;
  name: string;
  cover: string;
  role: Role;
  deleted?: { until: string; canRestore: boolean };
}
export interface HqDetails extends HqSummary {
  members: { id: string; name: string; role: Role; isYou: boolean }[];
  invite: { code: string; expiresAt: string } | null;
}
export interface InviteView {
  hqId: string;
  hqName: string;
  invitedBy: string;
  members: number;
  hasCover: boolean;
}
export interface Me {
  id: string;
  displayName: string;
  suggestedName: string;
  email: string;
  hqs: HqSummary[];
}

/** The HQs this person can go to from `current` (null: none is open): theirs, without it and the deleted ones. */
export function otherHqs(me: Me, current: string | null): HqSummary[] {
  return me.hqs.filter((hq) => hq.id !== current && !hq.deleted);
}
