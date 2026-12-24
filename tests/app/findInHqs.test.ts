import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HqSummary, Me } from "../../src/shared/hq";
import { findInHqs } from "../../src/app/findInHqs";

const hq = (id: string, more: Partial<HqSummary> = {}): HqSummary => ({ id, name: `HQ ${id}`, cover: "", role: "member", ...more });
const me = (...hqs: HqSummary[]): Me => ({ id: "p1", displayName: "Alex", suggestedName: "", email: "a@example.com", hqs });

/** The answers by address; anything else isn't found. */
let answers: Record<string, () => Promise<Response>>;
let asked: string[];
const found = async () => new Response(JSON.stringify({ id: "g1" }));
const refused = (status: number, code: string) => async () => new Response(JSON.stringify({ message: "No.", code }), { status });

beforeEach(() => {
  answers = {};
  asked = [];
  vi.stubGlobal("fetch", (path: string) => {
    asked.push(path);
    return (answers[path] ?? (async () => new Response('{"message":"Not found"}', { status: 404 })))();
  });
});
afterEach(() => vi.unstubAllGlobals());

it("answers with the other HQ that has it", async () => {
  answers["/api/hq/h3/songs/s1"] = found;
  expect(await findInHqs("songs", "s1", me(hq("h1"), hq("h2"), hq("h3")), "h1")).toBe("h3");
});

it("asks neither the HQ it came from nor a deleted one", async () => {
  const deleted = hq("h3", { deleted: { until: "2027-01-23T00:00:00.000Z", canRestore: true } });
  expect(await findInHqs("gigs", "g1", me(hq("h1"), hq("h2"), deleted), "h1")).toBeNull();
  expect(asked).toEqual(["/api/hq/h2/gigs/g1"]);
});

it("answers null, asking nothing, for someone with no other HQ", async () => {
  expect(await findInHqs("gigs", "g1", me(hq("h1")), "h1")).toBeNull();
  expect(asked).toEqual([]);
});

it.each<[string, () => Promise<Response>]>([
  ["refuses", refused(403, "not-member")],
  ["was deleted", refused(410, "deleted")],
  ["breaks", refused(500, "")],
  ["can't be reached", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["never answers", () => new Promise(() => {})],
])("an HQ that %s doesn't stop the others", async (_what, answer) => {
  answers["/api/hq/h2/gigs/g1"] = answer;
  answers["/api/hq/h3/gigs/g1"] = found;
  expect(await findInHqs("gigs", "g1", me(hq("h1"), hq("h2"), hq("h3")), "h1")).toBe("h3");
});

it("can't reach another address through an odd id", async () => {
  await findInHqs("gigs", "../songs?", me(hq("h1"), hq("h2")), "h1");
  expect(asked).toEqual(["/api/hq/h2/gigs/..%2Fsongs%3F"]);
});
