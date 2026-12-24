import { memoryKV, type KV } from "../../netlify/functions/lib/kv.js";
import { makePeople, SESSION_MS, type People } from "../../netlify/functions/lib/people.js";
import { NotFoundError, ValidationError } from "../../netlify/functions/lib/repo.js";
import { LIMITS } from "../../src/shared/types.js";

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
    const person = await people.ensure({ ...PROOF, displayName: "  Sam ", suggestedName: " Sam Lee " });
    expect(person).toEqual({ id: ID, email: "sam@example.com", displayName: "Sam", suggestedName: "Sam Lee", hqIds: [] });
    expect(await people.get(ID)).toEqual(person);
  });

  it("is null when nobody has that id", async () => {
    expect(await people.get(ID)).toBeNull();
  });

  it.each([undefined, "", "   ", "a".repeat(LIMITS.displayName + 1)])("has no name when the proof says %j", async (name) => {
    const person = await people.ensure({ id: ID, email: PROOF.email, displayName: name, suggestedName: name });
    expect(person.displayName).toBe("");
    expect(person.suggestedName).toBe("");
  });

  it("logging in again keeps the chosen display name", async () => {
    await people.ensure(PROOF);
    await people.addHq(ID, "hq1");
    const again = await people.ensure({ id: ID, email: "new@example.com", displayName: "Other", suggestedName: "Google Sam" });
    const expected = { id: ID, email: "new@example.com", displayName: "Sam", suggestedName: "", hqIds: ["hq1"] };
    expect(again).toEqual(expected);
    expect(await people.get(ID)).toEqual(expected);
  });

  it("can change their display name, trimmed, up to the limit", async () => {
    await people.ensure(PROOF);
    const longest = "a".repeat(LIMITS.displayName);
    expect((await people.setDisplayName(ID, `  ${longest}  `)).displayName).toBe(longest);
    expect((await people.get(ID))?.displayName).toBe(longest);
    expect((await people.setDisplayName(ID, "B")).displayName).toBe("B");
  });

  it.each(["", "   ", "a".repeat(LIMITS.displayName + 1), 5, null, undefined])("refuses the display name %j", async (name) => {
    await people.ensure(PROOF);
    await expect(people.setDisplayName(ID, name)).rejects.toThrow(ValidationError);
    expect((await people.get(ID))?.displayName).toBe("Sam");
  });

  it("keeps each HQ once, and can leave it", async () => {
    await people.ensure(PROOF);
    await people.addHq(ID, "hq1");
    await people.addHq(ID, "hq2");
    await people.addHq(ID, "hq1");
    expect((await people.get(ID))?.hqIds).toEqual(["hq1", "hq2"]);
    await people.dropHq(ID, "hq1");
    await people.dropHq(ID, "never-joined");
    expect((await people.get(ID))?.hqIds).toEqual(["hq2"]);
  });

  it("keeps both of two changes made at once", async () => {
    await people.ensure(PROOF);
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
    await people.ensure(PROOF);
    await people.ensure({ id: OTHER_ID, email: "kit@example.com" });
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

  /** A watch on every way of reading the store. */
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
