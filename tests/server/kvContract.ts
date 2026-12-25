import { describe, expect, it } from "vitest";
import type { KV } from "../../netlify/functions/lib/kv";

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const dec = (b: ArrayBuffer | null) => (b === null ? null : new TextDecoder().decode(b));

/** The behaviour every KV must have. `make()` is called once per test and must return an empty store. */
export function kvContract(name: string, make: () => KV | Promise<KV>): void {
  describe(name, () => {
    it("returns null for keys that were never written", async () => {
      const kv = await make();
      expect(await kv.getText("songs/none")).toBeNull();
      expect(await kv.getTextTagged("songs/none")).toBeNull();
      expect(await kv.getBytes("audio/none/0")).toBeNull();
    });

    it("reads back text and overwrites it", async () => {
      const kv = await make();
      await kv.setText("songs/a", "v1");
      expect(await kv.getText("songs/a")).toBe("v1");
      await kv.setText("songs/a", "v2");
      expect(await kv.getText("songs/a")).toBe("v2");
    });

    it("keeps text and bytes apart", async () => {
      const kv = await make();
      await kv.setText("songs/a", "x");
      await kv.setBytes("covers/c", enc("img"));
      expect(await kv.getBytes("songs/a")).toBeNull();
      expect(await kv.getText("covers/c")).toBeNull();
      expect(await kv.getTextTagged("covers/c")).toBeNull();
      expect(dec(await kv.getBytes("covers/c"))).toBe("img");
    });

    it("reads back bytes exactly, and the copy it returns is its own", async () => {
      const kv = await make();
      const bytes = new Uint8Array([0, 255, 1, 128, 7]);
      await kv.setBytes("audio/t/0", bytes.buffer.slice(0));
      const got = (await kv.getBytes("audio/t/0"))!;
      expect([...new Uint8Array(got)]).toEqual([...bytes]);
      new Uint8Array(got)[0] = 99;
      expect([...new Uint8Array((await kv.getBytes("audio/t/0"))!)]).toEqual([...bytes]);
    });

    it("writes conditionally only while the etag matches", async () => {
      const kv = await make();
      await kv.setText("songs/k", "a");
      const t1 = (await kv.getTextTagged("songs/k"))!;
      expect(t1.value).toBe("a");
      expect(await kv.setTextIfMatch("songs/k", "b", t1.etag)).toBe(true);
      expect(await kv.setTextIfMatch("songs/k", "c", t1.etag)).toBe(false);
      expect(await kv.getText("songs/k")).toBe("b");
    });

    it("an etag from before a delete never matches the recreated key", async () => {
      const kv = await make();
      await kv.setText("songs/k", "a");
      const t1 = (await kv.getTextTagged("songs/k"))!;
      await kv.delete("songs/k");
      expect(await kv.setTextIfMatch("songs/k", "x", t1.etag)).toBe(false);
      expect(await kv.getText("songs/k")).toBeNull();
      await kv.setText("songs/k", "new");
      expect(await kv.setTextIfMatch("songs/k", "y", t1.etag)).toBe(false);
      expect(await kv.getText("songs/k")).toBe("new");
    });

    it("setTextIfNew writes only when nothing is stored under the key", async () => {
      const kv = await make();
      expect(await kv.setTextIfNew("songs/k", "a")).toBe(true);
      expect(await kv.setTextIfNew("songs/k", "b")).toBe(false);
      expect(await kv.getText("songs/k")).toBe("a");
      await kv.delete("songs/k");
      expect(await kv.setTextIfNew("songs/k", "c")).toBe(true);
      expect(await kv.getText("songs/k")).toBe("c");
    });

    it("setText changes the etag", async () => {
      const kv = await make();
      await kv.setText("songs/k", "a");
      const t1 = (await kv.getTextTagged("songs/k"))!;
      await kv.setText("songs/k", "a");
      const t2 = (await kv.getTextTagged("songs/k"))!;
      expect(t2.etag).not.toBe(t1.etag);
    });

    it("deletes text and bytes, and deleting a missing key is fine", async () => {
      const kv = await make();
      await kv.setText("songs/a", "x");
      await kv.setBytes("audio/t/0", enc("b"));
      await kv.delete("songs/a");
      await kv.delete("audio/t/0");
      expect(await kv.getText("songs/a")).toBeNull();
      expect(await kv.getBytes("audio/t/0")).toBeNull();
      expect(await kv.list("")).toEqual([]);
      await expect(kv.delete("songs/never")).resolves.toBeUndefined();
    });

    it("lists every key, sorted, across pages", async () => {
      const kv = await make();
      for (const k of ["songs/e", "songs/a", "songs/c", "songs/b", "songs/d"]) await kv.setText(k, k);
      await kv.setBytes("audio/t/0", enc("b"));
      await kv.setText("gigs/x", "g");
      expect(await kv.list("songs/")).toEqual(["songs/a", "songs/b", "songs/c", "songs/d", "songs/e"]);
      expect(await kv.list("audio/t/")).toEqual(["audio/t/0"]);
      expect(await kv.list("")).toEqual(["audio/t/0", "gigs/x", "songs/a", "songs/b", "songs/c", "songs/d", "songs/e"]);
    });

    it("reads every text under a prefix at once, in key order, across pages, leaving bytes out", async () => {
      const kv = await make();
      for (const k of ["songs/c", "songs/a", "songs/b"]) await kv.setText(k, `text of ${k}`);
      await kv.setText("gigs/x", "g");
      await kv.setBytes("songs/odd", enc("b"));
      expect(await kv.getAllText("songs/")).toEqual(["text of songs/a", "text of songs/b", "text of songs/c"]);
      expect(await kv.getAllText("none/")).toEqual([]);
    });

    it("treats _ and % in a prefix literally", async () => {
      const kv = await make();
      for (const k of ["a_b/1", "axb/1", "a%b/1", "azzb/1"]) await kv.setText(k, k);
      expect(await kv.list("a_b/")).toEqual(["a_b/1"]);
      expect(await kv.list("a%b/")).toEqual(["a%b/1"]);
      expect(await kv.getAllText("a_b/")).toEqual(["a_b/1"]);
    });

    it("finds a key by its full name as a prefix (how repo checks a cover exists)", async () => {
      const kv = await make();
      await kv.setBytes("covers/abc", enc("img"));
      expect(await kv.list("covers/abc")).toEqual(["covers/abc"]);
      expect(await kv.list("covers/abd")).toEqual([]);
    });
  });
}
