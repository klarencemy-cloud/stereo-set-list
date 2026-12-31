import { onTestFinished, vi } from "vitest";
import { HttpError } from "../../netlify/functions/lib/http.js";
import { makeHqs, type HqRecord } from "../../netlify/functions/lib/hqs.js";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv.js";
import { makePeople, type People, type Person } from "../../netlify/functions/lib/people.js";
import { waiting } from "../../netlify/functions/lib/records.js";
import { NotFoundError, ValidationError } from "../../netlify/functions/lib/checks.js";
import { hqDataPrefix } from "../../netlify/functions/lib/scopedKV.js";
import { CODE_LETTERS, type Role } from "../../src/shared/hq.js";
import { LIMITS } from "../../src/shared/types.js";
import { nobodyIsGone } from "./fakeLogins";

const personId = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const OWNER = personId(1);
const ADMIN = personId(2);
const MEMBER = personId(3);
const OTHER = personId(4);
const STRANGER = personId(5);
const NAMES = { [OWNER]: "Olive", [ADMIN]: "Ada", [MEMBER]: "Mel", [OTHER]: "Otto", [STRANGER]: "Sky" };
const NO_SUCH_HQ = "99999999-9999-4999-8999-999999999999";
const COVER = "88888888-8888-4888-8888-888888888888";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 1);
const iso = (ms: number) => new Date(ms).toISOString();

let kv: KV;
let time: number;
let people: People;
let hqs: ReturnType<typeof makeHqs>;

const over = (store: KV) => makeHqs(store, makePeople(store, () => time), () => time);

beforeEach(async () => {
  kv = memoryKV();
  time = START;
  people = makePeople(kv, () => time);
  hqs = over(kv);
  for (const [id, displayName] of Object.entries(NAMES)) await people.ensure({ id, email: `${displayName}@example.com`, displayName }, nobodyIsGone);
});

const stored = async (id: string) => JSON.parse((await kv.getText(`hqs/${id}`)) ?? "null") as HqRecord;
const rolesIn = async (id: string) => Object.fromEntries((await stored(id)).members.map((m) => [m.id, m.role]));
const person = async (id: string) => (await people.get(id)) as Person;
const newCode = async (id: string, by = OWNER) => (await hqs.newInvite(id, by)).invite!.code;

/** An HQ with an owner, an admin and a plain member, and no invite. */
async function band(name = "Stereobloc HQ"): Promise<string> {
  const { id } = await hqs.create(OWNER, name);
  const code = await newCode(id);
  await hqs.join(code, ADMIN);
  await hqs.join(code, MEMBER);
  await hqs.setRole(id, OWNER, ADMIN, "admin");
  await hqs.cancelInvite(id, OWNER);
  return id;
}

/** Checks the exact answer a refused request gets, besides its message. */
async function refused(call: Promise<unknown>, status: number, extra: Record<string, unknown>) {
  const e = await call.then(() => "nothing was refused", (err: unknown) => err);
  expect(e).toBeInstanceOf(HttpError);
  expect({ status: (e as HttpError).status, extra: (e as HttpError).extra }).toEqual({ status, extra });
}
const notMember = (call: Promise<unknown>) => refused(call, 403, { code: "not-member" });
const wrongRole = (call: Promise<unknown>) => refused(call, 403, { code: "role" });
const inviteEnded = (call: Promise<unknown>) => refused(call, 410, { code: "invite-ended" });
const deletedHq = (call: Promise<unknown>, name: string, deletedAt: number, canRestore: boolean) =>
  refused(call, 410, { code: "deleted", name, until: iso(deletedAt + 30 * DAY), canRestore });

/** The store, where `change` happens between the first read of an HQ (or what `prefix` holds) for a change and the write that follows it. */
function meanwhile(change: () => Promise<unknown>, prefix = "hqs/"): KV {
  let done = false;
  const before = async (key: string) => {
    if (done || !key.startsWith(prefix)) return;
    done = true;
    await change();
  };
  return {
    ...kv,
    async setText(k, v) {
      await before(k);
      await kv.setText(k, v);
    },
    async setTextIfMatch(k, v, etag) {
      await before(k);
      return kv.setTextIfMatch(k, v, etag);
    },
  };
}

describe("an HQ", () => {
  it("starts with its creator as the owner, and nothing else", async () => {
    const hq = await hqs.create(OWNER, "  Stereobloc HQ ");
    expect(await stored(hq.id)).toEqual({
      id: hq.id,
      name: "Stereobloc HQ",
      cover: "",
      createdAt: iso(START),
      members: [{ id: OWNER, role: "owner", joinedAt: iso(START) }],
    });
    expect((await person(OWNER)).hqIds).toEqual([hq.id]);
  });

  it.each(["", "   ", "a".repeat(LIMITS.hqName + 1), 5, undefined])("can't be named %j", async (name) => {
    await expect(hqs.create(OWNER, name)).rejects.toThrow(ValidationError);
    expect(await kv.list("hqs/")).toEqual([]);
    const id = await band();
    await expect(hqs.rename(id, OWNER, name)).rejects.toThrow(ValidationError);
    expect((await stored(id)).name).toBe("Stereobloc HQ");
  });

  it("opens for its members with their role", async () => {
    const id = await band();
    expect(await hqs.open(id, ADMIN)).toEqual({ hq: await stored(id), role: "admin" });
  });

  it("a stranger and a made-up id get the same answer", async () => {
    const id = await band();
    const answer = (hqId: string) => hqs.open(hqId, STRANGER).catch((e: HttpError) => ({ message: e.message, status: e.status, extra: e.extra }));
    expect(await answer(id)).toEqual(await answer(NO_SUCH_HQ));
    for (const hqId of [id, NO_SUCH_HQ, "", `../people/${OWNER}`]) {
      await notMember(hqs.open(hqId, STRANGER));
      await notMember(hqs.details(hqId, STRANGER));
      await notMember(hqs.rename(hqId, STRANGER, "Mine"));
      await notMember(hqs.newInvite(hqId, STRANGER));
      await notMember(hqs.leave(hqId, STRANGER));
      await notMember(hqs.remove(hqId, STRANGER, "Stereobloc HQ"));
      await notMember(hqs.restore(hqId, STRANGER));
    }
    // A deleted HQ doesn't give itself away either.
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    await notMember(hqs.open(id, STRANGER));
    await notMember(hqs.restore(id, STRANGER));
  });

  it("an id that isn't one never reaches storage", async () => {
    const reads = (["getText", "getTextTagged"] as const).map((m) => vi.spyOn(kv, m));
    await notMember(hqs.open("../people/x", OWNER));
    await notMember(hqs.rename("../people/x", OWNER, "Mine"));
    expect(reads.flatMap((r) => r.mock.calls)).toEqual([]);
  });

  it("shows its members by name, who you are, and the invite while it works", async () => {
    const id = await band();
    const code = await newCode(id, MEMBER);
    const details = await hqs.details(id, ADMIN);
    expect(details).toEqual({
      id,
      name: "Stereobloc HQ",
      cover: "",
      role: "admin",
      members: [
        { id: OWNER, name: "Olive", role: "owner", isYou: false },
        { id: ADMIN, name: "Ada", role: "admin", isYou: true },
        { id: MEMBER, name: "Mel", role: "member", isYou: false },
      ],
      invite: { code, expiresAt: iso(START + DAY) },
    });
    time += DAY;
    expect((await hqs.details(id, ADMIN)).invite).toBeNull();
  });

  it("a person's list has the HQs they are in, leaving out any that doesn't list them", async () => {
    const first = await band("First HQ");
    const second = await band("Second HQ");
    await people.addHq(ADMIN, NO_SUCH_HQ);
    const { id: notTheirs } = await hqs.create(OTHER, "Other HQ");
    await people.addHq(ADMIN, notTheirs);
    await hqs.remove(second, OWNER, "Second HQ");
    expect(await hqs.listFor(await person(ADMIN))).toEqual([
      { id: first, name: "First HQ", cover: "", role: "admin" },
      { id: second, name: "Second HQ", cover: "", role: "admin", deleted: { until: iso(START + 30 * DAY), canRestore: true } },
    ]);
  });
});

describe("invites", () => {
  it("a code works for several people until 24 hours have passed", async () => {
    const { id } = await hqs.create(OWNER, "Stereobloc HQ");
    const code = await newCode(id);
    expect(code).toMatch(new RegExp(`^[${CODE_LETTERS}]{4}-[${CODE_LETTERS}]{4}$`));
    await hqs.join(code, ADMIN);
    time = START + 24 * HOUR - MINUTE;
    await hqs.join(code.toLowerCase().replace("-", " "), MEMBER);
    expect((await stored(id)).members).toEqual([
      { id: OWNER, role: "owner", joinedAt: iso(START) },
      { id: ADMIN, role: "member", joinedAt: iso(START) },
      { id: MEMBER, role: "member", joinedAt: iso(time) },
    ]);
    expect((await person(MEMBER)).hqIds).toEqual([id]);
    time = START + 24 * HOUR;
    await inviteEnded(hqs.join(code, OTHER));
    await inviteEnded(hqs.findInvite(code));
    expect(await rolesIn(id)).not.toHaveProperty(OTHER);
    expect((await person(OTHER)).hqIds).toEqual([]);
  });

  it("making a new invite ends the old one", async () => {
    const id = await band();
    const old = await newCode(id);
    const code = await newCode(id, MEMBER);
    expect((await stored(id)).invite).toEqual({ code, by: MEMBER, expiresAt: iso(START + DAY) });
    await inviteEnded(hqs.join(old, OTHER));
    await hqs.join(code, OTHER);
    expect((await rolesIn(id))[OTHER]).toBe("member");
  });

  it("cancelling ends it", async () => {
    const id = await band();
    const code = await newCode(id);
    await hqs.cancelInvite(id, MEMBER);
    expect(await stored(id)).not.toHaveProperty("invite");
    await inviteEnded(hqs.join(code, OTHER));
  });

  it("removing a member ends it", async () => {
    const id = await band();
    const code = await newCode(id);
    await hqs.removeMember(id, ADMIN, MEMBER);
    expect(await stored(id)).not.toHaveProperty("invite");
    expect(await rolesIn(id)).toEqual({ [OWNER]: "owner", [ADMIN]: "admin" });
    expect((await person(MEMBER)).hqIds).toEqual([]);
    await inviteEnded(hqs.join(code, MEMBER));
  });

  it("leaving keeps it", async () => {
    const id = await band();
    const code = await newCode(id, MEMBER);
    await hqs.leave(id, MEMBER);
    expect(await rolesIn(id)).toEqual({ [OWNER]: "owner", [ADMIN]: "admin" });
    expect((await person(MEMBER)).hqIds).toEqual([]);
    expect((await stored(id)).invite?.code).toBe(code);
    await hqs.join(code, OTHER);
    expect((await rolesIn(id))[OTHER]).toBe("member");
  });

  it("joining twice keeps one membership and its role", async () => {
    const id = await band();
    const code = await newCode(id);
    const before = await stored(id);
    time += HOUR;
    expect(await hqs.join(code, ADMIN)).toEqual(before);
    expect(await stored(id)).toEqual(before);
    expect((await person(ADMIN)).hqIds).toEqual([id]);
  });

  it("an invite cancelled while someone is joining refuses them", async () => {
    const id = await band();
    const code = await newCode(id);
    await inviteEnded(over(meanwhile(() => hqs.cancelInvite(id, OWNER))).join(code, OTHER));
    expect(await rolesIn(id)).not.toHaveProperty(OTHER);
    expect(await hqs.listFor(await person(OTHER))).toEqual([]);
  });

  it("a join puts the HQ in the person's list first, so one cut short can be tried again", async () => {
    const id = await band();
    const code = await newCode(id);
    const cutShort = over(meanwhile(() => Promise.reject(new Error("storage is down"))));
    await expect(cutShort.join(code, OTHER)).rejects.toThrow("storage is down");
    expect((await person(OTHER)).hqIds).toEqual([id]);
    expect(await hqs.listFor(await person(OTHER))).toEqual([]);
    await hqs.join(code, OTHER);
    expect(await hqs.listFor(await person(OTHER))).toHaveLength(1);
  });

  it("a code is findable before it is in the HQ's record, so one that is shown always works", async () => {
    const id = await band();
    let pointers: string[] = [];
    await over(meanwhile(async () => (pointers = await kv.list("invites/")))).newInvite(id, OWNER);
    expect(pointers).toContain(`invites/${(await stored(id)).invite!.code}`);
  });

  it("shows which HQ it is for, who made it and how many are in it", async () => {
    const id = await band();
    const code = await newCode(id, MEMBER);
    const view = { hqId: id, hqName: "Stereobloc HQ", invitedBy: "Mel", members: 3 };
    expect(await hqs.findInvite(code)).toEqual({ ...view, hasCover: false, cover: "" });
    await hqs.setCover(id, OWNER, COVER);
    expect(await hqs.findInvite(code)).toEqual({ ...view, hasCover: true, cover: COVER });
  });

  it.each(["", "K7QM-42XP", "../hqs/x", "K7QM"])("the unknown code %j has ended", async (typed) => {
    await inviteEnded(hqs.findInvite(typed));
    await inviteEnded(hqs.join(typed, OTHER));
  });

  it("a deleted HQ's code has ended", async () => {
    const id = await band();
    const code = await newCode(id);
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    await inviteEnded(hqs.findInvite(code));
    await inviteEnded(hqs.join(code, OTHER));
  });
});

describe("roles", () => {
  it("twelve people joining at once all get in", async () => {
    // With no wait between tries they stay in step, the worst there is: one of them gets in each round.
    const pause = vi.spyOn(waiting, "pause").mockResolvedValue();
    onTestFinished(() => pause.mockRestore());
    const { id } = await hqs.create(OWNER, "Stereobloc HQ");
    const code = await newCode(id);
    const joining = Array.from({ length: 12 }, () => crypto.randomUUID());
    for (const p of joining) await people.ensure({ id: p, email: "nobody@example.com" }, nobodyIsGone);
    await Promise.all(joining.map((p) => hqs.join(code, p)));
    expect(Object.keys(await rolesIn(id)).sort()).toEqual([OWNER, ...joining].sort());
    for (const p of joining) expect((await person(p)).hqIds).toEqual([id]);
  });

  it("two admins changing different members at once both land", async () => {
    const id = await band();
    await hqs.join(await newCode(id), OTHER);
    await Promise.all([hqs.setRole(id, OWNER, MEMBER, "admin"), hqs.setRole(id, ADMIN, OTHER, "admin")]);
    expect(await rolesIn(id)).toEqual({ [OWNER]: "owner", [ADMIN]: "admin", [MEMBER]: "admin", [OTHER]: "admin" });
  });

  it("an admin demoted meanwhile can't finish removing someone", async () => {
    const id = await band();
    await wrongRole(over(meanwhile(() => hqs.setRole(id, OWNER, ADMIN, "member"))).removeMember(id, ADMIN, MEMBER));
    expect(await rolesIn(id)).toEqual({ [OWNER]: "owner", [ADMIN]: "member", [MEMBER]: "member" });
    expect((await person(MEMBER)).hqIds).toEqual([id]);
  });

  it("someone removed meanwhile can't finish a change", async () => {
    const id = await band();
    await notMember(over(meanwhile(() => hqs.removeMember(id, OWNER, ADMIN))).rename(id, ADMIN, "Mine"));
    expect((await stored(id)).name).toBe("Stereobloc HQ");
  });

  it("handing over makes the old owner an admin and leaves one owner", async () => {
    const id = await band();
    await wrongRole(hqs.handOver(id, ADMIN, ADMIN));
    await hqs.handOver(id, OWNER, MEMBER);
    expect(await rolesIn(id)).toEqual({ [OWNER]: "admin", [ADMIN]: "admin", [MEMBER]: "owner" });
  });

  it("handing over to yourself changes nothing", async () => {
    const id = await band();
    const before = await stored(id);
    await hqs.handOver(id, OWNER, OWNER);
    expect(await stored(id)).toEqual(before);
  });

  it("someone who isn't a member can't be given a role, handed the HQ or removed", async () => {
    const id = await band();
    const before = await stored(id);
    await expect(hqs.setRole(id, OWNER, STRANGER, "admin")).rejects.toThrow(NotFoundError);
    await expect(hqs.handOver(id, OWNER, STRANGER)).rejects.toThrow(NotFoundError);
    await expect(hqs.removeMember(id, OWNER, STRANGER)).rejects.toThrow(NotFoundError);
    expect(await stored(id)).toEqual(before);
  });

  it("the owner can't leave", async () => {
    const id = await band();
    await wrongRole(hqs.leave(id, OWNER));
    expect((await rolesIn(id))[OWNER]).toBe("owner");
    expect((await person(OWNER)).hqIds).toEqual([id]);
  });

  it("nobody can remove themselves, or the owner", async () => {
    const id = await band();
    const before = await stored(id);
    for (const who of [OWNER, ADMIN, MEMBER]) await wrongRole(hqs.removeMember(id, who, who));
    await wrongRole(hqs.removeMember(id, ADMIN, OWNER));
    expect(await stored(id)).toEqual(before);
  });

  it("leaveAll refuses an owner before changing anything, and takes an owner out of an HQ that is already deleted", async () => {
    const theirs = await band("Joined HQ");
    const { id: own } = await hqs.create(ADMIN, "Own HQ");
    await refused(hqs.leaveAll(await person(ADMIN)), 409, { code: "owner", hqs: [{ id: own, name: "Own HQ" }] });
    expect((await rolesIn(theirs))[ADMIN]).toBe("admin");
    expect((await person(ADMIN)).hqIds).toEqual([theirs, own]);

    await hqs.remove(own, ADMIN, "Own HQ");
    await hqs.leaveAll(await person(ADMIN));
    expect(await rolesIn(theirs)).toEqual({ [OWNER]: "owner", [MEMBER]: "member" });
    expect((await stored(own)).members).toEqual([]);
    expect((await person(ADMIN)).hqIds).toEqual([]);
  });

  it("leaveAll counts HQs created or joined since the person was read", async () => {
    const id = await band();
    const before = await person(OTHER);
    await hqs.join(await newCode(id), OTHER);
    const { id: own } = await hqs.create(OTHER, "Own HQ");
    await refused(hqs.leaveAll(before), 409, { code: "owner", hqs: [{ id: own, name: "Own HQ" }] });
    expect((await rolesIn(id))[OTHER]).toBe("member");
    await hqs.remove(own, OTHER, "Own HQ");
    await hqs.leaveAll(before);
    expect(await rolesIn(id)).not.toHaveProperty(OTHER);
    expect((await person(OTHER)).hqIds).toEqual([]);
  });

  it.each([
    ["leaving", (h: typeof hqs, id: string) => h.leave(id, MEMBER)],
    ["being removed", (h: typeof hqs, id: string) => h.removeMember(id, OWNER, MEMBER)],
  ])("someone who joins again while still %s keeps the HQ in their list", async (_, go) => {
    const id = await band();
    const rejoin = async () => hqs.join(await newCode(id), MEMBER);
    await go(over(meanwhile(rejoin, "people/")), id);
    expect((await rolesIn(id))[MEMBER]).toBe("member");
    expect((await person(MEMBER)).hqIds).toEqual([id]);
  });

  it("leaveAll refuses someone handed the HQ meanwhile", async () => {
    const id = await band();
    const leaving = over(meanwhile(() => hqs.handOver(id, OWNER, MEMBER))).leaveAll(await person(MEMBER));
    await refused(leaving, 409, { code: "owner", hqs: [{ id, name: "Stereobloc HQ" }] });
    expect((await rolesIn(id))[MEMBER]).toBe("owner");
  });

  it("a member can't rename, delete or change the photo", async () => {
    const id = await band();
    const before = await stored(id);
    await wrongRole(hqs.rename(id, MEMBER, "Mine"));
    await wrongRole(hqs.remove(id, MEMBER, "Stereobloc HQ"));
    await wrongRole(hqs.setCover(id, MEMBER, COVER));
    await wrongRole(hqs.setRole(id, MEMBER, MEMBER, "admin"));
    expect(await stored(id)).toEqual(before);
  });

  it("an admin can rename, and change or remove the photo", async () => {
    const id = await band();
    await hqs.rename(id, ADMIN, " New HQ ");
    await hqs.setCover(id, ADMIN, COVER);
    expect(await stored(id)).toMatchObject({ name: "New HQ", cover: COVER });
    await hqs.setCover(id, ADMIN, "");
    expect((await stored(id)).cover).toBe("");
  });

  it("an admin can't take admin away", async () => {
    const id = await band();
    await hqs.setRole(id, ADMIN, MEMBER, "admin");
    const before = await stored(id);
    await wrongRole(hqs.setRole(id, ADMIN, MEMBER, "member"));
    await wrongRole(hqs.removeMember(id, ADMIN, MEMBER));
    expect(await stored(id)).toEqual(before);
    await hqs.setRole(id, OWNER, MEMBER, "member");
    expect((await rolesIn(id))[MEMBER]).toBe("member");
  });

  it("the owner's role can't be changed, and nobody can be made a second owner", async () => {
    const id = await band();
    const before = await stored(id);
    await wrongRole(hqs.setRole(id, ADMIN, OWNER, "admin"));
    await wrongRole(hqs.setRole(id, OWNER, OWNER, "member"));
    await expect(hqs.setRole(id, OWNER, MEMBER, "owner" as Role as "admin")).rejects.toThrow(ValidationError);
    expect(await stored(id)).toEqual(before);
  });
});

describe("deleting", () => {
  it("deleting needs the HQ's exact name", async () => {
    const id = await band();
    for (const typed of ["stereobloc hq", "Stereobloc", "", undefined]) {
      await expect(hqs.remove(id, ADMIN, typed)).rejects.toThrow(ValidationError);
    }
    expect(await stored(id)).not.toHaveProperty("deletedAt");
    expect((await hqs.open(id, MEMBER)).role).toBe("member");
    await hqs.remove(id, ADMIN, "Stereobloc HQ");
    expect((await stored(id)).deletedAt).toBe(iso(START));
  });

  it("deleting ends the invite, also for when the HQ is brought back", async () => {
    const id = await band();
    const code = await newCode(id);
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    expect(await stored(id)).not.toHaveProperty("invite");
    await hqs.restore(id, OWNER);
    await inviteEnded(hqs.join(code, OTHER));
  });

  it("a member of a deleted HQ gets 410 with canRestore false, an admin true", async () => {
    const id = await band();
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    time += DAY;
    await deletedHq(hqs.open(id, MEMBER), "Stereobloc HQ", START, false);
    await deletedHq(hqs.open(id, ADMIN), "Stereobloc HQ", START, true);
    await deletedHq(hqs.details(id, OWNER), "Stereobloc HQ", START, true);
  });

  it("a deleted HQ refuses every change until it is brought back", async () => {
    const id = await band();
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    const before = await stored(id);
    time += DAY;
    const changes = [
      hqs.rename(id, OWNER, "New"),
      hqs.setCover(id, OWNER, COVER),
      hqs.newInvite(id, OWNER),
      hqs.cancelInvite(id, OWNER),
      hqs.setRole(id, OWNER, MEMBER, "admin"),
      hqs.handOver(id, OWNER, MEMBER),
      hqs.removeMember(id, OWNER, MEMBER),
      hqs.remove(id, OWNER, "Stereobloc HQ"),
    ];
    for (const change of changes) await deletedHq(change, "Stereobloc HQ", START, true);
    await deletedHq(hqs.leave(id, MEMBER), "Stereobloc HQ", START, false);
    expect(await stored(id)).toEqual(before);

    await wrongRole(hqs.restore(id, MEMBER));
    await hqs.restore(id, ADMIN);
    expect(await stored(id)).not.toHaveProperty("deletedAt");
    expect(await rolesIn(id)).toEqual({ [OWNER]: "owner", [ADMIN]: "admin", [MEMBER]: "member" });
  });

  it("an HQ deleted meanwhile refuses the change", async () => {
    const id = await band();
    const renaming = over(meanwhile(() => hqs.remove(id, OWNER, "Stereobloc HQ"))).rename(id, ADMIN, "New");
    await deletedHq(renaming, "Stereobloc HQ", START, true);
    expect((await stored(id)).name).toBe("Stereobloc HQ");
  });

  it("an admin who brings back an HQ whose owner is gone becomes its owner", async () => {
    const id = await band();
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    await hqs.leaveAll(await person(OWNER));
    await hqs.restore(id, ADMIN);
    expect(await rolesIn(id)).toEqual({ [ADMIN]: "owner", [MEMBER]: "member" });
  });

  /** Something of every kind an HQ holds. */
  async function fill(id: string) {
    const at = hqDataPrefix(id);
    for (const key of ["songs/s", "gigs/g", "tracks/t"]) await kv.setText(at + key, "{}");
    for (const key of ["audio/t/0", "audio/t/1", `covers/${COVER}`]) await kv.setBytes(at + key, new ArrayBuffer(2));
  }

  it("after 30 days the HQ, its songs, recordings, photos and invites are gone, and another HQ is untouched", async () => {
    const id = await band("Old HQ");
    const other = await band("Kept HQ");
    await fill(id);
    await fill(other);
    await newCode(id);
    await hqs.remove(id, OWNER, "Old HQ");
    time = START + 30 * DAY - 1;
    expect(await hqs.clearDeleted()).toBe(0);
    expect(await kv.list(hqDataPrefix(id))).toHaveLength(6);
    expect((await hqs.listFor(await person(OWNER))).map((h) => h.id)).toEqual([id, other]);

    const code = await newCode(other);
    const kept = await stored(other);
    time = START + 30 * DAY;
    expect(await hqs.clearDeleted()).toBe(1);
    expect(await kv.list(hqDataPrefix(id))).toEqual([]);
    expect(await kv.list("hqs/")).toEqual([`hqs/${other}`]);
    expect(await kv.list("invites/")).toEqual([`invites/${code}`]);
    expect(await kv.list(hqDataPrefix(other))).toHaveLength(6);
    expect(await stored(other)).toEqual(kept);
  });

  it("past its 30 days an HQ is gone for everyone, even before it has been cleared", async () => {
    const id = await band();
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    time += 30 * DAY;
    await notMember(hqs.open(id, OWNER));
    await notMember(hqs.restore(id, OWNER));
    await notMember(hqs.rename(id, OWNER, "New"));
    expect(await hqs.listFor(await person(OWNER))).toEqual([]);
  });

  it("clears ended invites and keeps working ones", async () => {
    const id = await band();
    await newCode(id);
    time += HOUR;
    const code = await newCode(id);
    time = START + DAY;
    expect(await hqs.clearDeleted()).toBe(0);
    expect(await kv.list("invites/")).toEqual([`invites/${code}`]);
    expect((await hqs.findInvite(code)).hqId).toBe(id);
  });

  it("an HQ brought back while the clearing runs is kept", async () => {
    const id = await band();
    await fill(id);
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    const { deletedAt: _, ...back } = await stored(id);
    time += 30 * DAY;
    const store: KV = {
      ...kv,
      async getAllText(prefix) {
        const seen = await kv.getAllText(prefix);
        if (prefix === "hqs/") await kv.setText(`hqs/${id}`, JSON.stringify(back));
        return seen;
      },
    };
    expect(await over(store).clearDeleted()).toBe(0);
    expect(await stored(id)).toEqual(back);
    expect(await kv.list(hqDataPrefix(id))).toHaveLength(6);
  });

  it("bringing an HQ back in its last moment is refused once the clearing has started on it", async () => {
    const id = await band();
    await fill(id);
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    let write = () => {};
    const mayWrite = new Promise<void>((resolve) => (write = resolve));
    let restoring: Promise<unknown> = Promise.resolve();
    // The restore reads and is allowed just before the 30 days are over; its write waits.
    time = START + 30 * DAY - 1;
    await new Promise<void>((hasRead) => {
      const slow: KV = {
        ...kv,
        async setTextIfMatch(k, v, etag) {
          hasRead();
          await mayWrite;
          return kv.setTextIfMatch(k, v, etag);
        },
      };
      restoring = over(slow).restore(id, OWNER);
      restoring.catch(() => {});
    });
    // The clearing has checked the HQ and is about to list its data when that write arrives.
    time = START + 30 * DAY;
    const clearing: KV = {
      ...kv,
      async list(prefix) {
        if (prefix === hqDataPrefix(id)) {
          write();
          await restoring.catch(() => {});
        }
        return kv.list(prefix);
      },
    };
    expect(await over(clearing).clearDeleted()).toBe(1);
    await notMember(restoring);
    expect(await kv.list("hqs/")).toEqual([]);
    expect(await kv.list("hq-data/")).toEqual([]);
  });

  it("an HQ record that can't be read doesn't stop ended invites from being cleared, and still fails", async () => {
    await newCode(await band());
    await kv.setText(`hqs/${NO_SUCH_HQ}`, "not JSON");
    time += DAY;
    await expect(hqs.clearDeleted()).rejects.toMatchObject({ errors: [expect.any(SyntaxError)] });
    expect(await kv.list("invites/")).toEqual([]);
  });

  it("failing to list the invites doesn't hide an HQ that failed", async () => {
    const id = await band();
    await fill(id);
    await hqs.remove(id, OWNER, "Stereobloc HQ");
    time += 30 * DAY;
    const store: KV = {
      ...kv,
      delete: () => Promise.reject(new Error("can't delete")),
      getAllText: (prefix) => (prefix === "invites/" ? Promise.reject(new Error("can't list")) : kv.getAllText(prefix)),
    };
    await expect(over(store).clearDeleted()).rejects.toMatchObject({ errors: [new Error("can't delete"), new Error("can't list")] });
  });

  it("one HQ that can't be cleared doesn't stop the others, still fails, and is finished the next time", async () => {
    const ids = [await band("One HQ"), await band("Two HQ"), await band("Three HQ")];
    for (const id of ids) await fill(id);
    await hqs.remove(ids[0], OWNER, "One HQ");
    await hqs.remove(ids[1], OWNER, "Two HQ");
    await hqs.remove(ids[2], OWNER, "Three HQ");
    time += 30 * DAY;
    // The first in the order they are read, so the others come after it.
    const stuck = [...ids].sort()[0];
    const store: KV = {
      ...kv,
      async delete(k) {
        if (k === `${hqDataPrefix(stuck)}audio/t/1`) throw new Error("storage is down");
        await kv.delete(k);
      },
    };
    await expect(over(store).clearDeleted()).rejects.toMatchObject({ errors: [new Error("storage is down")] });
    expect(await kv.list("hqs/")).toEqual([`hqs/${stuck}`]);
    expect(await kv.list("invites/")).toEqual([]);
    expect(await hqs.clearDeleted()).toBe(1);
    expect(await kv.list("hqs/")).toEqual([]);
    expect(await kv.list("hq-data/")).toEqual([]);
  });
});
