import { memoryKV, type KV } from "../../netlify/functions/lib/kv.js";
import { makePeople, SESSION_MS, type People } from "../../netlify/functions/lib/people.js";
import { NotFoundError, ValidationError } from "../../netlify/functions/lib/checks.js";
import { LIMITS } from "../../src/shared/types.js";
import { nobodyIsGone } from "./fakeLogins";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const DAY = 24 * 60 * 60 * 1000;
const PROOF = { id: ID, email: "sam@example.com", displayName: "Sam" };

let kv: KV;
let time: number;
let people: People;

beforeEach(() => {
  kv = memoryKV();
  time = Date.UTC(2026, 0, 1);
  people = makePeople(kv, () => time);
});

describe("a person", () => {
  it("is created on the first login", async () => {
    const person = await people.ensure({ ...PROOF, displayName: "  Sam ", suggestedName: " Sam Lee " }, nobodyIsGone);
    expect(person).toEqual({ id: ID, email: "sam@example.com", displayName: "Sam", suggestedName: "Sam Lee", hqIds: [] });
    expect(await people.get(ID)).toEqual(person);
  });

  it("is null when nobody has that id", async () => {
    expect(await people.get(ID)).toBeNull();
  });

  it.each([undefined, "", "   ", "a".repeat(LIMITS.displayName + 1)])("has no name when the proof says %j", async (name) => {
    const person = await people.ensure({ id: ID, email: PROOF.email, displayName: name, suggestedName: name }, nobodyIsGone);
    expect(person.displayName).toBe("");
    expect(person.suggestedName).toBe("");
  });

  it("logging in again keeps the chosen display name", async () => {
    await people.ensure(PROOF, nobodyIsGone);
    await people.addHq(ID, "hq1");
    const again = await people.ensure({ id: ID, email: "new@example.com", displayName: "Other", suggestedName: "Google Sam" }, nobodyIsGone);
    const expected = { id: ID, email: "new@example.com", displayName: "Sam", suggestedName: "", hqIds: ["hq1"] };
    expect(again).toEqual(expected);
    expect(await people.get(ID)).toEqual(expected);
  });

  describe("whose login has a new id", () => {
    const NEW = { ...PROOF, id: OTHER_ID, displayName: "Google Sam" };
    const gone = async () => true;

    it("is the same person when the login service no longer has the old one", async () => {
      await people.ensure(PROOF, nobodyIsGone);
      await people.addHq(ID, "hq1");
      const oldLogin = await people.startSession(ID);
      const asked: string[] = [];
      const again = await people.ensure(NEW, async (supabaseId) => (asked.push(supabaseId), true));
      expect(again).toEqual({ id: ID, email: PROOF.email, displayName: "Sam", suggestedName: "", hqIds: ["hq1"], supabaseId: OTHER_ID });
      expect(asked).toEqual([ID]);
      expect(await people.get(ID)).toEqual(again);
      expect(await people.get(OTHER_ID)).toBeNull();
      expect(await people.findSession(oldLogin)).toBeNull();
    });

    it("is found by the new id from then on, without asking, and stays logged in", async () => {
      await people.ensure(PROOF, nobodyIsGone);
      await people.ensure(NEW, gone);
      const login = await people.startSession(ID);
      const never = () => Promise.reject(new Error("asked"));
      expect(await people.ensure({ ...NEW, email: "new@example.com" }, never)).toMatchObject({ id: ID, email: "new@example.com", supabaseId: OTHER_ID });
      expect(await people.findSession(login)).not.toBeNull();
    });

    it("can get a new id more than once", async () => {
      const third = "33333333-3333-4333-8333-333333333333";
      await people.ensure(PROOF, nobodyIsGone);
      await people.ensure(NEW, gone);
      const asked: string[] = [];
      expect(await people.ensure({ ...NEW, id: third }, async (supabaseId) => (asked.push(supabaseId), true))).toMatchObject({ id: ID, supabaseId: third });
      expect(asked).toEqual([OTHER_ID]);
    });

    it("is someone new while the old login is still there, or the email is another", async () => {
      const first = await people.ensure(PROOF, nobodyIsGone);
      expect(await people.ensure(NEW, async () => false)).toMatchObject({ id: OTHER_ID, displayName: "Google Sam", hqIds: [] });
      const third = { ...NEW, id: "33333333-3333-4333-8333-333333333333", email: "kit@example.com" };
      expect(await people.ensure(third, gone)).toMatchObject({ id: third.id });
      expect(await people.get(ID)).toEqual(first);
    });

    it("is the one with the most HQs, when two accounts with the same email are gone", async () => {
      const ids = ["11111111-1111-4111-8111-111111111110", ID, "11111111-1111-4111-8111-111111111112"];
      for (const id of ids) await people.ensure({ ...PROOF, id }, nobodyIsGone);
      await people.addHq(ID, "hq1");
      expect(await people.ensure(NEW, gone)).toMatchObject({ id: ID, hqIds: ["hq1"], supabaseId: OTHER_ID });
    });

    it("keeps the login that was started while another was still asking", async () => {
      await people.ensure(PROOF, nobodyIsGone);
      const old = await people.startSession(ID);
      let first = "";
      await people.ensure(NEW, async () => {
        await people.ensure(NEW, gone);
        first = await people.startSession(ID);
        return true;
      });
      expect(await people.findSession(old)).toBeNull();
      expect(await people.findSession(first)).not.toBeNull();
    });

    it("changes nothing when the login service can't say, so the next try can still find them", async () => {
      const first = await people.ensure(PROOF, nobodyIsGone);
      const login = await people.startSession(ID);
      await expect(people.ensure(NEW, () => Promise.reject(new Error("no answer")))).rejects.toThrow("no answer");
      expect(await people.get(ID)).toEqual(first);
      expect(await people.get(OTHER_ID)).toBeNull();
      expect(await people.findSession(login)).not.toBeNull();
    });
  });

  it("can change their display name, trimmed, up to the limit", async () => {
    await people.ensure(PROOF, nobodyIsGone);
    const longest = "a".repeat(LIMITS.displayName);
    expect((await people.setDisplayName(ID, `  ${longest}  `)).displayName).toBe(longest);
    expect((await people.get(ID))?.displayName).toBe(longest);
    expect((await people.setDisplayName(ID, "B")).displayName).toBe("B");
  });

  it.each(["", "   ", "a".repeat(LIMITS.displayName + 1), 5, null, undefined])("refuses the display name %j", async (name) => {
    await people.ensure(PROOF, nobodyIsGone);
    await expect(people.setDisplayName(ID, name)).rejects.toThrow(ValidationError);
    expect((await people.get(ID))?.displayName).toBe("Sam");
  });

  it("keeps each HQ once, and can leave it", async () => {
    await people.ensure(PROOF, nobodyIsGone);
    await people.addHq(ID, "hq1");
    await people.addHq(ID, "hq2");
    await people.addHq(ID, "hq1");
    expect((await people.get(ID))?.hqIds).toEqual(["hq1", "hq2"]);
    await people.dropHq(ID, "hq1");
    await people.dropHq(ID, "never-joined");
    expect((await people.get(ID))?.hqIds).toEqual(["hq2"]);
  });

  it("keeps both of two changes made at once", async () => {
    await people.ensure(PROOF, nobodyIsGone);
    await Promise.all([people.addHq(ID, "hq1"), people.addHq(ID, "hq2"), people.setDisplayName(ID, "Sammy")]);
    const person = await people.get(ID);
    expect([...person!.hqIds].sort()).toEqual(["hq1", "hq2"]);
    expect(person!.displayName).toBe("Sammy");
  });

  it("can't be changed when they don't exist, but leaving an HQ is then nothing to do", async () => {
    await expect(people.setDisplayName(ID, "Sam")).rejects.toThrow(NotFoundError);
    await expect(people.addHq(ID, "hq1")).rejects.toThrow(NotFoundError);
    await people.dropHq(ID, "hq1");
    expect(await kv.list("")).toEqual([]);
  });

  it("is removed along with their logins, leaving other people's", async () => {
    await people.ensure(PROOF, nobodyIsGone);
    await people.ensure({ id: OTHER_ID, email: "kit@example.com" }, nobodyIsGone);
    const mine = await people.startSession(ID);
    const theirs = await people.startSession(OTHER_ID);
    await people.remove(ID);
    expect(await people.get(ID)).toBeNull();
    expect(await people.findSession(mine)).toBeNull();
    expect(await people.get(OTHER_ID)).not.toBeNull();
    expect((await people.findSession(theirs))?.personId).toBe(OTHER_ID);
  });
});

describe("a login", () => {
  it("stores no usable token", async () => {
    const cookie = await people.startSession(ID);
    const [personId, token] = cookie.split(".");
    expect(personId).toBe(ID);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = [...(await kv.list("")), ...(await kv.getAllText("sessions/"))].join();
    expect(stored).not.toContain(token);
    expect((await people.findSession(cookie))?.personId).toBe(ID);
  });

  it("gets a token of its own each time", async () => {
    expect(await people.startSession(ID)).not.toBe(await people.startSession(ID));
  });

  const watchReads = () => (["getText", "getTextTagged", "getAllText", "list"] as const).map((m) => vi.spyOn(kv, m));
  const timesRead = (reads: ReturnType<typeof watchReads>) => reads.reduce((n, r) => n + r.mock.calls.length, 0);

  const TOKEN_SHAPED = "a".repeat(43);
  it.each(["", "x", `${ID}.`, `${ID}.wrong`, "../people.x", `people/x.${TOKEN_SHAPED}`])(
    "refuses the malformed cookie %j without reading storage",
    async (c) => {
      const reads = watchReads();
      expect(await people.findSession(c)).toBeNull();
      expect(timesRead(reads)).toBe(0);
    },
  );

  it("looks up a well-formed cookie nobody was given, and refuses it", async () => {
    await people.startSession(ID);
    const reads = watchReads();
    expect(await people.findSession(`${OTHER_ID}.${TOKEN_SHAPED}`)).toBeNull();
    expect(timesRead(reads)).toBeGreaterThan(0);
  });

  it("refuses a right token with anything added, without reading storage", async () => {
    const cookie = await people.startSession(ID);
    const reads = watchReads();
    expect(await people.findSession(`${cookie}.x`)).toBeNull();
    expect(await people.findSession(`${cookie}a`)).toBeNull();
    expect(timesRead(reads)).toBe(0);
  });

  it("refuses a login older than 400 days", async () => {
    expect(SESSION_MS).toBe(400 * DAY);
    const cookie = await people.startSession(ID);
    time += 399 * DAY;
    expect(await people.findSession(cookie)).not.toBeNull();
    time += 2 * DAY;
    expect(await people.findSession(cookie)).toBeNull();
  });

  it("clears only the logins older than 400 days", async () => {
    const old = await people.startSession(ID);
    time += 2 * DAY;
    const newer = await people.startSession(ID);
    time += 399 * DAY;
    await people.clearOldSessions();
    expect(await kv.list("sessions/")).toHaveLength(1);
    expect(await people.findSession(old)).toBeNull();
    expect(await people.findSession(newer)).not.toBeNull();
  });

  it("a storage failure is an error, not 'logged out'", async () => {
    const validCookie = await people.startSession(ID);
    const down = async () => Promise.reject(new Error("storage is down"));
    const failing: KV = { ...kv, getText: down, getTextTagged: down };
    await expect(makePeople(failing).findSession(validCookie)).rejects.toThrow("storage is down");
  });

  it("can be ended on its own", async () => {
    const one = await people.startSession(ID);
    const two = await people.startSession(ID);
    await people.endSession((await people.findSession(one))!);
    expect(await people.findSession(one)).toBeNull();
    expect(await people.findSession(two)).not.toBeNull();
  });

  it("ending all logins leaves other people's", async () => {
    const one = await people.startSession(ID);
    const two = await people.startSession(ID);
    const theirs = await people.startSession(OTHER_ID);
    await people.endAllSessions(ID);
    expect(await people.findSession(one)).toBeNull();
    expect(await people.findSession(two)).toBeNull();
    expect(await people.findSession(theirs)).not.toBeNull();
  });
});
