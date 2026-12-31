import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryKV } from "../../netlify/functions/lib/kv";
import { ValidationError } from "../../netlify/functions/lib/checks";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import { makeCoversHandler } from "../../netlify/functions/covers";
import { COULD_NOT_READ_PHOTO, MAX_COVER_BYTES } from "../../src/shared/types";

const U = "http://localhost";
const jsonReq = (method: string, path: string, body?: unknown) =>
  new Request(U + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
/** A few bytes that start like a JPEG; `n` makes each one different. */
const jpeg = (n = 1, size = 16) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0, n]);
  return b;
};
const SPOTIFY_COVER = "https://i.scdn.co/image/ab67706f00000002aaaa";
const spotifyServing = (bytes: Uint8Array) =>
  vi.fn(async () => new Response(bytes, { status: 200, headers: { "Content-Type": "image/jpeg" } }));

function setup(fetchFn: typeof fetch = vi.fn(async () => new Response(null, { status: 500 }))) {
  const kv = memoryKV();
  const repo = makeRepo(kv);
  const gigs = makeGigsHandler(repo, fetchFn);
  const covers = makeCoversHandler(repo);
  async function upload(bytes: Uint8Array = jpeg()) {
    const res = await covers(new Request(U + "/api/covers", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: bytes }));
    return { res, id: res.status === 201 ? ((await res.json()).id as string) : "" };
  }
  async function createGig(extra: Record<string, unknown> = {}) {
    const res = await gigs(jsonReq("POST", "/api/gigs", { name: "Pub", date: "2026-12-01", ...extra }));
    return { res, gig: await res.json() };
  }
  const coverBytes = async (id: string) => {
    const res = await covers(jsonReq("GET", `/api/covers/${id}`));
    return res.status === 200 ? new Uint8Array(await res.arrayBuffer()) : null;
  };
  return { kv, gigs, covers, upload, createGig, coverBytes };
}

describe("gig cover photo: uploading", () => {
  it("stores a photo and serves it back as an image, kept a day so someone removed from an HQ doesn't keep it for a year", async () => {
    const { upload, covers } = setup();
    const { res, id } = await upload(jpeg(7));
    expect(res.status).toBe(201);
    const got = await covers(jsonReq("GET", `/api/covers/${id}`));
    expect(got.status).toBe(200);
    expect(got.headers.get("Content-Type")).toBe("image/jpeg");
    expect(got.headers.get("Cache-Control")).toBe("private, max-age=86400");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(jpeg(7));
    expect((await covers(jsonReq("GET", "/api/covers/00000000-0000-4000-8000-000000000000"))).status).toBe(404);
  });

  it("refuses a photo over the size limit, an empty one, and a file that isn't a picture", async () => {
    const { upload } = setup();
    expect((await upload(jpeg(1, MAX_COVER_BYTES))).res.status).toBe(201);
    expect((await upload(jpeg(1, MAX_COVER_BYTES + 1))).res.status).toBe(400);
    expect((await upload(new Uint8Array(0))).res.status).toBe(400);
    expect((await upload(new TextEncoder().encode("<html>not a picture</html>"))).res.status).toBe(400);
  });
});

describe("gig cover photo: on a gig", () => {
  it("a gig without one has an empty cover, also when listed", async () => {
    const { gigs, createGig } = setup();
    const { gig } = await createGig();
    expect(gig.cover).toBe("");
    expect((await (await gigs(jsonReq("GET", "/api/gigs"))).json())[0].cover).toBe("");
  });

  it("a new gig can have an added photo, shown by get and list alike", async () => {
    const { gigs, upload, createGig } = setup();
    const { id } = await upload();
    const { res, gig } = await createGig({ cover: id });
    expect(res.status).toBe(201);
    expect(gig.cover).toBe(id);
    expect((await (await gigs(jsonReq("GET", `/api/gigs/${gig.id}`))).json()).cover).toBe(id);
    expect((await (await gigs(jsonReq("GET", "/api/gigs"))).json())[0].cover).toBe(id);
  });

  it("refuses a cover that was never uploaded", async () => {
    const { createGig } = setup();
    expect((await createGig({ cover: "00000000-0000-4000-8000-000000000000" })).res.status).toBe(400);
    expect((await createGig({ cover: "../songs/x" })).res.status).toBe(400);
  });

  it("copies the playlist's cover from Spotify when a new gig has no added photo", async () => {
    const fetchFn = spotifyServing(jpeg(9));
    const { createGig, coverBytes } = setup(fetchFn);
    const { gig } = await createGig({ spotifyCover: SPOTIFY_COVER });
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(gig.cover).not.toBe("");
    expect(await coverBytes(gig.cover)).toEqual(jpeg(9));
  });

  it("an added photo wins over the playlist cover, which isn't even fetched", async () => {
    const fetchFn = spotifyServing(jpeg(9));
    const { upload, createGig } = setup(fetchFn);
    const { id } = await upload(jpeg(2));
    const { gig } = await createGig({ cover: id, spotifyCover: SPOTIFY_COVER });
    expect(gig.cover).toBe(id);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("still saves the gig, without a cover, when Spotify's cover can't be copied", async () => {
    for (const fetchFn of [
      vi.fn(async () => new Response(null, { status: 404 })),
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
      spotifyServing(new TextEncoder().encode("<html>")),
    ]) {
      const { createGig } = setup(fetchFn as unknown as typeof fetch);
      const { res, gig } = await createGig({ spotifyCover: SPOTIFY_COVER });
      expect(res.status).toBe(201);
      expect(gig.cover).toBe("");
    }
  });

  it("only fetches covers from Spotify's own image servers", async () => {
    const fetchFn = spotifyServing(jpeg());
    const { createGig } = setup(fetchFn);
    for (const url of ["https://evil.example.com/x.jpg", "http://i.scdn.co/image/x", "https://i.scdn.co.evil.com/x"]) {
      expect((await createGig({ spotifyCover: url })).res.status).toBe(400);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("gig cover photo: changing it", () => {
  it("change and remove are gig saves; the photo they replace is deleted", async () => {
    const { gigs, upload, createGig, coverBytes } = setup();
    const first = (await upload(jpeg(1))).id;
    const second = (await upload(jpeg(2))).id;
    const { gig } = await createGig({ cover: first });

    const changed = await (await gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { cover: second, baseVersion: gig.updatedAt }))).json();
    expect(changed.cover).toBe(second);
    expect(changed.name).toBe("Pub");
    expect(await coverBytes(first)).toBeNull();

    const removed = await (await gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { cover: "", baseVersion: changed.updatedAt }))).json();
    expect(removed.cover).toBe("");
    expect(await coverBytes(second)).toBeNull();
  });

  it("a change from an out-of-date page is a conflict: nothing changes, and its photo is not kept", async () => {
    const { gigs, upload, createGig, coverBytes } = setup();
    const kept = (await upload(jpeg(1))).id;
    const { gig } = await createGig({ cover: kept });
    await gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { name: "Renamed", baseVersion: gig.updatedAt }));

    const late = (await upload(jpeg(2))).id;
    const res = await gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { cover: late, baseVersion: gig.updatedAt }));
    expect(res.status).toBe(409);
    expect((await res.json()).current).toMatchObject({ name: "Renamed", cover: kept });
    expect(await coverBytes(kept)).toEqual(jpeg(1));
    expect(await coverBytes(late)).toBeNull();
  });

  describe("a form sent more than once", () => {
    const id = "11111111-2222-4333-8444-555555555555";
    const listed = async ({ gigs }: ReturnType<typeof setup>) => (await gigs(jsonReq("GET", "/api/gigs"))).json();

    it("writes over the gig its first try made: the photo of that try goes, and the one it has by then stays", async () => {
      const site = setup();
      const { upload, createGig, coverBytes } = site;
      const { id: first } = await upload(jpeg(1));
      const made = await createGig({ id, cover: first });
      expect(made.gig).toMatchObject({ id, cover: first });
      const { id: second } = await upload(jpeg(2));
      const { res, gig } = await createGig({ id, attempt: 2, cover: second, name: "Club", start: "20:00" });
      expect(res.status).toBe(201);
      expect(gig).toMatchObject({ id, cover: second, name: "Club", start: "20:00" });
      expect(gig.updatedAt > made.gig.updatedAt).toBe(true);
      expect(await listed(site)).toEqual([gig]);
      expect(await coverBytes(first)).toBeNull();
      expect(await coverBytes(second)).toEqual(jpeg(2));
      // And a third time, now without a photo.
      expect((await createGig({ id, attempt: 3 })).gig).toMatchObject({ id, cover: "" });
      expect(await listed(site)).toHaveLength(1);
      expect(await coverBytes(second)).toBeNull();
      // Another form makes another gig.
      await createGig();
      expect(await listed(site)).toHaveLength(2);
    });

    /** A bandmate changes the gig that the form's first try made. */
    async function changedByBandmate({ gigs, upload, createGig }: ReturnType<typeof setup>) {
      const { gig: made } = await createGig({ id, cover: (await upload(jpeg(1))).id });
      const { id: theirs } = await upload(jpeg(2));
      const change = { name: "Moved", location: "Barn", cover: theirs, baseVersion: made.updatedAt };
      const changed = await (await gigs(jsonReq("PUT", `/api/gigs/${id}`, change))).json();
      return { theirs, changed };
    }

    it("makes a second gig when a bandmate has changed the first: theirs stays as it is, with its photo", async () => {
      const site = setup();
      const { upload, createGig, coverBytes } = site;
      const { theirs, changed } = await changedByBandmate(site);
      const { id: mine } = await upload(jpeg(3));
      const { res, gig } = await createGig({ id, attempt: 2, cover: mine });
      expect(res.status).toBe(201);
      expect(gig).toMatchObject({ name: "Pub", location: "", cover: mine });
      expect(gig.id).not.toBe(id);
      const all = await listed(site);
      expect(all).toHaveLength(2);
      expect(all).toEqual(expect.arrayContaining([changed, gig]));
      expect(await coverBytes(theirs)).toEqual(jpeg(2));
      expect(await coverBytes(mine)).toEqual(jpeg(3));
    });

    it("writes over that second gig with every further try, also when the answer to one got lost", async () => {
      const site = setup();
      const { upload, createGig, coverBytes } = site;
      const { theirs, changed } = await changedByBandmate(site);
      const { id: second } = await upload(jpeg(3));
      const { gig: lost } = await createGig({ id, attempt: 2, cover: second });
      const { id: third } = await upload(jpeg(4));
      const { gig } = await createGig({ id, attempt: 3, name: "Club", cover: third });
      expect(gig).toMatchObject({ id: lost.id, name: "Club", cover: third });
      const all = await listed(site);
      expect(all).toHaveLength(2);
      expect(all).toEqual(expect.arrayContaining([changed, gig]));
      expect(await coverBytes(theirs)).toEqual(jpeg(2));
      expect(await coverBytes(second)).toBeNull();
      expect(await coverBytes(third)).toEqual(jpeg(4));
      // Changed by somebody too: that one stays as well.
      await site.gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { name: "Moved too" }));
      await createGig({ id, attempt: 4 });
      expect((await listed(site)).map((g: { name: string }) => g.name).sort()).toEqual(["Moved", "Moved too", "Pub"]);
    });

    it.each([
      { what: "the first after the second", later: { attempt: 2 }, earlier: {} },
      { what: "the second after the third", later: { attempt: 3 }, earlier: { attempt: 2 } },
    ])("keeps what a later try made when an earlier one lands after it: $what", async ({ later, earlier }) => {
      const site = setup();
      const { upload, createGig, coverBytes } = site;
      const { id: old } = await upload(jpeg(1));
      const { id: newer } = await upload(jpeg(2));
      const { gig } = await createGig({ id, ...later, name: "Club", cover: newer });
      const { res, gig: answer } = await createGig({ id, ...earlier, cover: old });
      expect(res.status).toBe(201);
      expect(answer).toEqual(gig);
      expect(await listed(site)).toEqual([gig]);
      expect(await coverBytes(old)).toBeNull();
      expect(await coverBytes(newer)).toEqual(jpeg(2));
    });

    it.each([{}, { attempt: 2 }])("leaves the gig as it was when the same try arrives twice: %o", async (which) => {
      const site = setup();
      const { gig } = await site.createGig({ id, ...which });
      expect((await site.createGig({ id, ...which })).gig).toEqual(gig);
      expect(await listed(site)).toEqual([gig]);
    });

    it("answers a try that arrives twice with its gig as a bandmate changed it since, and makes no other", async () => {
      const site = setup();
      const { changed } = await changedByBandmate(site);
      expect((await site.createGig({ id })).gig).toEqual(changed);
      expect(await listed(site)).toEqual([changed]);
    });

    it("keeps the photo of a second gig that was stored, though its storage said it wasn't", async () => {
      const site = setup();
      await changedByBandmate(site);
      const { id: cover } = await site.upload(jpeg(3));
      const cutOff = {
        ...site.kv,
        setTextIfNew: async (k: string, v: string) => {
          if (await site.kv.setTextIfNew(k, v)) throw new Error("cut off");
          return false;
        },
      };
      await expect(makeRepo(cutOff).createGig({ id, attempt: 2, name: "Pub", date: "2026-12-01", cover })).rejects.toThrow("cut off");
      expect(await listed(site)).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Pub", cover })]));
      expect(await site.coverBytes(cover)).toEqual(jpeg(3));
    });

    it.each([{ id: "../songs/x" }, { id, attempt: 0 }, { id, attempt: 1.5 }, { id, attempt: "2" }])("refuses %o, and keeps no photo of it", async (wrong) => {
      const site = setup();
      const { id: cover } = await site.upload();
      expect((await site.createGig({ ...wrong, cover })).res.status).toBe(400);
      expect(await listed(site)).toEqual([]);
      expect(await site.coverBytes(cover)).toBeNull();
    });
  });

  it("deleting a gig deletes its cover photo", async () => {
    const { gigs, upload, createGig, coverBytes } = setup();
    const { id } = await upload();
    const { gig } = await createGig({ cover: id });
    expect((await gigs(jsonReq("DELETE", `/api/gigs/${gig.id}`))).status).toBe(204);
    expect(await coverBytes(id)).toBeNull();
  });

  it("Import Playlist fills in the cover only when the gig has none", async () => {
    const fetchFn = spotifyServing(jpeg(9));
    const { gigs, upload, createGig, coverBytes, kv } = setup(fetchFn);
    const { gig: bare } = await createGig();
    const filled = await (await gigs(jsonReq("PUT", `/api/gigs/${bare.id}`, { spotifyCover: SPOTIFY_COVER, baseVersion: bare.updatedAt }))).json();
    expect(await coverBytes(filled.cover)).toEqual(jpeg(9));

    const { id } = await upload(jpeg(2));
    const { gig: withPhoto } = await createGig({ cover: id });
    const before = (await kv.list("covers/")).length;
    const kept = await (await gigs(jsonReq("PUT", `/api/gigs/${withPhoto.id}`, { spotifyCover: SPOTIFY_COVER, setlist: [] }))).json();
    expect(kept.cover).toBe(id);
    // Nothing copied and left lying around.
    expect((await kv.list("covers/")).length).toBe(before);
  });
});

describe("gig cover photo: the repo decides", () => {
  it("checks the playlist cover link itself, whoever calls it", async () => {
    const fetchFn = spotifyServing(jpeg());
    const repo = makeRepo(memoryKV());
    await expect(
      repo.createGig({ name: "Pub", date: "2026-12-01", spotifyCover: "https://evil.example.com/x.jpg" }, fetchFn),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("an added photo wins: the repo doesn't fetch the playlist cover when the gig has or gets one", async () => {
    const fetchFn = spotifyServing(jpeg(9));
    const kv = memoryKV();
    const repo = makeRepo(kv);
    const id = await repo.saveCover(jpeg(2).buffer);
    const gig = await repo.createGig({ name: "Pub", date: "2026-12-01", cover: id, spotifyCover: SPOTIFY_COVER }, fetchFn);
    const kept = await repo.updateGig(gig.id, { spotifyCover: SPOTIFY_COVER }, fetchFn);
    expect(kept.cover).toBe(id);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("an out-of-date Import Playlist is a conflict before anything is fetched from Spotify", async () => {
    const fetchFn = spotifyServing(jpeg(9));
    const { gigs, createGig, kv } = setup(fetchFn);
    const { gig } = await createGig();
    await gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { name: "Renamed", baseVersion: gig.updatedAt }));
    const res = await gigs(jsonReq("PUT", `/api/gigs/${gig.id}`, { spotifyCover: SPOTIFY_COVER, baseVersion: gig.updatedAt }));
    expect(res.status).toBe(409);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await kv.list("covers/")).toEqual([]);
  });

  it("refuses a file that isn't a picture with the same words the phone uses", async () => {
    const { upload } = setup();
    const { res } = await upload(new TextEncoder().encode("<html>"));
    expect((await res.json()).message).toBe(COULD_NOT_READ_PHOTO);
  });
});

describe("gig cover photo: nothing left behind", () => {
  it("a new gig that fails to save doesn't keep the playlist cover it copied", async () => {
    const kv = memoryKV();
    const failing = { ...kv, setTextIfNew: async (k: string, v: string) => (k.startsWith("gigs/") ? Promise.reject(new Error("disk full")) : kv.setTextIfNew(k, v)) };
    const repo = makeRepo(failing);
    await expect(repo.createGig({ name: "Pub", date: "2026-12-01", spotifyCover: SPOTIFY_COVER }, spotifyServing(jpeg(9)))).rejects.toThrow();
    expect(await kv.list("covers/")).toEqual([]);
  });

  it("a new gig that was stored, though its storage said it wasn't, keeps its photo", async () => {
    const kv = memoryKV();
    const cutOff = { ...kv, setTextIfNew: async (k: string, v: string) => kv.setTextIfNew(k, v).then(() => Promise.reject(new Error("cut off"))) };
    const repo = makeRepo(cutOff);
    const cover = await repo.saveCover(jpeg(1).buffer);
    await expect(repo.createGig({ name: "Pub", date: "2026-12-01", cover })).rejects.toThrow("cut off");
    expect(await repo.listGigs()).toMatchObject([{ cover }]);
    expect(await repo.getCover(cover)).not.toBeNull();
  });

  it("changing a gig's photo again after a lost answer keeps the photo that was stored, and leaves no other one", async () => {
    const kv = memoryKV();
    const repo = makeRepo(kv);
    const first = await repo.saveCover(jpeg(1).buffer);
    const gig = await repo.createGig({ name: "Pub", date: "2026-12-01", cover: first });
    // The app uploads the photo again for each try.
    const [stored, again] = [await repo.saveCover(jpeg(2).buffer), await repo.saveCover(jpeg(2).buffer)];
    await repo.updateGig(gig.id, { cover: stored, baseVersion: gig.updatedAt });
    await expect(repo.updateGig(gig.id, { cover: again, baseVersion: gig.updatedAt })).rejects.toMatchObject({ current: { cover: stored } });
    expect(await kv.list("covers/")).toEqual([`covers/${stored}`]);
  });

  it("a failed save says why it failed, also when it can't be seen whether its photo is in use: that one stays", async () => {
    const kv = memoryKV();
    const repo = makeRepo(kv);
    const gig = await repo.createGig({ name: "Pub", date: "2026-12-01" });
    const cover = await repo.saveCover(jpeg(1).buffer);
    const down = async () => Promise.reject(new Error("read failed"));
    const unreadable = makeRepo({ ...kv, getText: down, getAllText: down });
    await expect(unreadable.createGig({ name: "", date: "2026-12-01", cover })).rejects.toThrow("name is required");
    await expect(unreadable.updateGig(gig.id, { name: "", cover })).rejects.toThrow("name is required");
    expect(await repo.getCover(cover)).not.toBeNull();
  });

  describe("creating a gig clears out photos no gig uses", () => {
    const DAY = 24 * 60 * 60 * 1000;
    beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
    afterEach(() => vi.useRealTimers());

    it("deletes unused photos over a day old, and keeps newer ones and every photo a gig uses", async () => {
      const start = new Date("2026-12-01T12:00:00Z").getTime();
      vi.setSystemTime(start);
      const { upload, createGig, coverBytes } = setup();
      const lost = (await upload(jpeg(1))).id;
      const used = (await upload(jpeg(2))).id;
      await createGig({ cover: used });

      vi.setSystemTime(start + DAY + 60_000);
      const fresh = (await upload(jpeg(3))).id;
      expect((await createGig()).res.status).toBe(201);
      expect(await coverBytes(lost)).toBeNull();
      expect(await coverBytes(used)).toEqual(jpeg(2));
      expect(await coverBytes(fresh)).toEqual(jpeg(3));
    });

    /** Two photos no gig uses, one of them the band cover photo, then a new gig a day later. */
    async function tidyWithBandCover(bandCover: (band: string) => Promise<string | undefined>) {
      const start = new Date("2026-12-01T12:00:00Z").getTime();
      vi.setSystemTime(start);
      let band = "";
      const repo = makeRepo(memoryKV(), { bandCover: () => bandCover(band) });
      band = await repo.saveCover(jpeg(1).buffer);
      const loose = await repo.saveCover(jpeg(2).buffer);

      vi.setSystemTime(start + DAY + 60 * 60 * 1000);
      await expect(repo.createGig({ name: "Pub", date: "2026-12-01" })).resolves.toMatchObject({ name: "Pub" });
      return { band: await repo.getCover(band), loose: await repo.getCover(loose) };
    }

    it("keeps the band cover photo and still deletes other unused photos", async () => {
      const { band, loose } = await tidyWithBandCover(async (id) => id);
      expect(band).not.toBeNull();
      expect(loose).toBeNull();
    });

    it("deletes no photo when the band cover photo can't be read", async () => {
      const { band, loose } = await tidyWithBandCover(async () => Promise.reject(new Error("down")));
      expect(band).not.toBeNull();
      expect(loose).not.toBeNull();
    });

    it("still creates the gig when the clear-out fails", async () => {
      vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
      const kv = memoryKV();
      const repo = makeRepo({ ...kv, list: async (p: string) => (p === "covers/" ? Promise.reject(new Error("down")) : kv.list(p)) });
      await expect(repo.createGig({ name: "Pub", date: "2026-12-01" })).resolves.toMatchObject({ name: "Pub" });
    });
  });
});

describe("a gig that was given the band cover photo's id", () => {
  async function gigWithBandCover(bandCover: (band: string) => Promise<string | undefined> = async (id) => id) {
    let band = "";
    const repo = makeRepo(memoryKV(), { bandCover: () => bandCover(band) });
    band = await repo.saveCover(jpeg(1).buffer);
    const other = await repo.saveCover(jpeg(2).buffer);
    const gig = await repo.createGig({ name: "Pub", date: "2026-12-01", cover: band });
    return { repo, band, other, gig };
  }

  it("keeps that photo when the gig's cover is changed, and still deletes an ordinary one", async () => {
    const { repo, band, other, gig } = await gigWithBandCover();
    await expect(repo.updateGig(gig.id, { cover: other })).resolves.toMatchObject({ cover: other });
    expect(await repo.getCover(band)).not.toBeNull();
    await repo.updateGig(gig.id, { cover: "" });
    expect(await repo.getCover(other)).toBeNull();
  });

  it("keeps that photo when the gig is deleted, and still deletes an ordinary one", async () => {
    const { repo, band, other, gig } = await gigWithBandCover();
    const plain = await repo.createGig({ name: "Show", date: "2026-12-02", cover: other });
    await repo.deleteGig(gig.id);
    await repo.deleteGig(plain.id);
    expect(await repo.getCover(band)).not.toBeNull();
    expect(await repo.getCover(other)).toBeNull();
  });

  it("keeps the photo, and still changes and deletes the gig, when the band cover photo can't be read", async () => {
    const { repo, band, other, gig } = await gigWithBandCover(async () => Promise.reject(new Error("down")));
    await expect(repo.updateGig(gig.id, { cover: other })).resolves.toMatchObject({ cover: other });
    await expect(repo.deleteGig(gig.id)).resolves.toBeUndefined();
    expect(await repo.getCover(band)).not.toBeNull();
    expect(await repo.getCover(other)).not.toBeNull();
  });
});

describe("deleting a song or recording that is in a gig with a cover photo", () => {
  async function gigWithCover(songId: string, repo: ReturnType<typeof makeRepo>) {
    const cover = await repo.saveCover(jpeg().buffer);
    const setlist = [
      { type: "song" as const, songId, note: "capo on" },
      { type: "break" as const, id: "b1", label: "Set 2" },
    ];
    return { cover, gig: await repo.createGig({ name: "Show", date: "2026-12-20", setlist, cover }) };
  }

  async function expectCoverKept(repo: ReturnType<typeof makeRepo>, id: string, cover: string) {
    const after = (await repo.getGig(id))!;
    expect(after).toMatchObject({ name: "Show", date: "2026-12-20", cover, songIds: [] });
    expect(after.setlist).toEqual([{ type: "break", id: "b1", label: "Set 2" }]);
    expect((await repo.listGigs())[0].cover).toBe(cover);
    expect(await repo.getCover(cover)).not.toBeNull();
  }

  it("keeps the gig's cover photo when a song is deleted", async () => {
    const repo = makeRepo(memoryKV());
    const [song] = await repo.importSongs([{ title: "Alpha", artist: "A" }]);
    const { cover, gig } = await gigWithCover(song.id, repo);
    await repo.deleteSong(song.id);
    await expectCoverKept(repo, gig.id, cover);
  });

  it("keeps it when a recording (and so its song) is deleted", async () => {
    const repo = makeRepo(memoryKV());
    const track = await repo.createTrack({ title: "Demo", size: 5 });
    await repo.putTrackPart(track.id, 0, new ArrayBuffer(5));
    const song = await repo.linkTrackSong(track.id);
    const { cover, gig } = await gigWithCover(song.id, repo);
    await repo.deleteTrack(track.id);
    await expectCoverKept(repo, gig.id, cover);
  });

  it("drops the old songIds list from a gig saved before setlists, so it can't disagree with the setlist", async () => {
    const kv = memoryKV();
    const repo = makeRepo(kv);
    const [a, b] = await repo.importSongs([{ title: "Alpha", artist: "A" }, { title: "Beta", artist: "A" }]);
    await kv.setText("gigs/old", JSON.stringify({ id: "old", name: "Old", date: "2026-01-01", songIds: [a.id, b.id] }));
    await repo.deleteSong(a.id);
    const stored = JSON.parse((await kv.getText("gigs/old"))!);
    expect(stored).not.toHaveProperty("songIds");
    expect(stored.setlist).toEqual([{ type: "song", songId: b.id }]);
  });
});
