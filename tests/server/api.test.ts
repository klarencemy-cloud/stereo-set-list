import { describe, expect, it, vi } from "vitest";
import { memoryKV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { makeSongsHandler } from "../../netlify/functions/songs";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import { makeTracksHandler } from "../../netlify/functions/tracks";
import { CHUNK_SIZE } from "../../src/shared/types";

const U = "http://localhost";
const jsonReq = (method: string, path: string, body?: unknown) =>
  new Request(U + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const songBody = {
  title: "Wonderwall", artist: "Oasis", sourceUrl: null, originalKey: "F#m", bandKey: "F#m", capo: 2, content: "[Em]Today",
};

function setup() {
  const repo = makeRepo(memoryKV());
  return { songs: makeSongsHandler(repo), gigs: makeGigsHandler(repo), tracks: makeTracksHandler(repo) };
}

describe("songs API", () => {
  it("creates, updates, gets, lists and deletes", async () => {
    const { songs } = setup();
    const created = await songs(jsonReq("POST", "/api/songs", songBody));
    expect(created.status).toBe(201);
    const song = await created.json();
    expect(song.id).toBeTruthy();

    const put = await songs(jsonReq("PUT", `/api/songs/${song.id}`, { bandKey: "A" }));
    expect(put.status).toBe(200);
    expect((await put.json()).bandKey).toBe("A");

    expect((await (await songs(jsonReq("GET", `/api/songs/${song.id}`))).json()).bandKey).toBe("A");
    expect((await (await songs(jsonReq("GET", "/api/songs"))).json()).length).toBe(1);
    expect((await songs(jsonReq("DELETE", `/api/songs/${song.id}`))).status).toBe(204);
    expect((await songs(jsonReq("GET", `/api/songs/${song.id}`))).status).toBe(404);
  });

  it("404 for unknown id, 400 for invalid, 400 for bad JSON, 405 for bad method", async () => {
    const { songs } = setup();
    expect((await songs(jsonReq("GET", "/api/songs/nope"))).status).toBe(404);
    expect((await songs(jsonReq("PUT", "/api/songs/nope", { bandKey: "A" }))).status).toBe(404);
    const bad = await songs(jsonReq("POST", "/api/songs", { ...songBody, title: " " }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).message).toBeTruthy();
    const broken = await songs(new Request(U + "/api/songs", { method: "POST", body: "{nope" }));
    expect(broken.status).toBe(400);
    expect((await songs(jsonReq("PATCH", "/api/songs"))).status).toBe(405);
  });

  it("400 for a bad key or oversize content; list has no content", async () => {
    const { songs } = setup();
    const badKey = await songs(jsonReq("POST", "/api/songs", { ...songBody, bandKey: "H" }));
    expect(badKey.status).toBe(400);
    expect((await badKey.json()).message).toMatch(/bandKey/);
    const big = await songs(jsonReq("POST", "/api/songs", { ...songBody, content: "x".repeat(100_001) }));
    expect(big.status).toBe(400);
    expect((await big.json()).message).toMatch(/content/);

    const song = await (await songs(jsonReq("POST", "/api/songs", songBody))).json();
    expect((await songs(jsonReq("PUT", `/api/songs/${song.id}`, { originalKey: "X#" }))).status).toBe(400);
    const list = await (await songs(jsonReq("GET", "/api/songs"))).json();
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty("content");
    expect(list[0]).toMatchObject({ id: song.id, title: "Wonderwall", artist: "Oasis", bandKey: "F#m" });
  });
});

describe("songs batch import API", () => {
  it("creates songs from a track list", async () => {
    const { songs } = setup();
    const res = await songs(jsonReq("POST", "/api/songs/batch", { tracks: [{ title: "Yellow", artist: "Coldplay" }] }));
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: "Yellow", artist: "Coldplay", originalKey: "" });
  });

  it("makes one song when a form sends the same tracks twice at once", async () => {
    const { songs } = setup();
    const send = () => songs(jsonReq("POST", "/api/songs/batch", { tracks: [{ title: "Yellow", artist: "Coldplay" }], form: "11111111-2222-4333-8444-555555555555" }));
    const [a, b] = await Promise.all([send(), send()]);
    expect(await a.json()).toEqual(await b.json());
    expect(await (await songs(jsonReq("GET", "/api/songs"))).json()).toHaveLength(1);
  });

  it("rejects a bad body and has no other batch routes", async () => {
    const { songs } = setup();
    expect((await songs(jsonReq("POST", "/api/songs/batch", { tracks: "x" }))).status).toBe(400);
    expect((await songs(jsonReq("GET", "/api/songs/batch"))).status).toBe(404);
  });
});

describe("gigs API", () => {
  it("creates and gets a gig", async () => {
    const { gigs } = setup();
    const res = await gigs(jsonReq("POST", "/api/gigs", { name: "Pub", date: "2026-12-01", songIds: [] }));
    expect(res.status).toBe(201);
    const g = await res.json();
    expect((await gigs(jsonReq("GET", `/api/gigs/${g.id}`))).status).toBe(200);
    expect((await gigs(jsonReq("POST", "/api/gigs", { name: "x", date: "bad", songIds: [] }))).status).toBe(400);
    expect((await gigs(jsonReq("DELETE", `/api/gigs/${g.id}`))).status).toBe(204);
    expect((await gigs(jsonReq("GET", `/api/gigs/${g.id}`))).status).toBe(404);
  });
});

describe("gigs API setlists", () => {
  it("PUT with a setlist returns the setlist and matching songIds", async () => {
    const { songs, gigs } = setup();
    const song = await (
      await songs(
        jsonReq("POST", "/api/songs", {
          title: "A", artist: "x", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0, content: "",
        }),
      )
    ).json();
    const g = await (await gigs(jsonReq("POST", "/api/gigs", { name: "Pub", date: "2026-12-01" }))).json();
    const setlist = [{ type: "song", songId: song.id, note: "hi" }, { type: "break", id: "k", label: "Set 2" }];
    const res = await gigs(jsonReq("PUT", `/api/gigs/${g.id}`, { setlist }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.setlist).toEqual(setlist);
    expect(body.songIds).toEqual([song.id]);
    expect((await gigs(jsonReq("PUT", `/api/gigs/${g.id}`, { setlist: "bad" }))).status).toBe(400);
  });
});

describe("GET /api/tracks/:id/audio (streaming)", () => {
  // Two parts: a full first part, then 4 bytes.
  async function twoPartTrack() {
    const { tracks } = setup();
    const size = CHUNK_SIZE + 4;
    const t = await (await tracks(jsonReq("POST", "/api/tracks", { title: "Demo", size }))).json();
    const first = new Uint8Array(CHUNK_SIZE);
    first[0] = 7;
    first[CHUNK_SIZE - 1] = 8;
    await tracks(new Request(`${U}/api/tracks/${t.id}/parts/0`, { method: "PUT", body: first }));
    await tracks(new Request(`${U}/api/tracks/${t.id}/parts/1`, { method: "PUT", body: new Uint8Array([1, 2, 3, 4]) }));
    const get = (range?: string) =>
      tracks(new Request(`${U}/api/tracks/${t.id}/audio`, { headers: range ? { Range: range } : {} }));
    return { tracks, t, size, get };
  }

  it("answers a range with just those bytes, and says where they sit in the file", async () => {
    const { get, size } = await twoPartTrack();
    const res = await get("bytes=0-1");
    expect(res.status).toBe(206);
    expect(res.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Content-Range")).toBe(`bytes 0-1/${size}`);
    expect(res.headers.get("Content-Length")).toBe("2");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([7, 0]);
  });

  it("tags every answer with the track's ETag, so the phone can keep what it has for replays", async () => {
    const { get, t } = await twoPartTrack();
    expect((await get("bytes=0-1")).headers.get("ETag")).toBe(`"${t.id}"`);
    expect((await get(`bytes=${CHUNK_SIZE}-`)).headers.get("ETag")).toBe(`"${t.id}"`);
  });

  it("sends stored audio with the same type and caching as a stored part", async () => {
    const { tracks, t, get } = await twoPartTrack();
    const part = await tracks(jsonReq("GET", `/api/tracks/${t.id}/parts/0`));
    const stream = await get("bytes=0-1");
    for (const h of ["Content-Type", "Cache-Control"]) expect(stream.headers.get(h)).toBe(part.headers.get(h));
  });

  it("sends at most one stored part per answer; the player asks again for the rest", async () => {
    const { get, size } = await twoPartTrack();
    const first = await get("bytes=0-");
    expect(first.headers.get("Content-Range")).toBe(`bytes 0-${CHUNK_SIZE - 1}/${size}`);
    expect((await first.arrayBuffer()).byteLength).toBe(CHUNK_SIZE);
    const rest = await get(`bytes=${CHUNK_SIZE - 1}-`);
    expect(rest.headers.get("Content-Range")).toBe(`bytes ${CHUNK_SIZE - 1}-${CHUNK_SIZE - 1}/${size}`);
    const tail = await get(`bytes=${CHUNK_SIZE + 1}-`);
    expect(tail.headers.get("Content-Range")).toBe(`bytes ${CHUNK_SIZE + 1}-${size - 1}/${size}`);
    expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([2, 3, 4]);
  });

  it("treats a request with no Range as one from the start", async () => {
    const { get, size } = await twoPartTrack();
    const res = await get();
    expect(res.status).toBe(206);
    expect(res.headers.get("Content-Range")).toBe(`bytes 0-${CHUNK_SIZE - 1}/${size}`);
  });

  it("416 for a range past the end", async () => {
    const { get, size } = await twoPartTrack();
    const res = await get(`bytes=${size}-`);
    expect(res.status).toBe(416);
    expect(res.headers.get("Content-Range")).toBe(`bytes */${size}`);
  });

  it("404 for an unknown or unfinished track; 405 for other methods", async () => {
    const { tracks } = setup();
    expect((await tracks(jsonReq("GET", "/api/tracks/nope/audio"))).status).toBe(404);
    const t = await (await tracks(jsonReq("POST", "/api/tracks", { title: "Half", size: CHUNK_SIZE + 4 }))).json();
    await tracks(new Request(`${U}/api/tracks/${t.id}/parts/0`, { method: "PUT", body: new Uint8Array(CHUNK_SIZE) }));
    expect((await tracks(jsonReq("GET", `/api/tracks/${t.id}/audio`))).status).toBe(404);
    expect((await tracks(jsonReq("POST", `/api/tracks/${t.id}/audio`))).status).toBe(405);
  });
});

describe("tracks API", () => {
  it("rejects oversize tracks", async () => {
    const { tracks } = setup();
    const res = await tracks(jsonReq("POST", "/api/tracks", { title: "Big", size: 30_000_000 }));
    expect(res.status).toBe(400);
  });

  it("renames a track with PUT and 404s for an unknown one", async () => {
    const { tracks } = setup();
    const t = await (await tracks(jsonReq("POST", "/api/tracks", { title: "Demo", size: 5 }))).json();
    const ok = await tracks(jsonReq("PUT", `/api/tracks/${t.id}`, { title: "New" }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).title).toBe("New");
    expect((await tracks(jsonReq("PUT", `/api/tracks/${t.id}`, { title: "" }))).status).toBe(400);
    expect((await tracks(jsonReq("PUT", "/api/tracks/nope", { title: "X" }))).status).toBe(404);
  });

  it("listing removes unfinished uploads that are over a day old", async () => {
    const memory = memoryKV();
    const repo = makeRepo(memory);
    const tracks = makeTracksHandler(repo);
    const t = await repo.createTrack({ title: "Stuck", size: 7_000_000 });
    await memory.setText(
      `tracks/${t.id}`,
      JSON.stringify({ ...t, createdAt: new Date(Date.now() - 25 * 3600 * 1000).toISOString() }),
    );
    const res = await tracks(jsonReq("GET", "/api/tracks"));
    expect(res.status).toBe(200);
    expect(await memory.getText(`tracks/${t.id}`)).toBeNull();
  });

  it("GET /api/tracks/:id returns the track, 404 for unknown", async () => {
    const { tracks } = setup();
    const t = await (await tracks(jsonReq("POST", "/api/tracks", { title: "Demo", size: 5 }))).json();
    const res = await tracks(jsonReq("GET", `/api/tracks/${t.id}`));
    expect(res.status).toBe(200);
    expect((await res.json()).title).toBe("Demo");
    expect((await tracks(jsonReq("GET", "/api/tracks/nope"))).status).toBe(404);
  });

  it("POST /api/tracks/:id/song returns the linked song; 404 unknown; 400 unfinished", async () => {
    const { tracks, songs } = setup();
    const t = await (await tracks(jsonReq("POST", "/api/tracks", { title: "Demo", size: 5 }))).json();
    expect((await tracks(jsonReq("POST", `/api/tracks/${t.id}/song`))).status).toBe(400);
    await tracks(new Request(`${U}/api/tracks/${t.id}/parts/0`, { method: "PUT", body: new Uint8Array(5) }));
    const res = await tracks(jsonReq("POST", `/api/tracks/${t.id}/song`));
    expect(res.status).toBe(200);
    const song = await res.json();
    expect(song).toMatchObject({ title: "Demo", trackId: t.id });
    const list = await (await songs(jsonReq("GET", "/api/songs"))).json();
    expect(list.map((x: { id: string }) => x.id)).toEqual([song.id]);
    expect((await tracks(jsonReq("POST", "/api/tracks/nope/song"))).status).toBe(404);
    expect((await tracks(jsonReq("GET", `/api/tracks/${t.id}/song`))).status).toBe(405);
  });

  it("round-trips a part as raw bytes", async () => {
    const { tracks } = setup();
    const created = await tracks(jsonReq("POST", "/api/tracks", { title: "Demo", size: 5 }));
    expect(created.status).toBe(201);
    const t = await created.json();
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const put = await tracks(new Request(`${U}/api/tracks/${t.id}/parts/0`, { method: "PUT", body: bytes }));
    expect(put.status).toBe(204);
    const got = await tracks(jsonReq("GET", `/api/tracks/${t.id}/parts/0`));
    expect(got.status).toBe(200);
    expect(got.headers.get("Content-Type")).toBe("audio/mpeg");
    // Kept a day, though parts never change: someone removed from an HQ must not keep them for a year.
    expect(got.headers.get("Cache-Control")).toBe("private, max-age=86400");
    expect([...new Uint8Array(await got.arrayBuffer())]).toEqual([1, 2, 3, 4, 5]);
    expect((await tracks(jsonReq("GET", `/api/tracks/${t.id}/parts/9`))).status).toBe(404);
    expect((await (await tracks(jsonReq("GET", "/api/tracks"))).json()).length).toBe(1);
    expect((await tracks(jsonReq("DELETE", `/api/tracks/${t.id}`))).status).toBe(204);
  });
});

describe("error handling", () => {
  it("returns 400 for non-object JSON bodies", async () => {
    const { songs } = setup();
    for (const body of ["null", "5", '"x"', "[]"]) {
      const res = await songs(new Request(U + "/api/songs", { method: "POST", body }));
      expect(res.status).toBe(400);
      expect((await res.json()).message).toBeTruthy();
    }
  });

  it("returns a JSON 500 for unexpected errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const repo = { listSongs: async () => { throw new Error("boom"); } } as unknown as ReturnType<typeof makeRepo>;
    const res = await makeSongsHandler(repo)(jsonReq("GET", "/api/songs"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ message: "Something went wrong" });
    spy.mockRestore();
  });
});

describe("version conflicts", () => {
  it("PUT /api/songs/:id answers 409 with the stored song when baseVersion is out of date", async () => {
    const { songs } = setup();
    const song = await (await songs(jsonReq("POST", "/api/songs", songBody))).json();
    const first = await songs(jsonReq("PUT", `/api/songs/${song.id}`, { bandKey: "A", baseVersion: song.updatedAt }));
    expect(first.status).toBe(200);
    const stale = await songs(jsonReq("PUT", `/api/songs/${song.id}`, { bandKey: "G", baseVersion: song.updatedAt }));
    expect(stale.status).toBe(409);
    const body = await stale.json();
    expect(body.message).toMatch(/someone else changed/i);
    expect(body.current).toMatchObject({ id: song.id, bandKey: "A" });
    // No baseVersion (an older client): saved as before.
    expect((await songs(jsonReq("PUT", `/api/songs/${song.id}`, { bandKey: "G" }))).status).toBe(200);
  });

  it("PUT /api/gigs/:id answers 409 with the stored gig when baseVersion is out of date", async () => {
    const { gigs } = setup();
    const g = await (await gigs(jsonReq("POST", "/api/gigs", { name: "G", date: "2026-01-01" }))).json();
    expect(g.updatedAt).toBeTruthy();
    expect((await gigs(jsonReq("PUT", `/api/gigs/${g.id}`, { name: "New", baseVersion: g.updatedAt }))).status).toBe(200);
    const stale = await gigs(jsonReq("PUT", `/api/gigs/${g.id}`, { name: "Old", baseVersion: g.updatedAt }));
    expect(stale.status).toBe(409);
    expect((await stale.json()).current).toMatchObject({ id: g.id, name: "New", setlist: [], songIds: [] });
  });

  it("400 for a baseVersion that isn't text", async () => {
    const { gigs } = setup();
    const g = await (await gigs(jsonReq("POST", "/api/gigs", { name: "G", date: "2026-01-01" }))).json();
    expect((await gigs(jsonReq("PUT", `/api/gigs/${g.id}`, { name: "N", baseVersion: 5 }))).status).toBe(400);
  });
});
