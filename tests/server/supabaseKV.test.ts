import { describe, expect, it } from "vitest";
import { escapeLike, isValidNamespace, supabaseKV } from "../../netlify/functions/lib/supabaseKV";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { fakeSupabase } from "./fakeSupabase";
import { kvContract } from "./kvContract";

const open = (server: ReturnType<typeof fakeSupabase>, namespace = "test-a", pageSize?: number) =>
  supabaseKV({ url: "https://x.supabase.co", secretKey: "k", namespace, pageSize, fetch: server.fetch });

// Two rows to a page, so listing has to ask for several.
kvContract("supabaseKV over a stand-in for Supabase", () => open(fakeSupabase(), "test-a", 2));

describe("supabaseKV helpers", () => {
  it("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLike("songs/")).toBe("songs/");
    expect(escapeLike("a_b%c\\d")).toBe("a\\_b\\%c\\\\d");
  });

  it("accepts only short lowercase namespaces", () => {
    for (const ok of ["prod", "dev", "test-1734500000000"]) expect(isValidNamespace(ok)).toBe(true);
    for (const bad of ["", "Prod", "prod/x", "a".repeat(41), "prod "]) expect(isValidNamespace(bad)).toBe(false);
  });

  it("refuses to build with a bad namespace", () => {
    expect(() => supabaseKV({ url: "https://x.supabase.co", secretKey: "k", namespace: "" })).toThrow(/namespace/);
  });
});

describe("supabaseKV when Supabase is failing", () => {
  const bytes = () => new Uint8Array([1, 2, 3]).buffer as ArrayBuffer;

  it("throws rather than say a song isn't there, or a change was made", async () => {
    const server = fakeSupabase();
    const kv = open(server);
    await kv.setText("songs/a", "x");
    server.failWhen(() => true);
    await expect(kv.getText("songs/a")).rejects.toThrow(/service is down/);
    await expect(kv.list("songs/")).rejects.toThrow();
    await expect(kv.setTextIfMatch("songs/a", "y", "1")).rejects.toThrow();
    await expect(kv.delete("songs/a")).rejects.toThrow();
  });

  it("never names an invite code or a login in an error, only where it was", async () => {
    const server = fakeSupabase();
    const kv = open(server);
    server.failWhen(() => true);
    for (const [place, secret] of [["invites/", "ABCD2345"], ["sessions/", "someone/0a1b2c"]]) {
      const key = place + secret;
      const calls: (() => Promise<unknown>)[] = [
        () => kv.getText(key),
        () => kv.setText(key, "x"),
        () => kv.getTextTagged(key),
        () => kv.setTextIfMatch(key, "x", "1"),
        () => kv.setTextIfNew(key, "x"),
        () => kv.delete(key),
        () => kv.list(key),
        () => kv.getAllText(key),
      ];
      for (const call of calls) {
        const { message }: Error = await call().then(() => Promise.reject(new Error("no failure")), (e) => e);
        expect(message).toContain(`${place}: `);
        expect(message).not.toContain(secret);
      }
    }
    await expect(kv.getText("songs/a")).rejects.toThrow("songs/a: ");
  });

  it("keeps a file findable when deleting it fails, so deleting again removes it", async () => {
    const server = fakeSupabase();
    const kv = open(server);
    await kv.setBytes("audio/t/0", bytes());
    server.failWhen((method, path) => method === "DELETE" && path.startsWith("/storage/"));
    await expect(kv.delete("audio/t/0")).rejects.toThrow();
    expect(await kv.list("audio/t/")).toEqual(["audio/t/0"]);
    server.failWhen(() => false);
    await kv.delete("audio/t/0");
    expect(await kv.list("audio/t/")).toEqual([]);
    expect(server.objects.size).toBe(0);
  });

  it("a recording deleted again after a failure leaves no file behind", async () => {
    const server = fakeSupabase();
    const repo = makeRepo(open(server));
    const track = await repo.createTrack({ title: "Demo", size: 3 });
    await repo.putTrackPart(track.id, 0, bytes());
    server.failWhen((method, path) => method === "DELETE" && path.startsWith("/storage/"));
    await expect(repo.deleteTrack(track.id)).rejects.toThrow();
    server.failWhen(() => false);
    await repo.deleteTrack(track.id);
    expect(server.objects.size).toBe(0);
    expect(server.rows.size).toBe(0);
  });

  it("never touches another namespace", async () => {
    const server = fakeSupabase();
    const [prod, dev] = [open(server, "prod"), open(server, "dev")];
    await prod.setText("songs/a", "live");
    await prod.setBytes("covers/c", bytes());
    await dev.delete("songs/a");
    await dev.delete("covers/c");
    expect(await dev.list("")).toEqual([]);
    expect(await prod.getText("songs/a")).toBe("live");
    expect(await prod.getBytes("covers/c")).not.toBeNull();
  });
});

describe("requests to Supabase", () => {
  async function band(songs: number) {
    const server = fakeSupabase();
    const repo = makeRepo(open(server));
    const made = await repo.importSongs(Array.from({ length: songs }, (_, i) => ({ title: `Song ${i}`, artist: "A" })));
    const gig = await repo.createGig({ name: "G", date: "2026-12-20", setlist: made.slice(0, 20).map((s) => ({ type: "song", songId: s.id })) });
    const count = async (run: () => Promise<unknown>) => {
      const before = server.requests.length;
      await run();
      return server.requests.length - before;
    };
    return { repo, gig, count };
  }

  it("a list costs one request, however many songs there are", async () => {
    const { repo, count } = await band(60);
    expect(await count(() => repo.listSongs())).toBe(1);
    expect(await count(() => repo.listGigs())).toBe(2);
  });

  it("opening a gig doesn't read its songs", async () => {
    const { repo, gig, count } = await band(25);
    expect(await count(() => repo.getGig(gig.id))).toBe(2);
    expect((await repo.getGig(gig.id))!.songIds).toHaveLength(20);
  });
});
