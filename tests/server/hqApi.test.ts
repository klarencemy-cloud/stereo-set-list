import { readFileSync } from "node:fs";
import liveHq, { makeHqHandler } from "../../netlify/functions/hq.js";
import { makeInvitesHandler } from "../../netlify/functions/invites.js";
import { makeMeHandler } from "../../netlify/functions/me.js";
import { makeCoversHandler } from "../../netlify/functions/covers.js";
import { makeGigsHandler } from "../../netlify/functions/gigs.js";
import { makeSongsHandler } from "../../netlify/functions/songs.js";
import { makeTracksHandler } from "../../netlify/functions/tracks.js";
import { inHq, LOGIN_COOKIE, siteOver, type Handler, type Site } from "../../netlify/functions/lib/access.js";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv.js";
import { makeRepo } from "../../netlify/functions/lib/repo.js";
import { hqDataPrefix, scopedKV } from "../../netlify/functions/lib/scopedKV.js";
import { INVITE_MS, RESTORE_MS, type HqDetails, type Me } from "../../src/shared/hq.js";
import { fakeLogins, nobodyIsGone } from "./fakeLogins.js";

// Only for the handler as the hosts run it: where the live site opens its storage is replaced.
vi.mock("../../netlify/functions/lib/store.js", async () => {
  const { memoryKV } = await import("../../netlify/functions/lib/kv.js");
  const kv = memoryKV();
  return { storeKV: () => kv };
});

const HOST = "https://band.test";
const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);
const SECRET = "made-up-cron-secret";
const HQ_NAME = "Made Up HQ";
const NO_SUCH_ID = "99999999-9999-4999-8999-999999999999";
const SONG = { title: "Made Up Song", artist: "Nobody", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0, content: "" };
const GIG = { name: "Made Up Gig", date: "2099-01-01", setlist: [] };
/** A few bytes that start like a JPEG; `n` makes each one different. */
const jpeg = (n = 1) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 2, 3, 4, 5, 6, 7, 8]).buffer;

interface Someone {
  id: string;
  email: string;
  cookie: string;
}
interface Asking {
  as?: Someone;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

let kv: KV;
let time: number;
let site: Site;
let handlers: [RegExp, Handler][];

beforeEach(() => {
  kv = memoryKV();
  time = START;
  site = siteOver(kv, fakeLogins().logins, () => time);
  const here = () => site;
  handlers = [
    [/^\/api\/hq\/[^/]+\/songs/, inHq(makeSongsHandler, here)],
    [/^\/api\/hq\/[^/]+\/gigs/, inHq((repo) => makeGigsHandler(repo), here)],
    [/^\/api\/hq\/[^/]+\/tracks/, inHq(makeTracksHandler, here)],
    [/^\/api\/hq\/[^/]+\/covers/, inHq(makeCoversHandler, here)],
    [/^\/api\/hq/, makeHqHandler(here, SECRET)],
    [/^\/api\/me/, makeMeHandler(here)],
    [/^\/api\/invites/, makeInvitesHandler(here)],
  ];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Asks the function an address belongs to. Every answer in this file is searched for email addresses on the way. */
async function ask(path: string, { as, method = "GET", body, headers = {} }: Asking = {}): Promise<Response> {
  const handler = handlers.find(([address]) => address.test(path))![1];
  const res = await handler(
    new Request(HOST + path, {
      method,
      headers: { ...(as && { Cookie: `${LOGIN_COOKIE}=${as.cookie}` }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const own = path === "/api/me" && as ? [as.email] : [];
  const shown = (await res.clone().text()).match(/[\w.-]+@[\w.-]+/g) ?? [];
  expect([method, path, shown.filter((email) => !own.includes(email))]).toEqual([method, path, []]);
  return res;
}
const codeOf = async (res: Response) => [res.status, ((await res.json()) as { code?: string }).code];
const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith(`${LOGIN_COOKIE}=`)) ?? "";
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

async function someone(displayName = "Sam"): Promise<Someone> {
  const id = crypto.randomUUID();
  const email = `${id}@example.com`;
  await site.people.ensure({ id, email, displayName, suggestedName: `${displayName} Lee` }, nobodyIsGone);
  return { id, email, cookie: await site.people.startSession(id) };
}

const repoOf = (hqId: string) => makeRepo(scopedKV(kv, hqDataPrefix(hqId)));
const cover = (hqId: string, n?: number) => repoOf(hqId).saveCover(jpeg(n));
const newInvite = async (hqId: string, by: Someone) => (await site.hqs.newInvite(hqId, by.id)).invite!.code;

async function band() {
  const owner = await someone("Olive");
  const { id } = await site.hqs.create(owner.id, HQ_NAME);
  const code = await newInvite(id, owner);
  const join = async (name: string, role: "admin" | "member") => {
    const person = await someone(name);
    await site.hqs.join(code, person.id);
    if (role === "admin") await site.hqs.setRole(id, owner.id, person.id, "admin");
    return person;
  };
  const admin = await join("Ada", "admin");
  const otherAdmin = await join("Abe", "admin");
  const member = await join("Mel", "member");
  const otherMember = await join("Moe", "member");
  return { id, code, address: `/api/hq/${id}`, owner, admin, otherAdmin, member, otherMember };
}
type Band = Awaited<ReturnType<typeof band>>;

const hqNow = async (id: string) => JSON.parse((await kv.getText(`hqs/${id}`))!);
const rolesIn = async (id: string) =>
  Object.fromEntries((await hqNow(id)).members.map((m: { id: string; role: string }) => [m.id, m.role]));
/** Everything stored, to see that a refused request changed none of it. */
const everything = async () => [await kv.list(""), await kv.getAllText("")];

describe("/api/me", () => {
  it("shows who you are and your HQs", async () => {
    const { id, member } = await band();
    const res = await ask("/api/me", { as: member });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: member.id,
      displayName: "Mel",
      suggestedName: "Mel Lee",
      email: member.email,
      hqs: [{ id, name: HQ_NAME, cover: "", role: "member" }],
    });
    expect(cookieOf(res)).toBe(""); // nothing to renew yet
  });

  it("changes the display name", async () => {
    const { member, address, owner } = await band();
    const res = await ask("/api/me", { as: member, method: "PUT", body: { displayName: "  Melody " } });
    expect(res.status).toBe(200);
    const me = (await res.json()) as Me;
    expect([me.displayName, me.hqs.length]).toEqual(["Melody", 1]);
    const seen = (await (await ask(address, { as: owner })).json()) as HqDetails;
    expect(seen.members.find((m) => m.id === member.id)?.name).toBe("Melody");
  });

  it("no answer but the person's own /api/me holds an email address", async () => {
    // ask() searches every answer; this makes sure it is given the ones that show people to each other.
    const { address, code, owner, member } = await band();
    expect(await (await ask("/api/me", { as: member })).text()).toContain(member.email);
    for (const as of [owner, member]) expect(await (await ask(address, { as })).text()).toContain("Mel");
    expect(await (await ask(`/api/invites/${code}`)).text()).toContain("Olive");
    expect((await ask("/api/me", { as: owner, method: "DELETE" })).status).toBe(409);
  });

  it("a login over 30 days old is renewed, and two requests at once both work", async () => {
    const sam = await someone();
    time += 30 * DAY;
    expect(cookieOf(await ask("/api/me", { as: sam }))).toBe("");
    time += 1;
    const renewed = `${LOGIN_COOKIE}=${sam.cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000; Secure`;
    for (const res of await Promise.all([ask("/api/me", { as: sam }), ask("/api/me", { as: sam })])) {
      expect([res.status, cookieOf(res)]).toEqual([200, renewed]);
    }
    expect((await site.people.findSession(sam.cookie))?.startedAt).toBe(time);
    expect(cookieOf(await ask("/api/me", { as: sam }))).toBe("");
    time += 399 * DAY; // long past the first 400
    expect((await ask("/api/me", { as: sam })).status).toBe(200);
  });

  it.each(["getTextTagged", "setTextIfMatch"] as const)("renewing never brings back a login that was just ended: before %s", async (step) => {
    const sam = await someone();
    time += 31 * DAY;
    const real = kv[step] as (...args: unknown[]) => Promise<unknown>;
    const ended = vi.fn(() => site.people.endAllSessions(sam.id));
    Object.assign(kv, {
      [step]: async (key: string, ...rest: unknown[]) => {
        if (key.startsWith("sessions/")) await ended();
        return real(key, ...rest);
      },
    });
    const res = await ask("/api/me", { as: sam });
    expect(ended).toHaveBeenCalled();
    expect([res.status, cookieOf(res)]).toEqual([200, ""]);
    expect(await kv.list("sessions/")).toEqual([]);
  });

  it("a login that can't be renewed now still works", async () => {
    const logged = silent();
    const sam = await someone();
    time += 31 * DAY;
    kv.setTextIfMatch = () => Promise.reject(new Error("storage is full"));
    const res = await ask("/api/me", { as: sam });
    expect([res.status, cookieOf(res)]).toEqual([200, ""]);
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe("deleting an account", () => {
  it("deleting an account that owns an HQ is refused and changes nothing", async () => {
    const { id, owner } = await band();
    const elsewhere = await band();
    await site.hqs.join(elsewhere.code, owner.id);
    const remove = vi.spyOn(site.logins, "remove");
    const before = await everything();
    const res = await ask("/api/me", { as: owner, method: "DELETE" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "owner", hqs: [{ id, name: HQ_NAME }] });
    expect(cookieOf(res)).toBe("");
    expect(remove).not.toHaveBeenCalled();
    expect(await everything()).toEqual(before);
  });

  it("deleting an account keeps its songs in the band and removes it from the members", async () => {
    const { address, owner, member } = await band();
    const remove = vi.spyOn(site.logins, "remove");
    const { id: songId } = await (await ask(`${address}/songs`, { as: member, method: "POST", body: SONG })).json();
    const res = await ask("/api/me", { as: member, method: "DELETE" });
    expect(res.status).toBe(204);
    expect(cookieOf(res)).toMatch(new RegExp(`^${LOGIN_COOKIE}=; .*Max-Age=0`));
    expect(res.headers.get("Clear-Site-Data")).toBe('"cache"');
    expect(remove.mock.calls).toEqual([[member.id]]);
    expect(await site.people.get(member.id)).toBeNull();
    expect((await ask("/api/me", { as: member })).status).toBe(401);
    expect((await ask(`${address}/songs/${songId}`, { as: owner })).status).toBe(200);
    const { members } = (await (await ask(address, { as: owner })).json()) as HqDetails;
    expect(members.map((m) => m.name)).toEqual(["Olive", "Ada", "Abe", "Moe"]);
  });

  it("deletes the login they have now, when the first one was lost", async () => {
    const { email, id } = await someone();
    const supabaseId = crypto.randomUUID();
    await site.people.ensure({ id: supabaseId, email }, async () => true);
    const remove = vi.spyOn(site.logins, "remove");
    const sam = { id, email, cookie: await site.people.startSession(id) };
    expect((await ask("/api/me", { as: sam, method: "DELETE" })).status).toBe(204);
    expect(remove.mock.calls).toEqual([[supabaseId]]);
    expect(await site.people.get(id)).toBeNull();
  });

  it("a failed login deletion can be tried again", async () => {
    silent();
    const { id, member } = await band();
    vi.spyOn(site.logins, "remove").mockRejectedValueOnce(new Error("login service is down"));
    const failed = await ask("/api/me", { as: member, method: "DELETE" });
    expect([failed.status, cookieOf(failed)]).toEqual([500, ""]);
    expect((await ask("/api/me", { as: member })).status).toBe(200);
    expect((await ask("/api/me", { as: member, method: "DELETE" })).status).toBe(204);
    expect(await site.people.get(member.id)).toBeNull();
    expect(await rolesIn(id)).not.toHaveProperty(member.id);
  });

  it("a deletion that fails at any step can be tried again, or has left nothing personal behind", async () => {
    silent();
    let failed = 0;
    for (let failAt = 1; ; failAt++) {
      const { id, member } = await band();
      const elsewhere = await band();
      await site.hqs.join(elsewhere.code, member.id);
      await site.people.startSession(member.id); // a second phone

      // Whatever the deletion asks of the store or the login service, in order: request number `failAt` fails.
      const real = { ...kv };
      let asked = 0;
      const step = <A extends unknown[], R>(run: (...args: A) => Promise<R>) => async (...args: A) => {
        if (++asked === failAt) throw new Error("no answer");
        return run(...args);
      };
      Object.assign(kv, Object.fromEntries(Object.entries(real).map(([name, run]) => [name, step(run as (...args: unknown[]) => Promise<unknown>)])));
      const removeLogin = vi.spyOn(site.logins, "remove").mockImplementation(step(async () => {}));
      const { status } = await ask("/api/me", { as: member, method: "DELETE" });
      Object.assign(kv, real);
      if (asked < failAt) {
        expect(status).toBe(204);
        break;
      }
      failed++;
      expect([failAt, status]).toEqual([failAt, 500]);

      // Still logged in: they can try again. Logged out: the page tells them it is deleted, so it must be.
      const now = (await ask("/api/me", { as: member })).status;
      expect([failAt, (await ask("/api/me", { as: member, method: "DELETE" })).status]).toEqual([failAt, now === 200 ? 204 : 401]);
      expect((await ask("/api/me", { as: member })).status).toBe(401);
      expect(removeLogin).toHaveBeenCalled();
      expect([failAt, await kv.getText(`people/${member.id}`)]).toEqual([failAt, null]);
      expect((await kv.getAllText("")).filter((text) => text.includes(member.email))).toEqual([]);
      for (const hq of [id, elsewhere.id]) expect(await rolesIn(hq)).not.toHaveProperty(member.id);
      removeLogin.mockRestore();
    }
    expect(failed).toBeGreaterThan(10);
  });

  it("a login left over from a deleted account opens nothing, and the clean-up removes it", async () => {
    silent();
    const { member } = await band();
    const realDelete = kv.delete;
    kv.delete = (k) => (k.startsWith("sessions/") ? Promise.reject(new Error("no answer")) : realDelete(k));
    expect((await ask("/api/me", { as: member, method: "DELETE" })).status).toBe(500);
    kv.delete = realDelete;
    expect(await kv.list(`sessions/${member.id}/`)).toHaveLength(1);
    expect((await ask("/api/me", { as: member })).status).toBe(401);
    time += 401 * DAY;
    await site.people.clearOldSessions();
    expect(await kv.list(`sessions/${member.id}/`)).toEqual([]);
  });
});

describe("the roles", () => {
  interface Row {
    method: string;
    path?: (b: Band) => string | Promise<string>;
    body?: (b: Band) => unknown;
    /** What must be so first. */
    first?: (b: Band) => Promise<unknown>;
    /** The answers to the owner, an admin and a plain member. */
    want: [owner: number, admin: number, member: number];
  }
  const everyone = (status: number): Row["want"] => [status, status, status];
  const songId = async ({ id }: Band) => `/songs/${(await repoOf(id).createSong(SONG as never)).id}`;
  const gigId = async ({ id }: Band) => `/gigs/${(await repoOf(id).createGig(GIG)).id}`;
  async function trackId({ id }: Band) {
    const track = await repoOf(id).createTrack({ title: "Made Up Recording", size: 4 });
    await repoOf(id).putTrackPart(track.id, 0, new Uint8Array(4).buffer);
    return `/tracks/${track.id}`;
  }

  const ROWS: Record<string, Row> = {
    "add a song": { method: "POST", path: () => "/songs", body: () => SONG, want: everyone(201) },
    "change a song": { method: "PUT", path: songId, body: () => ({ capo: 2 }), want: everyone(200) },
    "delete a song": { method: "DELETE", path: songId, want: everyone(204) },
    "add a gig": { method: "POST", path: () => "/gigs", body: () => GIG, want: everyone(201) },
    "change a gig": { method: "PUT", path: gigId, body: () => ({ name: "Moved" }), want: everyone(200) },
    "delete a gig": { method: "DELETE", path: gigId, want: everyone(204) },
    "add a recording": { method: "POST", path: () => "/tracks", body: () => ({ title: "Take", size: 4 }), want: everyone(201) },
    "delete a recording": { method: "DELETE", path: trackId, want: everyone(204) },
    "see the HQ": { method: "GET", want: everyone(200) },
    "create an invite": { method: "POST", path: () => "/invite", want: everyone(200) },
    "cancel the invite": { method: "DELETE", path: () => "/invite", want: everyone(200) },
    leave: { method: "POST", path: () => "/leave", want: [403, 204, 204] },
    rename: { method: "PUT", body: () => ({ name: "New Name" }), want: [200, 200, 403] },
    "change the band cover photo": { method: "PUT", body: async (b) => ({ cover: await cover(b.id) }), want: [200, 200, 403] },
    "delete the HQ": { method: "DELETE", body: () => ({ name: HQ_NAME }), want: [204, 204, 403] },
    "bring the HQ back": {
      method: "POST",
      path: () => "/restore",
      first: (b) => site.hqs.remove(b.id, b.owner.id, HQ_NAME),
      want: [200, 200, 403],
    },
    "make a member an admin": { method: "PUT", path: (b) => `/members/${b.otherMember.id}`, body: () => ({ role: "admin" }), want: [200, 200, 403] },
    "remove a plain member": { method: "DELETE", path: (b) => `/members/${b.otherMember.id}`, want: [200, 200, 403] },
    "take admin away": { method: "PUT", path: (b) => `/members/${b.otherAdmin.id}`, body: () => ({ role: "member" }), want: [200, 403, 403] },
    "remove an admin": { method: "DELETE", path: (b) => `/members/${b.otherAdmin.id}`, want: [200, 403, 403] },
    "hand over the HQ": { method: "POST", path: () => "/owner", body: (b) => ({ personId: b.otherMember.id }), want: [200, 403, 403] },
  };
  const cases = Object.entries(ROWS).flatMap(([action, { want }]) => [
    [action, "owner", want[0], "role"] as const,
    [action, "admin", want[1], "role"] as const,
    [action, "member", want[2], "role"] as const,
    [action, "stranger", 403, "not-member"] as const,
    [action, "nobody", 401, "login"] as const,
  ]);

  // Every row of the role table in the spec, through the addresses.
  it.each(cases)("%s, asked by %s: %i", async (action, who, status, code) => {
    const { method, path, body, first } = ROWS[action];
    const b = await band();
    await first?.(b);
    const address = b.address + ((await path?.(b)) ?? "");
    const sent = await body?.(b);
    const people = { owner: b.owner, admin: b.admin, member: b.member, stranger: await someone("Sky"), nobody: undefined };
    const before = await everything();
    const res = await ask(address, { as: people[who], method, body: sent });
    expect(res.status).toBe(status);
    if (status < 400) return;
    expect((await res.json()).code).toBe(code);
    expect(await everything()).toEqual(before);
  });
});

describe("/api/hq", () => {
  it("creates an HQ, with you as its owner", async () => {
    const sam = await someone();
    const res = await ask("/api/hq", { as: sam, method: "POST", body: { name: " My Band " } });
    expect(res.status).toBe(201);
    const hq = (await res.json()) as HqDetails;
    expect(hq).toMatchObject({ name: "My Band", role: "owner", invite: null, members: [{ id: sam.id, isYou: true }] });
    expect(((await (await ask("/api/me", { as: sam })).json()) as Me).hqs.map((h) => h.id)).toEqual([hq.id]);
  });

  it("answers a change with the HQ as it is now", async () => {
    const { id, address, owner, member, otherMember } = await band();
    const change = async (method: string, path: string, body?: unknown) =>
      (await (await ask(address + path, { as: owner, method, body })).json()) as HqDetails;
    expect((await change("PUT", "", { name: "New Name" })).name).toBe("New Name");
    const { invite } = await change("POST", "/invite");
    expect(invite).toEqual({ code: (await hqNow(id)).invite.code, expiresAt: new Date(time + INVITE_MS).toISOString() });
    expect((await change("DELETE", "/invite")).invite).toBeNull();
    const roleOf = (hq: HqDetails, { id: who }: Someone) => hq.members.find((m) => m.id === who)?.role;
    expect(roleOf(await change("PUT", `/members/${member.id}`, { role: "admin" }), member)).toBe("admin");
    expect(roleOf(await change("DELETE", `/members/${otherMember.id}`), otherMember)).toBeUndefined();
    const handed = await change("POST", "/owner", { personId: member.id });
    expect([handed.role, roleOf(handed, member)]).toEqual(["admin", "owner"]);
  });

  it("a deleted HQ says so to its members until it is brought back", async () => {
    const { address, owner, member } = await band();
    expect((await ask(address, { as: owner, method: "DELETE", body: { name: "made up hq" } })).status).toBe(400);
    expect((await ask(address, { as: owner, method: "DELETE", body: { name: HQ_NAME } })).status).toBe(204);
    expect(await codeOf(await ask(address, { as: member }))).toEqual([410, "deleted"]);
    const back = await ask(`${address}/restore`, { as: owner, method: "POST" });
    expect(back.status).toBe(200);
    expect(((await back.json()) as HqDetails).deleted).toBeUndefined();
    expect((await ask(address, { as: member })).status).toBe(200);
  });

  it("nobody who isn't a member can be given a role, handed the HQ or removed", async () => {
    const { address, owner } = await band();
    const stranger = await someone();
    const before = await everything();
    const status = async (method: string, path: string, body?: unknown) => (await ask(address + path, { as: owner, method, body })).status;
    for (const id of [stranger.id, "x", "..%2F..%2Fhqs"]) {
      expect([id, await status("PUT", `/members/${id}`, { role: "admin" })]).toEqual([id, 404]);
      expect([id, await status("DELETE", `/members/${id}`)]).toEqual([id, 404]);
    }
    expect(await status("POST", "/owner", { personId: stranger.id })).toBe(404);
    expect(await everything()).toEqual(before);
  });
});

describe("the band cover photo", () => {
  const put = ({ address, admin }: Band, body: unknown) => ask(address, { as: admin, method: "PUT", body });
  async function covered() {
    const b = await band();
    const old = await cover(b.id);
    expect(((await (await put(b, { cover: old })).json()) as HqDetails).cover).toBe(old);
    return { b, old };
  }

  it("setting a cover from another HQ is refused", async () => {
    const { b, old } = await covered();
    const theirs = await cover((await band()).id);
    const before = await everything();
    for (const id of [theirs, NO_SUCH_ID]) {
      expect((await put(b, { cover: id })).status).toBe(400);
      expect((await put(b, { cover: id, name: "Half done" })).status).toBe(400);
    }
    expect(await everything()).toEqual(before);
    expect((await hqNow(b.id)).cover).toBe(old);
  });

  it("a refused name doesn't change the photo", async () => {
    const { b } = await covered();
    const next = await cover(b.id, 2);
    const before = await everything();
    for (const name of ["", 7, null, "x".repeat(61)]) expect((await put(b, { cover: next, name })).status).toBe(400);
    expect(await everything()).toEqual(before);
  });

  it("changes the name and the photo together, and deletes the replaced photo", async () => {
    const { b, old } = await covered();
    const next = await cover(b.id, 2);
    expect(await (await put(b, { cover: next, name: "New Name" })).json()).toMatchObject({ name: "New Name", cover: next });
    expect(await repoOf(b.id).getCover(old)).toBeNull();
    expect(await repoOf(b.id).getCover(next)).not.toBeNull();
    expect(await (await put(b, { cover: "" })).json()).toMatchObject({ name: "New Name", cover: "" });
    expect(await repoOf(b.id).getCover(next)).toBeNull();
  });

  it("setting the photo it already has keeps it", async () => {
    const { b, old } = await covered();
    expect((await put(b, { cover: old })).status).toBe(200);
    expect(await repoOf(b.id).getCover(old)).not.toBeNull();
  });

  it("a change of only the name keeps the photo", async () => {
    const { b, old } = await covered();
    expect(await (await put(b, { name: "New Name" })).json()).toMatchObject({ name: "New Name", cover: old });
    expect(await repoOf(b.id).getCover(old)).not.toBeNull();
  });

  it("keeps the old photo when saving the new one fails", async () => {
    const { b, old } = await covered();
    const next = await cover(b.id, 2);
    silent();
    const failing = vi.spyOn(kv, "setTextIfMatch").mockRejectedValue(new Error("storage is down"));
    expect((await put(b, { cover: next })).status).toBe(500);
    expect(failing).toHaveBeenCalled();
    expect((await hqNow(b.id)).cover).toBe(old);
    expect(await repoOf(b.id).getCover(old)).not.toBeNull();
  });

  it("a replaced photo that a gig uses is kept", async () => {
    const { b, old } = await covered();
    await repoOf(b.id).createGig({ ...GIG, cover: old });
    expect((await put(b, { cover: "" })).status).toBe(200);
    expect(await repoOf(b.id).getCover(old)).not.toBeNull();
  });

  it.each(["delete", "getAllText"] as const)("the change is saved even when clearing the old photo fails at %s", async (step) => {
    const { b, old } = await covered();
    const failing = vi.spyOn(kv, step).mockRejectedValue(new Error("storage is down"));
    expect((await put(b, { cover: "" })).status).toBe(200);
    expect(failing).toHaveBeenCalled();
    expect((await hqNow(b.id)).cover).toBe("");
    expect(await repoOf(b.id).getCover(old)).not.toBeNull();
  });
});

describe("invites", () => {
  it("shows which HQ it is for without a login, and never the photo's id", async () => {
    const { id, code, owner } = await band();
    const view = { hqId: id, hqName: HQ_NAME, invitedBy: "Olive", members: 5 };
    const res = await ask(`/api/invites/${code.toLowerCase().replace("-", "")}`);
    expect([res.status, await res.json()]).toEqual([200, { ...view, hasCover: false }]);
    expect((await ask(`/api/invites/${code}/photo`)).status).toBe(404);

    await site.hqs.setCover(id, owner.id, await cover(id, 9));
    expect(await (await ask(`/api/invites/${code}`)).json()).toEqual({ ...view, hasCover: true });
    const photo = await ask(`/api/invites/${code}/photo`);
    expect([photo.status, await photo.arrayBuffer()]).toEqual([200, jpeg(9)]);
    expect(photo.headers.get("Content-Type")).toBe("image/jpeg");
    expect(photo.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(photo.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("an ended invite shows neither its HQ's name nor its photo", async () => {
    const { id, code, owner } = await band();
    await site.hqs.setCover(id, owner.id, await cover(id));
    const stranger = await someone();
    const refused = async (ended: string) => {
      for (const [path, asking] of [["", {}], ["/photo", {}], ["/join", { as: stranger, method: "POST" }]] as const) {
        const res = await ask(`/api/invites/${ended}${path}`, asking);
        expect([path, res.status, await res.json()]).toEqual([path, 410, { code: "invite-ended", message: "This invite has ended." }]);
      }
    };
    expect((await ask(`/api/invites/${code}/photo`)).status).toBe(200);
    const next = await newInvite(id, owner);
    await refused(code); // replaced
    time += INVITE_MS;
    await refused(next); // too old
    const last = await newInvite(id, owner);
    await ask(`/api/hq/${id}/invite`, { as: owner, method: "DELETE" });
    await refused(last); // cancelled
    for (const never of ["K7QM-42XP", "x", "..%2F..%2Fhqs"]) await refused(never);
    expect(await rolesIn(id)).not.toHaveProperty(stranger.id);
  });

  it("joining needs a login, and lets you in at once", async () => {
    const { id, code, address } = await band();
    const sky = await someone("Sky");
    const join = (asking: Asking) => ask(`/api/invites/${code}/join`, { method: "POST", ...asking });
    expect(await codeOf(await join({}))).toEqual([401, "login"]);
    expect(await codeOf(await join({ as: sky, headers: { Origin: "https://evil.test" } }))).toEqual([403, "origin"]);
    expect((await ask(address, { as: sky })).status).toBe(403);
    const res = await join({ as: sky });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, name: HQ_NAME, role: "member" });
    expect((await ask(address, { as: sky })).status).toBe(200);
  });
});

describe("clean-up", () => {
  const cleanUp = (Authorization?: string, method = "GET") =>
    ask("/api/hq/clean-up", { method, headers: Authorization === undefined ? {} : { Authorization } });

  /** An HQ past its 30 days and a login past its 400. */
  async function leftovers() {
    const { id, owner } = await band();
    await site.hqs.remove(id, owner.id, HQ_NAME);
    time += RESTORE_MS + 400 * DAY;
    return id;
  }

  it("removes HQs and logins past their time", async () => {
    const id = await leftovers();
    const sam = await someone();
    expect((await cleanUp(`Bearer ${SECRET}`)).status).toBe(204);
    expect(await kv.getText(`hqs/${id}`)).toBeNull();
    expect(await kv.list("sessions/")).toEqual([expect.stringContaining(sam.id)]);
  });

  it("clean-up is a 404 without the secret, and when no secret is set", async () => {
    await leftovers();
    const before = await everything();
    const unknown = await ask("/api/hq/x/nope");
    const answer = async (res: Response) => [res.status, [...res.headers], await res.text()];
    const same = await answer(unknown);
    expect(same[0]).toBe(404);
    for (const sent of [undefined, "", "Bearer", "Bearer ", SECRET, `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(1)}`, "Bearer é", "Bearer undefined"]) {
      expect([sent, await answer(await cleanUp(sent))]).toEqual([sent, same]);
    }
    expect(await answer(await cleanUp(`Bearer ${SECRET}`, "POST"))).toEqual(same);
    for (const secret of [undefined, ""]) {
      handlers = [[/./, makeHqHandler(() => site, secret)]];
      for (const sent of [undefined, "Bearer", "Bearer ", "Bearer undefined"]) expect(await answer(await cleanUp(sent))).toEqual(same);
    }
    expect(await everything()).toEqual(before);
  });

  it("an HQ that can't be removed is logged and a 500, and old logins still go", async () => {
    const logged = silent();
    const id = await leftovers();
    const remove = kv.delete;
    kv.delete = async (k) => (k.startsWith("hqs/") ? Promise.reject(new Error("storage is down")) : remove(k));
    const res = await cleanUp(`Bearer ${SECRET}`);
    expect([res.status, await res.json()]).toEqual([500, { message: "Something went wrong" }]);
    expect(await kv.list("sessions/")).toEqual([]);
    expect(await kv.getText(`hqs/${id}`)).not.toBeNull();
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ errors: [expect.objectContaining({ message: "storage is down" })] }));
  });

  it("on the live site, reads the secret at each request", async () => {
    vi.stubEnv("SUPABASE_URL", "https://made-up.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "made-up");
    handlers = [[/./, liveHq]];
    for (const [secret, status] of [[undefined, 404], [SECRET, 204], ["", 404], ["another", 404]] as const) {
      vi.stubEnv("CRON_SECRET", secret);
      expect([secret, (await cleanUp(`Bearer ${SECRET}`)).status]).toEqual([secret, status]);
    }
  });

  it("runs once a day on Vercel", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(crons).toEqual([{ path: "/api/hq/clean-up", schedule: "0 19 * * *" }]);
  });
});

describe("every address", () => {
  /** Method, address and a body it would accept. */
  const changes = ({ address, member }: Band): [string, string, unknown?][] => [
    ["PUT", "/api/me", { displayName: "New" }],
    ["DELETE", "/api/me"],
    ["POST", "/api/hq", { name: "New" }],
    ["PUT", address, { name: "New" }],
    ["DELETE", address, { name: HQ_NAME }],
    ["POST", `${address}/restore`],
    ["POST", `${address}/leave`],
    ["POST", `${address}/owner`, { personId: member.id }],
    ["POST", `${address}/invite`],
    ["DELETE", `${address}/invite`],
    ["PUT", `${address}/members/${member.id}`, { role: "admin" }],
    ["DELETE", `${address}/members/${member.id}`],
  ];

  it("refuses a change from another site, and one without a login", async () => {
    const b = await band();
    const before = await everything();
    for (const [method, path, body] of changes(b)) {
      const res = await ask(path, { as: b.owner, method, body, headers: { Origin: "https://evil.test" } });
      expect([method, path, ...(await codeOf(res))]).toEqual([method, path, 403, "origin"]);
      expect([method, path, ...(await codeOf(await ask(path, { method, body })))]).toEqual([method, path, 401, "login"]);
    }
    for (const path of ["/api/me", b.address]) expect(await codeOf(await ask(path))).toEqual([401, "login"]);
    expect(await everything()).toEqual(before);
  });

  it("answers 400 for a body that isn't right, and changes nothing", async () => {
    const b = await band();
    const { address, owner, member } = b;
    const before = await everything();
    const wrong = async (method: string, path: string, body: unknown) =>
      expect([method, path, body, (await ask(path, { as: owner, method, body })).status]).toEqual([method, path, body, 400]);
    for (const [method, path, good] of changes(b).filter(([, , body]) => body !== undefined)) {
      for (const body of [undefined, null, 7, "x", [], {}]) await wrong(method, path, body);
      const [field] = Object.keys(good as object);
      for (const value of [null, 7, true, [], ["x"], { a: 1 }, "x".repeat(1000)]) await wrong(method, path, { [field]: value });
    }
    for (const cover of [null, 7, [], { a: 1 }, "x", "../../x"]) await wrong("PUT", address, { cover });
    for (const role of ["owner", "", "constructor"]) await wrong("PUT", `${address}/members/${member.id}`, { role });
    await wrong("POST", `${address}/owner`, { personId: "../people/x" });
    expect(await everything()).toEqual(before);
  });

  it("an HQ id that isn't one is refused like an HQ you aren't in", async () => {
    const sam = await someone();
    for (const id of [NO_SUCH_ID, "x", "..%2Fpeople", "constructor"]) {
      expect([id, ...(await codeOf(await ask(`/api/hq/${id}`, { as: sam })))]).toEqual([id, 403, "not-member"]);
      expect([id, ...(await codeOf(await ask(`/api/hq/${id}`, { as: sam, method: "PUT", body: { cover: "" } })))]).toEqual([id, 403, "not-member"]);
    }
  });

  it("answers 405 for another method and 404 for another address", async () => {
    const { address, owner, member, code } = await band();
    const status = async (method: string, path: string) => [method, path, (await ask(path, { as: owner, method })).status];
    const methods: [string, string[]][] = [
      ["/api/me", ["POST", "HEAD"]],
      ["/api/hq", ["GET", "PUT", "DELETE", "constructor"]],
      [address, ["POST", "HEAD", "constructor"]],
      ...["restore", "leave", "owner"].map((what): [string, string[]] => [`${address}/${what}`, ["GET", "PUT", "DELETE"]]),
      [`${address}/invite`, ["GET", "PUT"]],
      [`${address}/members/${member.id}`, ["GET", "POST"]],
      [`/api/invites/${code}`, ["POST", "DELETE"]],
      [`/api/invites/${code}/photo`, ["POST", "DELETE"]],
      [`/api/invites/${code}/join`, ["GET", "DELETE"]],
    ];
    for (const [path, refused] of methods) for (const method of refused) expect(await status(method, path)).toEqual([method, path, 405]);
    const unknown = ["/api/me/x", "/api/invites", `/api/invites/${code}/x`, `/api/invites/${code}/photo/x`, "/api/hq/%zz"];
    for (const rest of ["x", "members", "members/a/b", "invite/x", "constructor"]) unknown.push(`${address}/${rest}`);
    for (const path of unknown) for (const method of ["GET", "POST"]) expect(await status(method, path)).toEqual([method, path, 404]);
  });
});
