import { describe, expect, it, vi } from "vitest";

const store = {
  getWithMetadata: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
  set: vi.fn(),
};
vi.mock("@netlify/blobs", () => ({ getStore: vi.fn(() => store) }));

import { getStore } from "@netlify/blobs";
import { blobsKV, memoryKV } from "../../netlify/functions/lib/kv";
import { kvContract } from "./kvContract";

describe("blobsKV", () => {
  it("opens the band store with strong consistency so writes read back at once", () => {
    blobsKV();
    expect(getStore).toHaveBeenCalledWith({ name: "band", consistency: "strong" });
  });

  it("opens the band store with a site id and token for the copy script", () => {
    blobsKV({ siteID: "s", token: "t" });
    expect(getStore).toHaveBeenLastCalledWith({ name: "band", siteID: "s", token: "t" });
  });

  it("writes conditionally with the etag it read", async () => {
    store.getWithMetadata.mockResolvedValueOnce({ data: "v1", etag: '"e1"', metadata: {} });
    store.set.mockResolvedValueOnce({ modified: false });
    const kv = blobsKV();
    expect(await kv.getTextTagged("songs/a")).toEqual({ value: "v1", etag: '"e1"' });
    expect(await kv.setTextIfMatch("songs/a", "v2", '"e1"')).toBe(false);
    expect(store.set).toHaveBeenCalledWith("songs/a", "v2", { onlyIfMatch: '"e1"' });
  });

  it("takes the etag from the listing when a read has none (the local netlify dev store)", async () => {
    store.getWithMetadata.mockResolvedValueOnce({ data: "v1", etag: undefined, metadata: {} });
    store.list.mockResolvedValueOnce({ blobs: [{ key: "songs/ab", etag: '"other"' }, { key: "songs/a", etag: '"e2"' }], directories: [] });
    store.get.mockResolvedValueOnce("v2");
    // The value is read after the etag, so a write in between leaves the etag stale, never wrong.
    expect(await blobsKV().getTextTagged("songs/a")).toEqual({ value: "v2", etag: '"e2"' });
    expect(store.list).toHaveBeenCalledWith({ prefix: "songs/a" });
  });

  it("refuses to hand out a value without an etag rather than write unconditionally", async () => {
    store.getWithMetadata.mockResolvedValueOnce({ data: "v1", etag: undefined, metadata: {} });
    store.list.mockResolvedValueOnce({ blobs: [], directories: [] });
    await expect(blobsKV().getTextTagged("songs/a")).rejects.toThrow(/etag for songs\/a/);
    store.getWithMetadata.mockResolvedValueOnce({ data: "v1", etag: undefined, metadata: {} });
    store.list.mockResolvedValueOnce({ blobs: [], directories: [] });
    // Not whose login it is, nor its hash.
    await expect(blobsKV().getTextTagged("sessions/someone/0a1b2c")).rejects.toThrow(/etag for sessions\/$/);
  });
});

kvContract("memoryKV", () => memoryKV());
