import { makeCoversHandler } from "../../netlify/functions/covers";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import { inHq, LOGIN_COOKIE, siteOver, type Handler, type Site } from "../../netlify/functions/lib/access";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { hqDataPrefix, scopedKV } from "../../netlify/functions/lib/scopedKV";
import { makeSongsHandler } from "../../netlify/functions/songs";
import { makeTracksHandler } from "../../netlify/functions/tracks";
import { moveIntoHq } from "../../scripts/lib/moveIntoHq";
import type { Gig, Song, SongSummary, Track } from "../../src/shared/types";
import { fakeLogins, nobodyIsGone } from "./fakeLogins";

const HQ_NAME = "Made Up HQ";
const SONG = { title: "Made Up Song", artist: "Nobody", sourceUrl: null, originalKey: "G", bandKey: "A", capo: 0, content: "[ch]G[/ch] la", bpm: null, beatsPerBar: null };
/** As records were saved before gigs had cover photos, breaks or versions, and songs a tempo or original recording. */
const OLD_GIG_ID = "11111111-1111-4111-8111-111111111111";
const OLD_SONG_ID = "22222222-2222-4222-8222-222222222222";
const jpeg = (n = 1) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, 2, 3, 4, 5, 6, 7, 8]).buffer;

let kv: KV;
let site: Site;
let cookie: string;
let ownerId: string;
let hqId: string;

/** The band as the site without logins kept it: at the top of the store. */
async function originalBand() {
  const repo = makeRepo(kv);
  const one = await repo.createSong(SONG);
  const two = await repo.createSong({ ...SONG, title: "Another Made Up Song" });
  const cover = await repo.saveCover(jpeg());
  const gig = await repo.createGig({ name: "Made Up Gig", date: "2099-01-01", cover, setlist: [{ type: "song", songId: one.id }, { type: "song", songId: two.id }] });
  const track = await repo.createTrack({ title: "Made Up Recording", size: 3 });
  await repo.putTrackPart(track.id, 0, new Uint8Array([7, 8, 9]).buffer);
  await kv.setText(`songs/${OLD_SONG_ID}`, JSON.stringify({ id: OLD_SONG_ID, title: "Old", artist: "Nobody", sourceUrl: null, originalKey: "C", bandKey: "C", capo: 0, content: "", updatedAt: "2026-01-01T00:00:00.000Z" }));
  await kv.setText(`gigs/${OLD_GIG_ID}`, JSON.stringify({ id: OLD_GIG_ID, name: "Old Gig", date: "2026-01-01", songIds: [OLD_SONG_ID] }));
  return { one, two, cover, gig, track };
}

beforeEach(async () => {
  kv = memoryKV();
  site = siteOver(kv, fakeLogins().logins);
  ownerId = crypto.randomUUID();
  await site.people.ensure({ id: ownerId, email: "nobody@example.com", displayName: "Nobody" }, nobodyIsGone);
  cookie = await site.people.startSession(ownerId);
  hqId = (await site.hqs.create(ownerId, HQ_NAME)).id;
});

async function contents(store: KV = kv): Promise<Record<string, unknown>> {
  const all = await Promise.all((await store.list("")).map(async (k) => [k, (await store.getText(k)) ?? [...new Uint8Array((await store.getBytes(k))!)]]));
  return Object.fromEntries(all);
}
const inTheHq = () => scopedKV(kv, hqDataPrefix(hqId));
const move = (dryRun = false) => moveIntoHq(kv, hqId, { dryRun });

/** Runs `work`, which must be refused, and checks that nothing at all changed. */
async function refused(work: () => Promise<unknown>, why: RegExp) {
  const before = await contents();
  await expect(work()).rejects.toThrow(why);
  expect(await contents()).toEqual(before);
}

/** Asks the site's own functions, as a member of the HQ. */
function ask(path: string): Promise<Response> {
  const handlers: Record<string, Handler> = {
    songs: inHq(makeSongsHandler, () => site),
    gigs: inHq((repo) => makeGigsHandler(repo), () => site),
    tracks: inHq(makeTracksHandler, () => site),
    covers: inHq(makeCoversHandler, () => site),
  };
  const address = new URL(`https://band.test/api/hq/${hqId}/${path}`);
  return handlers[path.split("/")[0]](new Request(address, { headers: { Cookie: `${LOGIN_COOKIE}=${cookie}` } }));
}
const read = async <T>(path: string) => {
  const res = await ask(path);
  expect([path, res.status]).toEqual([path, 200]);
  return (await res.json()) as T;
};

describe("moveIntoHq", () => {
  it("copies every song, gig, recording, photo and audio part, with the same ids", async () => {
    const { one, two, cover, gig, track } = await originalBand();
    const before = makeRepo(kv);
    const [songs, gigs, tracks] = [await before.listSongs(), await before.listGigs(), await before.listTracks()];

    const report = await move();
    // The recording became a song too.
    expect(report).toEqual({ copied: 9, skipped: 0, deleted: 0, mismatches: [], byPrefix: { "songs/": 4, "gigs/": 2, "tracks/": 1, "covers/": 1, "audio/": 1 } });

    // Through the site's own functions, everything reads just as it did.
    expect(await read<SongSummary[]>("songs")).toEqual(songs);
    expect(await read<Gig[]>("gigs")).toEqual(gigs);
    expect(await read<Track[]>("tracks")).toEqual(tracks);
    expect(await read<Song>(`songs/${one.id}`)).toEqual(await before.getSong(one.id));
    expect(await read<Song>(`songs/${OLD_SONG_ID}`)).toEqual(await before.getSong(OLD_SONG_ID));
    expect((await read<Gig>(`gigs/${gig.id}`)).setlist).toMatchObject([{ songId: one.id }, { songId: two.id }]);
    expect((await read<Gig>(`gigs/${OLD_GIG_ID}`)).setlist).toMatchObject([{ songId: OLD_SONG_ID }]);
    expect(await (await ask(`covers/${cover}`)).arrayBuffer()).toEqual(jpeg());
    expect([...new Uint8Array(await (await ask(`tracks/${track.id}/audio`)).arrayBuffer())]).toEqual([7, 8, 9]);
  });

  it("leaves the originals, people and logins untouched", async () => {
    await originalBand();
    await site.hqs.newInvite(hqId, ownerId);
    const other = (await site.hqs.create(ownerId, "Another HQ")).id;
    await makeRepo(scopedKV(kv, hqDataPrefix(other))).createSong(SONG);
    const before = await contents();
    await move();
    const after = await contents();
    expect(Object.fromEntries(Object.entries(after).filter(([k]) => !k.startsWith(hqDataPrefix(hqId))))).toEqual(before);
  });

  it("reads only the band's own data, and never deletes or changes a thing", async () => {
    await originalBand();
    const touched: string[] = [];
    const watched: KV = {
      ...kv,
      getText: (k) => (touched.push(k), kv.getText(k)),
      getBytes: (k) => (touched.push(k), kv.getBytes(k)),
      list: (p) => (touched.push(p), kv.list(p)),
      setText: (k, v) => (expect(k).toMatch(hqDataPrefix(hqId)), kv.setText(k, v)),
      setBytes: (k, v) => (expect(k).toMatch(hqDataPrefix(hqId)), kv.setBytes(k, v)),
      setTextIfMatch: () => Promise.reject(new Error("changed")),
      delete: () => Promise.reject(new Error("deleted")),
    };
    await moveIntoHq(watched, hqId, { dryRun: false });
    const own = new RegExp(`^(songs|gigs|tracks|events|categories|covers|audio)/|^${hqDataPrefix(hqId)}`);
    expect(touched.filter((k) => !own.test(k))).toEqual([`hqs/${hqId}`]);
  });

  it("a dry run writes nothing", async () => {
    await originalBand();
    const before = await contents();
    expect(await move(true)).toMatchObject({ copied: 9, skipped: 0, deleted: 0, mismatches: [] });
    expect(await contents()).toEqual(before);
  });

  it("refuses an HQ that doesn't exist or is deleted", async () => {
    await originalBand();
    for (const dryRun of [true, false]) {
      await refused(() => moveIntoHq(kv, crypto.randomUUID(), { dryRun }), /no HQ/);
      for (const id of ["", "..", `../${hqId}`, `${hqId}/songs`, hqId.slice(1)]) await refused(() => moveIntoHq(kv, id, { dryRun }), /isn't an HQ's id/);
    }
    await site.hqs.remove(hqId, ownerId, HQ_NAME);
    for (const dryRun of [true, false]) await refused(() => move(dryRun), /deleted/);
  });

  it("refuses when there is no original data (a mistyped namespace)", async () => {
    for (const dryRun of [true, false]) await refused(() => move(dryRun), /nothing to move/);
  });

  it("refuses when the HQ holds anything that isn't in the original data", async () => {
    await originalBand();
    const song = await makeRepo(inTheHq()).createSong(SONG);
    for (const dryRun of [true, false]) await refused(() => move(dryRun), new RegExp(`songs/${song.id}`));
  });

  it("says what an event and the categories in the HQ are", async () => {
    await originalBand();
    const repo = makeRepo(inTheHq());
    const { id: categoryId } = await repo.createCategory({ name: "Photos", colour: "pink" });
    const [event] = await repo.createEvents({ title: "Shoot", categoryId, date: "2026-12-25", start: "", end: "", location: "", notes: "" });
    await refused(move, new RegExp(`events/${event.id} \\(an event\\)`));
    await refused(move, /categories\/all \(the categories\)/);
  });

  it("refuses when the HQ was given a band cover photo first, and says that is what it is", async () => {
    await originalBand();
    const photo = await makeRepo(inTheHq()).saveCover(jpeg(2));
    await site.hqs.setCover(hqId, ownerId, photo);
    await refused(move, new RegExp(`covers/${photo} \\(the band cover photo\\)`));
  });

  it("refuses when a song in the HQ was edited since an earlier run", async () => {
    const { one } = await originalBand();
    await move();
    await makeRepo(inTheHq()).updateSong(one.id, { title: "Edited in the HQ" });
    for (const dryRun of [true, false]) await refused(() => move(dryRun), new RegExp(`songs/${one.id}.*create a new HQ and move into that`));
  });

  it("refuses when the original was edited since an earlier run, which would undo what the HQ has", async () => {
    const { one } = await originalBand();
    await move();
    await makeRepo(kv).updateSong(one.id, { title: "Edited in the original" });
    await refused(move, new RegExp(`songs/${one.id}`));
  });

  it("never names what is stored, only where", async () => {
    const { one } = await originalBand();
    await move();
    await makeRepo(inTheHq()).updateSong(one.id, { title: "A Secret Title" });
    const refusal: Error = await move().then(() => Promise.reject(new Error("not refused")), (e) => e);
    expect(refusal.message).toContain(one.id);
    expect(refusal.message).not.toMatch(/Secret|Made Up/);
  });

  it("run again after it finished, writes nothing and says so", async () => {
    await originalBand();
    await move();
    const readOnly: KV = { ...kv, setText: () => Promise.reject(new Error("written")), setBytes: () => Promise.reject(new Error("written")) };
    expect(await moveIntoHq(readOnly, hqId, { dryRun: false })).toMatchObject({ copied: 0, skipped: 9, mismatches: [] });
  });

  it("a run cut short can be run again to the end", async () => {
    await originalBand();
    const all = (await contents()) as Record<string, unknown>;
    const originals = Object.keys(all).filter((k) => /^(songs|gigs|tracks|covers|audio)\//.test(k));
    for (let stop = 0; stop < originals.length; stop++) {
      for (const k of await inTheHq().list("")) await inTheHq().delete(k);
      let writes = 0;
      const cut = () => {
        if (writes++ === stop) throw new Error("cut short");
      };
      const failing: KV = { ...kv, setText: async (k, v) => (cut(), kv.setText(k, v)), setBytes: async (k, v) => (cut(), kv.setBytes(k, v)) };
      await expect(moveIntoHq(failing, hqId, { dryRun: false })).rejects.toThrow("cut short");
      expect(await inTheHq().list("")).toHaveLength(stop);
      expect(await move()).toMatchObject({ copied: originals.length - stop, skipped: stop, mismatches: [] });
      expect(await contents(inTheHq())).toEqual(Object.fromEntries(originals.map((k) => [k, all[k]])));
    }
  });

  it("says so when an item doesn't read back the same", async () => {
    const { cover } = await originalBand();
    const store: KV = { ...kv, setBytes: (k, v) => kv.setBytes(k, k.endsWith(cover) ? jpeg(9) : v) };
    expect((await moveIntoHq(store, hqId, { dryRun: false })).mismatches).toEqual([expect.stringContaining(`covers/${cover}: bytes differ`)]);
  });

  it("says what to do when a photo already in the HQ differs from the original", async () => {
    const { cover } = await originalBand();
    await inTheHq().setBytes(`covers/${cover}`, jpeg(9));
    expect((await move()).mismatches).toEqual([
      `covers/${cover}: bytes differ. The originals are untouched: create a new HQ and move into that`,
    ]);
  });

  it("reports a song added to the original data while it ran, and moves it when run again", async () => {
    await originalBand();
    let added = "";
    const busy: KV = {
      ...kv,
      setBytes: async (k, v) => {
        added ||= (await makeRepo(kv).createSong({ ...SONG, title: "Added meanwhile" })).id;
        return kv.setBytes(k, v);
      },
    };
    const { mismatches } = await moveIntoHq(busy, hqId, { dryRun: false });
    expect(mismatches).toEqual([`added to the source while this ran, so not copied: songs/${added}. Run the move again`]);
    expect(await move()).toMatchObject({ copied: 1, mismatches: [] });
    expect(await inTheHq().getText(`songs/${added}`)).not.toBeNull();
  });
});
