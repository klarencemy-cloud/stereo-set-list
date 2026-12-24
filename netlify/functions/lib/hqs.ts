import { randomInt } from "node:crypto";
import {
  can,
  canRemove,
  CODE_LETTERS,
  INVITE_MS,
  RESTORE_MS,
  tidyInviteCode,
  type HqAction,
  type HqDetails,
  type HqSummary,
  type InviteView,
  type Role,
} from "../../../src/shared/hq.js";
import { LIMITS } from "../../../src/shared/types.js";
import { HttpError } from "./http.js";
import { HQS, INVITES } from "./keys.js";
import type { KV } from "./kv.js";
import type { People, Person } from "./people.js";
import { modify, readAll, readJson, writeJson } from "./records.js";
import { checkName, NotFoundError, UUID, ValidationError } from "./repo.js";
import { hqDataPrefix } from "./scopedKV.js";

export interface HqRecord {
  id: string;
  name: string;
  /** The band cover photo's id, or "". */
  cover: string;
  createdAt: string;
  deletedAt?: string;
  members: { id: string; role: Role; joinedAt: string }[];
  /** `by` is a person id; names are read from people. */
  invite?: { code: string; by: string; expiresAt: string };
}

/** Which HQ a code is for. Only the HQ's own record says whether the code works. */
interface InvitePointer {
  code: string;
  hqId: string;
  expiresAt: string;
}

/** How many stored items of a deleted HQ are removed at the same time. */
const DELETE_AT_ONCE = 10;

const hqKey = (id: string) => `${HQS}${id}`;
const inviteKey = (code: string) => `${INVITES}${code}`;

/** The same for an HQ that isn't there, so nobody can find out which ids exist. */
const notMember = () => new HttpError(403, "You're not a member of this HQ.", { code: "not-member" });
const wrongRole = (message = "Your role in this HQ doesn't allow that.") => new HttpError(403, message, { code: "role" });
const inviteEnded = () => new HttpError(410, "This invite has ended.", { code: "invite-ended" });
const stillOwner = (hqs: HqRecord[]) =>
  new HttpError(409, "Hand over or delete every HQ you own first.", { code: "owner", hqs: hqs.map(({ id, name }) => ({ id, name })) });

const checkHqName = (name: unknown) => checkName("HQ name", name, LIMITS.hqName);

function newCode(): string {
  const letters = Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
  return tidyInviteCode(letters)!;
}

const roleOf = (hq: HqRecord, personId: string) => hq.members.find((m) => m.id === personId)?.role;

/** The role of the member a change is about. */
function targetRole(hq: HqRecord, target: string): Role {
  const role = roleOf(hq, target);
  if (!role) throw new NotFoundError("That person isn't a member of this HQ.");
  return role;
}

const withRole = (hq: HqRecord, personId: string, role: Role): HqRecord => ({
  ...hq,
  members: hq.members.map((m) => (m.id === personId ? { ...m, role } : m)),
});
const withoutMember = (hq: HqRecord, personId: string): HqRecord => ({ ...hq, members: hq.members.filter((m) => m.id !== personId) });
const withoutInvite = ({ invite: _, ...hq }: HqRecord): HqRecord => hq;

export function makeHqs(kv: KV, people: People, now: () => number = Date.now) {
  const restoreEnds = (deletedAt: string) => Date.parse(deletedAt) + RESTORE_MS;
  /** Deleted too long ago to be brought back: it counts as not there, whether or not it has been cleared yet. */
  const isGone = (hq: HqRecord) => hq.deletedAt !== undefined && now() >= restoreEnds(hq.deletedAt);
  const isOver = (invite: { expiresAt: string }) => now() >= Date.parse(invite.expiresAt);
  /** The HQ's invite, while it works. */
  const workingInvite = (hq: HqRecord) => (hq.invite && !hq.deletedAt && !isOver(hq.invite) ? hq.invite : null);

  /** The id is checked before a key is built from it. */
  const readHq = async (id: string) => (UUID.test(id) ? readJson<HqRecord>(kv, hqKey(id)) : null);

  /** The person's role in an HQ, which may be deleted; undefined when they aren't a member or it is gone. */
  const roleIn = (hq: HqRecord | null, personId: string) => (hq && !isGone(hq) ? roleOf(hq, personId) : undefined);

  const deletedInfo = (deletedAt: string, role: Role) => ({
    until: new Date(restoreEnds(deletedAt)).toISOString(),
    canRestore: can(role, "restore"),
  });

  /** The person's role in an HQ that isn't deleted. */
  function roleInOpen(hq: HqRecord, personId: string): Role {
    const role = roleIn(hq, personId);
    if (!role) throw notMember();
    if (hq.deletedAt) throw new HttpError(410, `${hq.name} was deleted.`, { code: "deleted", name: hq.name, ...deletedInfo(hq.deletedAt, role) });
    return role;
  }

  /** Changes the record as it is at that moment; `apply` checks who may, and returns null to leave it alone. */
  async function changeRecord(id: string, apply: (hq: HqRecord) => HqRecord | null): Promise<HqRecord> {
    const hq = UUID.test(id) ? await modify<HqRecord>(kv, hqKey(id), apply) : null;
    if (!hq) throw notMember();
    return hq;
  }

  /** A member's change to an HQ that isn't deleted. */
  const change = (id: string, by: string, apply: (hq: HqRecord, role: Role) => HqRecord | null) =>
    changeRecord(id, (hq) => apply(hq, roleInOpen(hq, by)));

  /** The same, for a change only some roles may make. */
  const changeAs = (id: string, by: string, action: HqAction, apply: (hq: HqRecord) => HqRecord | null) =>
    change(id, by, (hq, role) => {
      if (!can(role, action)) throw wrongRole();
      return apply(hq);
    });

  async function open(id: string, personId: string): Promise<{ hq: HqRecord; role: Role }> {
    const hq = await readHq(id);
    if (!hq) throw notMember();
    return { hq, role: roleInOpen(hq, personId) };
  }

  /** The HQ a typed code lets people into now. */
  async function invitedTo(typed: string): Promise<{ hq: HqRecord; invite: NonNullable<HqRecord["invite"]> }> {
    const code = tidyInviteCode(typed);
    const pointer = code && (await readJson<InvitePointer>(kv, inviteKey(code)));
    const hq = pointer ? await readHq(pointer.hqId) : null;
    const invite = hq && workingInvite(hq);
    if (!hq || !invite || invite.code !== code) throw inviteEnded();
    return { hq, invite };
  }

  /** Takes an HQ someone is no longer in out of their list, unless they have joined it again meanwhile. */
  async function dropFromList(personId: string, hqId: string): Promise<void> {
    await people.dropHq(personId, hqId);
    const hq = await readHq(hqId);
    if (hq && roleOf(hq, personId)) await people.addHq(personId, hqId);
  }

  const nameOf = async (personId: string) => (await people.get(personId))?.displayName ?? "";

  const summary = (hq: HqRecord, role: Role): HqSummary => ({
    id: hq.id,
    name: hq.name,
    cover: hq.cover,
    role,
    ...(hq.deletedAt && { deleted: deletedInfo(hq.deletedAt, role) }),
  });

  /** Removes an HQ past its time. Resolves false when it turns out not to be. */
  async function clearHq(id: string): Promise<boolean> {
    if (!UUID.test(id)) return false;
    // Checked again: it may have been brought back since the listing. Taking its members out also makes a restore still
    // being saved read the record again, and be refused. `deletedAt` stays, so the next run finishes one cut short.
    const hq = await modify<HqRecord>(kv, hqKey(id), (cur) => (isGone(cur) ? { ...cur, members: [] } : null));
    if (!hq || !isGone(hq)) return false;
    const keys = await kv.list(hqDataPrefix(id));
    for (let i = 0; i < keys.length; i += DELETE_AT_ONCE) {
      await Promise.all(keys.slice(i, i + DELETE_AT_ONCE).map((k) => kv.delete(k)));
    }
    // Last, so a run cut short is finished by the next one.
    await kv.delete(hqKey(id));
    return true;
  }

  return {
    async create(by: string, name: unknown): Promise<HqRecord> {
      const createdAt = new Date(now()).toISOString();
      const hq: HqRecord = {
        id: crypto.randomUUID(),
        name: checkHqName(name),
        cover: "",
        createdAt,
        members: [{ id: by, role: "owner", joinedAt: createdAt }],
      };
      // The person first, as when joining: an id in their list with no HQ is ignored, an HQ in no list is lost.
      await people.addHq(by, hq.id);
      await writeJson(kv, hqKey(hq.id), hq);
      return hq;
    },

    /** The HQ and the person's role in it; throws unless they are a member and it isn't deleted. */
    open,

    /** The person's HQs, with those that can still be brought back. The HQ's record decides who is a member. */
    async listFor(person: Person): Promise<HqSummary[]> {
      const found = await Promise.all(person.hqIds.map(readHq));
      return found.flatMap((hq) => {
        const role = roleIn(hq, person.id);
        return hq && role ? [summary(hq, role)] : [];
      });
    },

    async details(id: string, personId: string): Promise<HqDetails> {
      const { hq, role } = await open(id, personId);
      const invite = workingInvite(hq);
      return {
        ...summary(hq, role),
        members: await Promise.all(
          hq.members.map(async (m) => ({ id: m.id, name: await nameOf(m.id), role: m.role, isYou: m.id === personId })),
        ),
        invite: invite && { code: invite.code, expiresAt: invite.expiresAt },
      };
    },

    async rename(id: string, by: string, name: unknown): Promise<HqRecord> {
      return changeAs(id, by, "rename", (hq) => ({ ...hq, name: checkHqName(name) }));
    },

    /** "" removes it. Only the id is kept here: the photo itself is stored with the HQ's data. */
    async setCover(id: string, by: string, coverId: string): Promise<HqRecord> {
      return changeAs(id, by, "changeCover", (hq) => ({ ...hq, cover: coverId }));
    },

    /** Ends the invite before it, if any. */
    async newInvite(id: string, by: string): Promise<HqRecord> {
      await open(id, by);
      const invite = { code: newCode(), by, expiresAt: new Date(now() + INVITE_MS).toISOString() };
      const pointer: InvitePointer = { code: invite.code, hqId: id, expiresAt: invite.expiresAt };
      // Before the HQ's record, so a code a member can see always leads somewhere.
      await writeJson(kv, inviteKey(invite.code), pointer);
      return change(id, by, (hq) => ({ ...hq, invite }));
    },

    async cancelInvite(id: string, by: string): Promise<HqRecord> {
      return change(id, by, (hq) => (hq.invite ? withoutInvite(hq) : null));
    },

    /** What an invite shows before joining. */
    async findInvite(typed: string): Promise<InviteView & { cover: string }> {
      const { hq, invite } = await invitedTo(typed);
      return {
        hqId: hq.id,
        hqName: hq.name,
        invitedBy: await nameOf(invite.by),
        members: hq.members.length,
        hasCover: hq.cover !== "",
        cover: hq.cover,
      };
    },

    async join(typed: string, personId: string): Promise<HqRecord> {
      const { hq: found, invite } = await invitedTo(typed);
      await people.addHq(personId, found.id);
      return changeRecord(found.id, (hq) => {
        // Checked again: it may have been cancelled or replaced since.
        if (workingInvite(hq)?.code !== invite.code) throw inviteEnded();
        if (roleOf(hq, personId)) return null;
        return { ...hq, members: [...hq.members, { id: personId, role: "member", joinedAt: new Date(now()).toISOString() }] };
      });
    },

    async setRole(id: string, by: string, target: string, role: "admin" | "member"): Promise<HqRecord> {
      // It comes from a request, and "owner" would make a second one.
      if (role !== "admin" && role !== "member") throw new ValidationError("role must be admin or member");
      return changeAs(id, by, role === "admin" ? "makeAdmin" : "takeAdmin", (hq) => {
        const current = targetRole(hq, target);
        if (current === "owner") throw wrongRole("The owner's role changes only by handing over the HQ.");
        return current === role ? null : withRole(hq, target, role);
      });
    },

    /** The old owner stays as an admin. */
    async handOver(id: string, by: string, target: string): Promise<HqRecord> {
      return changeAs(id, by, "handOver", (hq) => {
        targetRole(hq, target);
        return target === by ? null : withRole(withRole(hq, by, "admin"), target, "owner");
      });
    },

    /** Also ends the invite, so they can't come straight back. `canRemove` never lets anyone remove themselves: that is leaving. */
    async removeMember(id: string, by: string, target: string): Promise<HqRecord> {
      const hq = await change(id, by, (cur, role) => {
        if (!canRemove(role, targetRole(cur, target))) throw wrongRole();
        return withoutInvite(withoutMember(cur, target));
      });
      await dropFromList(target, id);
      return hq;
    },

    async leave(id: string, personId: string): Promise<void> {
      await change(id, personId, (hq, role) => {
        if (role === "owner") throw wrongRole("Hand over the HQ before you leave.");
        return withoutMember(hq, personId);
      });
      await dropFromList(personId, id);
    },

    /** For deleting an account: takes them out of every HQ, or changes nothing while they own one that isn't deleted. */
    async leaveAll(asRead: Person): Promise<void> {
      // Read again: they may have created or joined an HQ since.
      const person = (await people.get(asRead.id)) ?? asRead;
      const owns = (hq: HqRecord) => !hq.deletedAt && roleOf(hq, person.id) === "owner";
      const found = (await Promise.all(person.hqIds.map(readHq))).filter((hq) => hq !== null);
      const owned = found.filter(owns);
      if (owned.length) throw stillOwner(owned);
      for (const id of person.hqIds) {
        await modify<HqRecord>(kv, hqKey(id), (hq) => {
          // Checked again: it may have been handed to them, or brought back, since.
          if (owns(hq)) throw stillOwner([hq]);
          return roleOf(hq, person.id) ? withoutMember(hq, person.id) : null;
        });
        await people.dropHq(person.id, id);
      }
    },

    /** Deletes the HQ and ends its invite. It can be brought back for RESTORE_MS. */
    async remove(id: string, by: string, typedName: unknown): Promise<HqRecord> {
      return changeAs(id, by, "delete", (hq) => {
        if (typedName !== hq.name) throw new ValidationError("That isn't the HQ's name.");
        return { ...withoutInvite(hq), deletedAt: new Date(now()).toISOString() };
      });
    },

    /** Brings back a deleted HQ. If its owner has deleted their account, whoever brings it back becomes the owner. */
    async restore(id: string, by: string): Promise<HqRecord> {
      return changeRecord(id, (hq) => {
        const role = roleIn(hq, by);
        if (!role) throw notMember();
        if (!can(role, "restore")) throw wrongRole();
        if (!hq.deletedAt) return null;
        const { deletedAt: _, ...back } = hq;
        return back.members.some((m) => m.role === "owner") ? back : withRole(back, by, "owner");
      });
    },

    /**
     * Removes HQs that can't be brought back any more, with all their data, and invites past their time. Resolves how
     * many HQs were removed. One that fails doesn't stop the rest: the failures are thrown together at the end.
     */
    async clearDeleted(): Promise<number> {
      let removed = 0;
      const errors: unknown[] = [];
      const attempt = (job: Promise<unknown>) => job.catch((e) => errors.push(e));
      const clearHqs = async () => {
        for (const hq of (await readAll<HqRecord>(kv, HQS)).filter(isGone)) {
          await attempt(clearHq(hq.id).then((cleared) => (removed += Number(cleared))));
        }
      };
      // Judged by the pointer's own time: one just written may not be in its HQ's record yet.
      const clearInvites = async () => {
        for (const { code } of (await readAll<InvitePointer>(kv, INVITES)).filter(isOver)) {
          await attempt(kv.delete(inviteKey(code)));
        }
      };
      await attempt(clearHqs());
      await attempt(clearInvites());
      if (errors.length) throw new AggregateError(errors, `${errors.length} failures while clearing deleted HQs and ended invites`);
      return removed;
    },
  };
}

export type Hqs = ReturnType<typeof makeHqs>;
