import { describe, expect, it } from "vitest";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { hqDataPrefix, scopedKV } from "../../netlify/functions/lib/scopedKV";
import { kvContract } from "./kvContract";

kvContract("scopedKV over memoryKV", () => scopedKV(memoryKV(), "hq-data/a/"));

describe("scopedKV", () => {
  it("keeps everything it writes under its prefix", async () => {
    const kv = memoryKV();
    const hq = scopedKV(kv, hqDataPrefix("a"));
    await hq.setText("songs/1", "x");
    await hq.setBytes("covers/c", new ArrayBuffer(1));
    expect(await kv.list("")).toEqual(["hq-data/a/covers/c", "hq-data/a/songs/1"]);
  });

  it("two HQs never see each other's songs", async () => {
    const kv = memoryKV();
    const a = makeRepo(scopedKV(kv, hqDataPrefix("a")));
    const b = makeRepo(scopedKV(kv, hqDataPrefix("b")));
    await a.createSong({
      title: "Only in A",
      artist: "Oasis",
      sourceUrl: null,
      originalKey: "Em",
      bandKey: "Em",
      capo: 0,
      content: "",
      bpm: null,
      beatsPerBar: null,
    });
    expect(await b.listSongs()).toEqual([]);
    expect((await a.listSongs()).map((s) => s.title)).toEqual(["Only in A"]);
  });

  const METHODS: Record<keyof KV, (kv: KV, k: string) => Promise<unknown>> = {
    getText: (kv, k) => kv.getText(k),
    setText: (kv, k) => kv.setText(k, "x"),
    getTextTagged: (kv, k) => kv.getTextTagged(k),
    setTextIfMatch: (kv, k) => kv.setTextIfMatch(k, "x", "tag"),
    setTextIfNew: (kv, k) => kv.setTextIfNew(k, "x"),
    getBytes: (kv, k) => kv.getBytes(k),
    setBytes: (kv, k) => kv.setBytes(k, new ArrayBuffer(1)),
    delete: (kv, k) => kv.delete(k),
    list: (kv, k) => kv.list(k),
    getAllText: (kv, k) => kv.getAllText(k),
  };
  // The last nine are ".." or a "/" too once a web address is made of them, which is what Netlify Blobs does with a key.
  const CLIMBING = [
    "../b/songs/1", "songs/../../b/songs/1", "songs/..", "..", "./songs/1", "songs/./1", "songs\\1", "..\\b",
    "%2e%2e/b/songs/1", "songs/.%2E/1", ".\t./b/songs/1", "songs/..?x", "songs/..#x",
    "songs%2f1", "..%2Fb", "songs%5C1", "..%5cb",
  ];
  const ORDINARY = ["songs/1", "songs/", "", "audio/t/0", "songs/a.b", "songs/..a", "songs/a..", "songs/.../1", "hqs"];

  /** A store that only notes which keys it was asked for. */
  function noting() {
    const asked: string[] = [];
    const note = async (k: string) => {
      asked.push(k);
      return [];
    };
    const kv = Object.fromEntries(Object.keys(METHODS).map((m) => [m, note])) as unknown as KV;
    return { asked, hq: scopedKV(kv, hqDataPrefix("a")) };
  }

  describe.each(Object.entries(METHODS))("%s", (_name, call) => {
    it.each(CLIMBING)("refuses %j before the storage is asked", async (key) => {
      const { asked, hq } = noting();
      let answer: Promise<unknown> | undefined;
      expect(() => (answer = call(hq, key))).not.toThrow();
      await expect(answer).rejects.toThrow("leads out of its place");
      expect(asked).toEqual([]);
    });

    it("lets ordinary keys through", async () => {
      const { asked, hq } = noting();
      for (const key of ORDINARY) await call(hq, key);
      expect(asked).toEqual(ORDINARY.map((k) => `hq-data/a/${k}`));
    });
  });

  it("refuses an HQ id that leads elsewhere", async () => {
    await expect(scopedKV(memoryKV(), hqDataPrefix("..")).getText("songs/1")).rejects.toThrow("leads out of its place");
  });
});
