import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shownKey } from "../../netlify/functions/lib/keys";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv";
import { modify, waiting, WRITE_ATTEMPTS } from "../../netlify/functions/lib/records";

/** A store where someone else always writes first. */
const contested = (): KV => ({ ...memoryKV(), getTextTagged: async () => ({ value: "0", etag: "1" }), setTextIfMatch: async () => false });
const add = (n: number) => n + 1;

describe("modify, when others keep writing the same record", () => {
  let clock: number;
  let pauses: number[];
  beforeEach(() => {
    clock = 0;
    pauses = [];
    vi.spyOn(waiting, "now").mockImplementation(() => clock);
    vi.spyOn(waiting, "random").mockReturnValue(1);
    vi.spyOn(waiting, "pause").mockImplementation(async (ms) => {
      pauses.push(ms);
      clock += ms;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("doesn't wait when nobody else is writing", async () => {
    const kv = memoryKV();
    await kv.setText("songs/a", "1");
    expect(await modify(kv, "songs/a", add)).toBe(2);
    expect(pauses).toEqual([]);
  });

  it("waits a little longer each time, up to a limit, then gives up", async () => {
    await expect(modify(contested(), "songs/a", add)).rejects.toThrow("songs/a kept changing while saving");
    expect(pauses.slice(0, 7)).toEqual([10, 20, 40, 80, 160, 250, 250]);
    expect(clock).toBeLessThanOrEqual(4000);
  });

  it("tries a limited number of times, however short the waits", async () => {
    vi.mocked(waiting.random).mockReturnValue(0);
    const kv = contested();
    const write = vi.spyOn(kv, "setTextIfMatch");
    await expect(modify(kv, "songs/a", add)).rejects.toThrow(/kept changing/);
    expect(write).toHaveBeenCalledTimes(WRITE_ATTEMPTS);
  });

  it("gives up in time when the store itself is slow", async () => {
    const slow: KV = { ...contested(), setTextIfMatch: async () => ((clock += 1500), false) };
    await expect(modify(slow, "songs/a", add)).rejects.toThrow(/kept changing/);
    expect(clock).toBeLessThan(6000);
  });

  it("doesn't name a login in the error", async () => {
    await expect(modify(contested(), "sessions/someone/0a1b2c", add)).rejects.toThrow(/^sessions\/ kept changing/);
  });
});

it.each([
  ["invites/ABCD2345", "invites/"],
  ["sessions/someone/0a1b2c", "sessions/"],
  ["songs/a", "songs/a"],
  ["hq-data/x/songs/a", "hq-data/x/songs/a"],
])("shownKey(%s) is %s", (key, shown) => expect(shownKey(key)).toBe(shown));
