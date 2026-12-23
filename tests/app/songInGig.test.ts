import { describe, it, expect } from "vitest";
import { editSongPath, gigIdFrom, songPath, stageEntry } from "../../src/app/components/songInGig";

describe("a song's address", () => {
  it("carries the gig it was opened from", () => {
    expect(songPath("s1", "g1")).toBe("/songs/s1?gig=g1");
    expect(editSongPath("s1", "g1")).toBe("/songs/s1/edit?gig=g1");
  });

  it("is the plain address outside a gig", () => {
    expect(songPath("s1", null)).toBe("/songs/s1");
    expect(editSongPath("s1", null)).toBe("/songs/s1/edit");
  });

  it("gives the page back the same gig, whatever its id", () => {
    const gigIn = (path: string) => gigIdFrom(new URL(path, "http://band.test").searchParams);
    expect(gigIn(songPath("s1", "g&1 #2"))).toBe("g&1 #2");
    expect(gigIn(editSongPath("s1", "g&1 #2"))).toBe("g&1 #2");
    expect(gigIn(songPath("s1", null))).toBeNull();
  });
});

describe("a gig's Stage mode button", () => {
  it("opens the first song in stage, inside the gig, past a break before it", () => {
    const setlist = [
      { type: "break" as const, id: "k", label: "Set 1" },
      { type: "song" as const, songId: "s1" },
      { type: "song" as const, songId: "s2" },
    ];
    expect(stageEntry({ id: "g1", setlist })).toEqual({ to: "/songs/s1?gig=g1", state: { openStage: true } });
  });

  it("goes nowhere when the gig has no songs", () => {
    expect(stageEntry({ id: "g1", setlist: [] })).toBeNull();
  });
});
