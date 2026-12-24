import { describe, it, expect, vi, afterEach } from "vitest";
import { api, ApiError, conflictOf, googleLoginUrl, onAccessLost, type AccessLost } from "../../src/app/api";
import { clearSongCache, loadSetlist, peekSong, rememberSong } from "../../src/app/songCache";
import { clearLists } from "../../src/app/listCache";
import { FRESH_HEADER } from "../../src/sw/strategy";

afterEach(() => vi.unstubAllGlobals());

function stubFetch() {
  const fetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("api.getSong", () => {
  it("asks the offline worker for a fresh copy when told to", async () => {
    const fetch = stubFetch();
    await api.getSong("s1", { fresh: true });
    const init = fetch.mock.calls[0][1]!;
    expect(new Headers(init.headers).get(FRESH_HEADER)).toBe("1");
  });

  it("sends no fresh header by default", async () => {
    const fetch = stubFetch();
    await api.getSong("s1");
    const init = fetch.mock.calls[0][1];
    expect(new Headers(init?.headers).get(FRESH_HEADER)).toBeNull();
  });
});

describe("baseVersion and conflicts", () => {
  it("sends baseVersion with updates, and leaves it out when there is none", async () => {
    const fetch = stubFetch();
    await api.updateSong("s1", { bandKey: "A" }, "v1");
    await api.updateGig("g1", { name: "N" }, "v2");
    await api.updateGig("g1", { name: "N" });
    const bodies = fetch.mock.calls.map((c) => JSON.parse(c[1]!.body as string));
    expect(bodies).toEqual([{ bandKey: "A", baseVersion: "v1" }, { name: "N", baseVersion: "v2" }, { name: "N" }]);
  });

  it("a 409 carries the stored record", async () => {
    const current = { id: "s1", bandKey: "Am" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "Someone else changed this song.", current }), { status: 409 })));
    const err = await api.updateSong("s1", { bandKey: "A" }, "v1").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe("Someone else changed this song.");
    expect(conflictOf(err)).toEqual(current);
    expect(conflictOf(new ApiError(500, "x"))).toBeNull();
  });
});

describe("mutations clear the song cache themselves", () => {
  const song = (id: string) => ({
    id, title: id, artist: "", sourceUrl: null, originalKey: "A", bandKey: "A", capo: 0, content: "", bpm: null, beatsPerBar: null, updatedAt: "v1",
  });
  const gig = (id: string) => ({ id, name: id, date: "2026-01-01", setlist: [], songIds: [] });

  /** Answers like the server; `status` makes every non-GET fail with that status. */
  function server(status = 200) {
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method !== "GET" && status !== 200) {
        return new Response(JSON.stringify({ message: "no", current: song("s1") }), { status });
      }
      if (path === "/api/hq/h1/songs") return Response.json([song("s1"), song("s2")]);
      if (path.startsWith("/api/hq/h1/gigs/")) return Response.json(gig(path.split("/")[5]));
      if (path.startsWith("/api/hq/h1/tracks/")) return Response.json({ id: "t1", title: "T", songId: "s1" });
      if (method === "DELETE") return new Response(null, { status: 204 });
      return Response.json(song(path.split("/")[5]));
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  /** Two cached songs and two cached setlists. */
  async function seed() {
    clearSongCache();
    clearLists();
    rememberSong(song("s1"));
    rememberSong(song("s2"));
    await loadSetlist("g1");
    await loadSetlist("g2");
  }

  /** Which setlists the next load fetches again (i.e. were forgotten). */
  async function refetchedSetlists(fetch: ReturnType<typeof server>) {
    fetch.mockClear();
    await loadSetlist("g1");
    await loadSetlist("g2");
    return fetch.mock.calls.map((c) => c[0]).filter((p) => p.startsWith("/api/hq/h1/gigs/"));
  }

  it("updateSong forgets that song only", async () => {
    const fetch = server();
    await seed();
    await api.updateSong("s1", { bandKey: "B" }, "v1");
    expect(peekSong("s1")).toBeUndefined();
    expect(peekSong("s2")).toBeDefined();
    expect(await refetchedSetlists(fetch)).toEqual([]);
  });

  it("deleteSong forgets the song and every setlist (the server takes it out of them)", async () => {
    const fetch = server();
    await seed();
    await api.deleteSong("s1");
    expect(peekSong("s1")).toBeUndefined();
    expect(peekSong("s2")).toBeDefined();
    expect(await refetchedSetlists(fetch)).toEqual(["/api/hq/h1/gigs/g1", "/api/hq/h1/gigs/g2"]);
  });

  it("updateGig and deleteGig forget that gig's setlist only", async () => {
    const fetch = server();
    await seed();
    await api.updateGig("g1", { name: "N" }, "v1");
    expect(await refetchedSetlists(fetch)).toEqual(["/api/hq/h1/gigs/g1"]);
    await api.deleteGig("g2");
    expect(await refetchedSetlists(fetch)).toEqual(["/api/hq/h1/gigs/g2"]);
    expect(peekSong("s1")).toBeDefined();
  });

  it("renaming a track forgets its song; deleting one forgets everything", async () => {
    const fetch = server();
    await seed();
    await api.updateTrack("t1", "New");
    expect(peekSong("s1")).toBeUndefined();
    expect(peekSong("s2")).toBeDefined();
    await api.deleteTrack("t1");
    expect(peekSong("s2")).toBeUndefined();
    expect(await refetchedSetlists(fetch)).toEqual(["/api/hq/h1/gigs/g1", "/api/hq/h1/gigs/g2"]);
  });

  it("a failed save forgets nothing", async () => {
    const fetch = server(500);
    await seed();
    await expect(api.updateSong("s1", { bandKey: "B" })).rejects.toBeInstanceOf(ApiError);
    await expect(api.updateGig("g1", { name: "N" })).rejects.toBeInstanceOf(ApiError);
    expect(peekSong("s1")).toBeDefined();
    expect(await refetchedSetlists(fetch)).toEqual([]);
  });

  it("a conflict forgets the out-of-date copy", async () => {
    const fetch = server(409);
    await seed();
    await expect(api.updateSong("s1", { bandKey: "B" }, "old")).rejects.toBeInstanceOf(ApiError);
    expect(peekSong("s1")).toBeUndefined();
    await expect(api.updateGig("g1", { name: "N" }, "old")).rejects.toBeInstanceOf(ApiError);
    expect(await refetchedSetlists(fetch)).toEqual(["/api/hq/h1/gigs/g1"]);
  });
});

describe("losing access", () => {
  const answer = (status: number, body: object) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
  /** What the app is told while `run` fails, and the error the caller still gets. */
  async function told(run: () => Promise<unknown>) {
    const lost: AccessLost[] = [];
    const stop = onAccessLost((l) => lost.push(l));
    const error = await run().then(() => null, (e: unknown) => e as ApiError);
    stop();
    return { lost, error };
  }
  const EXPECTED: Record<string, AccessLost> = {
    login: { why: "login" },
    "not-member": { why: "not-member", hqId: "h1" },
    deleted: { why: "deleted", hqId: "h1", until: "2027-01-23", canRestore: true },
  };

  it.each([[401, "login"], [403, "not-member"], [410, "deleted"]])("a %s %s tells the app access is lost", async (status, code) => {
    answer(status, { message: "No.", code, name: "Band", until: "2027-01-23", canRestore: true });
    const { lost, error } = await told(() => api.listSongs());
    expect(lost).toEqual([EXPECTED[code]]);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, code, message: "No.", details: { name: "Band", until: "2027-01-23", canRestore: true } });
  });

  it("a 403 for a role doesn't", async () => {
    answer(403, { message: "Only the owner can do this.", code: "role" });
    const { lost, error } = await told(() => api.hq.makeOwner("h1", "p2"));
    expect(lost).toEqual([]);
    expect(error).toMatchObject({ status: 403, code: "role" });
  });

  it.each([
    [403, "origin"], [410, "invite-ended"], [400, "login"], [401, undefined], [403, "deleted"], [410, "not-member"],
    [500, "login"], [502, "not-member"], [503, "deleted"],
  ])("nor does a %s %s", async (status, code) => {
    answer(status, { message: "No.", code });
    expect((await told(() => api.listSongs())).lost).toEqual([]);
  });

  it("nor no signal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const { lost, error } = await told(() => api.me());
    expect(lost).toEqual([]);
    expect(error).toMatchObject({ status: 0 });
  });

  it("names the HQ the request was for, not the open one", async () => {
    answer(403, { message: "No.", code: "not-member" });
    expect((await told(() => api.hq.get("h2"))).lost).toEqual([{ why: "not-member", hqId: "h2" }]);
  });

  it("stops telling once asked to stop", async () => {
    const listener = vi.fn();
    onAccessLost(listener)();
    answer(401, { message: "No.", code: "login" });
    await expect(api.listSongs()).rejects.toBeInstanceOf(ApiError);
    expect(listener).not.toHaveBeenCalled();
  });

  it("a listener that fails keeps neither the others nor the caller from knowing", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fault = new Error("listener broke");
    const stop = onAccessLost(() => {
      throw fault;
    });
    answer(401, { message: "No.", code: "login" });
    const { lost, error } = await told(() => api.listSongs());
    stop();
    expect(lost).toEqual([{ why: "login" }]);
    expect(error).toMatchObject({ status: 401, code: "login" });
    expect(logged).toHaveBeenCalledWith(fault);
    logged.mockRestore();
  });
});

describe("people, logins, HQs and invites", () => {
  const CODE = "K7QM-42XP";
  const CALLS: [string, () => Promise<unknown>, string, string, unknown?][] = [
    ["me", () => api.me(), "GET", "/api/me"],
    ["saveMe", () => api.saveMe("Kla"), "PUT", "/api/me", { displayName: "Kla" }],
    ["deleteMe", () => api.deleteMe(), "DELETE", "/api/me"],
    ["signup", () => api.auth.signup({ email: "a@b.c", password: "p", displayName: "Kla", join: CODE }), "POST", "/api/auth/signup", { email: "a@b.c", password: "p", displayName: "Kla", join: CODE }],
    ["login", () => api.auth.login("a@b.c", "p"), "POST", "/api/auth/login", { email: "a@b.c", password: "p" }],
    ["confirm", () => api.auth.confirm("t", "p"), "POST", "/api/auth/confirm", { tokenHash: "t", password: "p" }],
    ["resend", () => api.auth.resend("a@b.c", CODE), "POST", "/api/auth/resend", { email: "a@b.c", join: CODE }],
    ["forgot", () => api.auth.forgot("a@b.c"), "POST", "/api/auth/forgot", { email: "a@b.c" }],
    ["reset", () => api.auth.reset("t", "p"), "POST", "/api/auth/reset", { tokenHash: "t", password: "p" }],
    ["logout", () => api.auth.logout(), "POST", "/api/auth/logout"],
    ["hq.create", () => api.hq.create("Band"), "POST", "/api/hq", { name: "Band" }],
    ["hq.get", () => api.hq.get("h2"), "GET", "/api/hq/h2"],
    ["hq.has", () => api.hq.has("h2", "gigs", "g1"), "GET", "/api/hq/h2/gigs/g1"],
    ["hq.update", () => api.hq.update("h2", { cover: "c1" }), "PUT", "/api/hq/h2", { cover: "c1" }],
    ["hq.delete", () => api.hq.delete("h2", "Band"), "DELETE", "/api/hq/h2", { name: "Band" }],
    ["hq.restore", () => api.hq.restore("h2"), "POST", "/api/hq/h2/restore"],
    ["hq.leave", () => api.hq.leave("h2"), "POST", "/api/hq/h2/leave"],
    ["hq.makeOwner", () => api.hq.makeOwner("h2", "p2"), "POST", "/api/hq/h2/owner", { personId: "p2" }],
    ["hq.newInvite", () => api.hq.newInvite("h2"), "POST", "/api/hq/h2/invite"],
    ["hq.endInvite", () => api.hq.endInvite("h2"), "DELETE", "/api/hq/h2/invite"],
    ["hq.setRole", () => api.hq.setRole("h2", "p2", "admin"), "PUT", "/api/hq/h2/members/p2", { role: "admin" }],
    ["hq.removeMember", () => api.hq.removeMember("h2", "p2"), "DELETE", "/api/hq/h2/members/p2"],
    ["invites.get", () => api.invites.get(CODE), "GET", `/api/invites/${CODE}`],
    ["invites.join", () => api.invites.join(CODE), "POST", `/api/invites/${CODE}/join`],
  ];
  const NO_BODY = ["deleteMe", "signup", "login", "confirm", "resend", "forgot", "reset", "logout", "hq.has", "hq.delete", "hq.leave"];

  it.each(CALLS)("%s", async (name, call, method, path, body) => {
    // As the server answers: with nothing at all, or with the record.
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => (NO_BODY.includes(name) ? new Response(null, { status: 204 }) : Response.json({ id: "x" })));
    vi.stubGlobal("fetch", fetch);
    expect(await call()).toEqual(NO_BODY.includes(name) ? undefined : { id: "x" });
    const [asked, init] = fetch.mock.calls[0];
    expect([init?.method ?? "GET", asked]).toEqual([method, path]);
    expect(init?.body === undefined ? undefined : JSON.parse(init.body as string)).toEqual(body);
  });

  it("has a test above for every method", () => {
    const names = (["auth", "hq", "invites"] as const).flatMap((group) => Object.keys(api[group]).map((m) => (group === "auth" ? m : `${group}.${m}`)));
    expect(CALLS.map(([name]) => name).sort()).toEqual(["me", "saveMe", "deleteMe", ...names].sort());
  });

  it("logging in with Google starts at an address, with the invite code when there is one", () => {
    expect(googleLoginUrl()).toBe("/api/auth/google");
    expect(googleLoginUrl(CODE)).toBe(`/api/auth/google?join=${CODE}`);
  });
});
