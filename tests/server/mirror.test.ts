import { beforeEach, describe, expect, it } from "vitest";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv";
import { mirrorStore } from "../../scripts/lib/mirror";

const bytes = (...b: number[]) => new Uint8Array(b).buffer as ArrayBuffer;
const asArray = (b: ArrayBuffer | null) => (b === null ? null : [...new Uint8Array(b)]);

describe("mirrorStore", () => {
  let source: KV;
  let target: KV;
  beforeEach(() => {
    source = memoryKV();
    target = memoryKV();
  });

  it("copies text and bytes, keeping kinds", async () => {
    await source.setText("songs/a", '{"id":"a"}');
    await source.setText("gigs/g", '{"id":"g"}');
    await source.setText("tracks/t", '{"id":"t"}');
    await source.setBytes("audio/t/0", bytes(1, 2, 3));
    await source.setBytes("covers/c", bytes(9));
    const report = await mirrorStore(source, target, { dryRun: false });
    expect(await target.getText("songs/a")).toBe('{"id":"a"}');
    expect(await target.getText("gigs/g")).toBe('{"id":"g"}');
    expect(await target.getText("tracks/t")).toBe('{"id":"t"}');
    expect(asArray(await target.getBytes("audio/t/0"))).toEqual([1, 2, 3]);
    expect(asArray(await target.getBytes("covers/c"))).toEqual([9]);
    expect(await target.getText("audio/t/0")).toBeNull();
    expect(report.copied).toBe(5);
    expect(report.mismatches).toEqual([]);
  });

  it("removes target keys the source no longer has", async () => {
    await source.setText("songs/a", "x");
    await target.setText("songs/old", "y");
    const report = await mirrorStore(source, target, { dryRun: false });
    expect(await target.list("")).toEqual(["songs/a"]);
    expect(report.deleted).toBe(1);
  });

  it("refuses to empty the target from a source with nothing in it (a mistyped namespace)", async () => {
    await target.setText("songs/a", "x");
    for (const dryRun of [true, false]) {
      await expect(mirrorStore(source, target, { dryRun })).rejects.toThrow(/source is empty/);
    }
    expect(await target.list("")).toEqual(["songs/a"]);
  });

  it("an empty source and an empty target are simply in step", async () => {
    expect(await mirrorStore(source, target, { dryRun: false })).toMatchObject({ copied: 0, deleted: 0, mismatches: [] });
  });

  it("with deleting not allowed, stops before writing anything and names what it would delete", async () => {
    await source.setText("songs/a", "new");
    await target.setText("songs/a", "old");
    await target.setText("songs/added-since", "y");
    await expect(mirrorStore(source, target, { dryRun: false, allowDelete: false })).rejects.toThrow(/songs\/added-since/);
    expect(await target.getText("songs/a")).toBe("old");
    expect(await target.list("")).toEqual(["songs/a", "songs/added-since"]);
    // A dry run only reports, so it may say what it would delete.
    expect((await mirrorStore(source, target, { dryRun: true, allowDelete: false })).deleted).toBe(1);
  });

  it("skips byte keys the target already has, but always rewrites text", async () => {
    await source.setText("songs/a", "new");
    await source.setBytes("audio/t/0", bytes(1));
    await target.setText("songs/a", "old");
    await target.setBytes("audio/t/0", bytes(1));
    const report = await mirrorStore(source, target, { dryRun: false });
    expect(await target.getText("songs/a")).toBe("new");
    expect(report.copied).toBe(1);
    expect(report.skipped).toBe(1);
    expect(report.mismatches).toEqual([]);
  });

  it("refuses unknown prefixes before writing", async () => {
    await source.setText("weird/1", "x");
    await source.setText("songs/a", "y");
    await expect(mirrorStore(source, target, { dryRun: false })).rejects.toThrow(/weird\/1/);
    expect(await target.list("")).toEqual([]);
  });

  it("refuses unknown prefixes in a dry run too", async () => {
    await source.setText("weird/1", "x");
    await expect(mirrorStore(source, target, { dryRun: true })).rejects.toThrow(/weird\/1/);
  });

  it("dry run changes nothing", async () => {
    await source.setText("songs/a", "x");
    await source.setBytes("audio/t/0", bytes(1));
    await source.setBytes("covers/c", bytes(2));
    await target.setText("gigs/old", "y");
    await target.setBytes("covers/c", bytes(2));
    const report = await mirrorStore(source, target, { dryRun: true });
    expect(await target.list("")).toEqual(["covers/c", "gigs/old"]);
    expect(await target.getText("songs/a")).toBeNull();
    expect(report).toMatchObject({ copied: 2, skipped: 1, deleted: 1, mismatches: [] });
  });

  it("reports a mismatch when a byte value differs", async () => {
    await source.setBytes("audio/t/0", bytes(1, 2, 3));
    await target.setBytes("audio/t/0", bytes(1, 2, 4));
    const report = await mirrorStore(source, target, { dryRun: false });
    expect(report.skipped).toBe(1);
    expect(report.mismatches).toEqual([expect.stringContaining("audio/t/0")]);
  });

  it("reports counts by prefix", async () => {
    await source.setText("songs/a", "1");
    await source.setText("songs/b", "2");
    await source.setText("gigs/g", "3");
    await source.setBytes("audio/t/0", bytes(1));
    await source.setBytes("audio/t/1", bytes(2));
    await source.setBytes("audio/u/0", bytes(3));
    const report = await mirrorStore(source, target, { dryRun: false });
    expect(report.byPrefix).toEqual({ "songs/": 2, "gigs/": 1, "audio/": 3 });
  });

  it("does not mind a source that lists its keys unsorted (Blobs promises no order)", async () => {
    await source.setText("songs/a", "1");
    await source.setText("songs/b", "2");
    const unsorted: KV = { ...source, list: async (p) => (await source.list(p)).reverse() };
    const report = await mirrorStore(unsorted, target, { dryRun: false });
    expect(report.mismatches).toEqual([]);
  });

  it("logs progress through the given function", async () => {
    await source.setText("songs/a", "1");
    const lines: string[] = [];
    await mirrorStore(source, target, { dryRun: false, log: (l) => lines.push(l) });
    expect(lines.length).toBeGreaterThan(0);
  });
});
