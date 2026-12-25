import { describe, expect, it } from "vitest";
import { fromSongIds, itemKey, moveItem, reorderByKeys, setlistOf, songIdsOf, songsOver, songsThatFit } from "../../src/shared/setlist";
import type { SetlistItem } from "../../src/shared/types";

const song = (songId: string, note?: string): SetlistItem =>
  note ? { type: "song", songId, note } : { type: "song", songId };
const brk = (id: string, label: string): SetlistItem => ({ type: "break", id, label });

describe("setlistOf", () => {
  it("builds song items from a legacy songIds-only gig", () => {
    expect(setlistOf({ songIds: ["a", "b"] })).toEqual([song("a"), song("b")]);
  });

  it("prefers setlist when it is present", () => {
    const setlist = [song("b"), brk("x", "Set 2")];
    expect(setlistOf({ songIds: ["a"], setlist })).toEqual(setlist);
  });

  it("is empty for a gig with neither", () => {
    expect(setlistOf({})).toEqual([]);
  });
});

describe("songsThatFit", () => {
  const songs = (n: number) => Array.from({ length: n }, (_, i) => song(`s${i}`));
  const breaks = (n: number) => Array.from({ length: n }, (_, i) => brk(`b${i}`, "Break"));

  it.each([
    { what: "an empty setlist", items: [], fits: 100 },
    { what: "songs and a few breaks, which take no song's room", items: [...songs(97), ...breaks(3)], fits: 3 },
    { what: "a full setlist", items: songs(100), fits: 0 },
    { what: "so many breaks that the 150 items run out first", items: [...songs(80), ...breaks(60)], fits: 10 },
  ])("counts the room in $what", ({ items, fits }) => {
    expect(songsThatFit(items)).toBe(fits);
  });
});

describe("songsOver", () => {
  const nearlyFull = Array.from({ length: 98 }, (_, i) => song(`s${i}`));

  it.each([
    { more: 0, over: 0 },
    { more: 2, over: 0 },
    { more: 5, over: 3 },
  ])("is $over for $more more songs where two fit", ({ more, over }) => {
    expect(songsOver(more, nearlyFull)).toBe(over);
  });
});

describe("songIdsOf / itemKey", () => {
  it("lists only songs, in order", () => {
    expect(songIdsOf([song("a"), brk("x", "Set 2"), song("b")])).toEqual(["a", "b"]);
  });

  it("keys items by kind and id", () => {
    expect(itemKey(song("a"))).toBe("song:a");
    expect(itemKey(brk("x", "Set 2"))).toBe("break:x");
  });
});

describe("fromSongIds", () => {
  it("applies the new order, keeps notes of kept songs and drops breaks", () => {
    const previous = [song("a", "x"), brk("k", "Set 2"), song("b")];
    expect(fromSongIds(["b", "a"], previous)).toEqual([song("b"), song("a", "x")]);
  });

  it("drops songs that are not in the new list", () => {
    expect(fromSongIds(["b"], [song("a", "x"), song("b")])).toEqual([song("b")]);
  });
});

describe("moveItem", () => {
  it("moves one item without changing the input", () => {
    const input = [1, 2, 3];
    expect(moveItem(input, 0, 2)).toEqual([2, 3, 1]);
    expect(input).toEqual([1, 2, 3]);
  });

  it("returns the same order for an out-of-range move", () => {
    expect(moveItem([1, 2, 3], 0, 5)).toEqual([1, 2, 3]);
  });
});

describe("reorderByKeys", () => {
  const a = song("a");
  const b = song("b");
  const k = brk("k1", "Set 2");

  it("moves the active item to where the over item is", () => {
    expect(reorderByKeys([a, k, b], "song:b", "song:a")).toEqual([b, a, k]);
    expect(reorderByKeys([a, k, b], "song:a", "break:k1")).toEqual([k, a, b]);
  });

  it("returns null when nothing moves or a key is unknown", () => {
    expect(reorderByKeys([a, k, b], "song:a", "song:a")).toBeNull();
    expect(reorderByKeys([a, k, b], "song:zzz", "song:a")).toBeNull();
    expect(reorderByKeys([a, k, b], "song:a", "break:nope")).toBeNull();
  });
});
