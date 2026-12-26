import { describe, expect, it } from "vitest";
import { SONG_FIELDS, keyIsUnknown, shownSheet, songTempo, toSongSummary, withKeys, fillMissingFields } from "../../src/shared/song";
import type { Song } from "../../src/shared/types";

const song: Song = {
  id: "s", title: "T", artist: "A", sourceUrl: null, originalKey: "", bandKey: "", capo: 0, content: "", bpm: null, beatsPerBar: null, updatedAt: "x",
};

describe("toSongSummary", () => {
  it("drops the sheet and says whether there is one", () => {
    const s = toSongSummary({ ...song, content: "[C]la" });
    expect(s).not.toHaveProperty("content");
    expect(s).toMatchObject({ id: "s", title: "T", hasChords: true });
  });
  it("treats a blank sheet as no chords", () => {
    expect(toSongSummary({ ...song, content: "  \n " }).hasChords).toBe(false);
  });
});

describe("songTempo", () => {
  it("reads a missing tempo (an older offline copy) as unknown", () => {
    expect(songTempo({} as Pick<Song, "bpm" | "beatsPerBar">)).toEqual({ bpm: null, beatsPerBar: null });
  });
  it("passes a known tempo through", () => {
    expect(songTempo({ bpm: 100, beatsPerBar: 6 })).toEqual({ bpm: 100, beatsPerBar: 6 });
  });
});

describe("SONG_FIELDS", () => {
  it("lists every field the band can fill in, and none the server sets itself", () => {
    expect([...SONG_FIELDS].sort()).toEqual([
      "artist", "bandKey", "beatsPerBar", "bpm", "capo", "content", "originalKey", "referenceVideos", "sourceUrl",
      "spotifyTrackId", "title",
    ]);
  });
});

describe("fillMissingFields", () => {
  const empty = { bpm: null, beatsPerBar: null, spotifyTrackId: "", referenceVideos: [] };
  it("reads fields an older song was saved without as empty, and keeps the rest", () => {
    expect(fillMissingFields({ title: "T", bpm: 96 })).toEqual({ title: "T", ...empty, bpm: 96 });
  });
  it("reads a stored null the same way", () => {
    expect(fillMissingFields({ spotifyTrackId: null, referenceVideos: null } as never)).toEqual(empty);
  });
  it("keeps the fields a song has", () => {
    const full = { bpm: 96, beatsPerBar: 3, spotifyTrackId: "4uLU6hMCjMI75M1A2tKUQC", referenceVideos: [{ videoId: "dQw4w9WgXcQ", start: 5, title: "Live" }] };
    expect(fillMissingFields(full)).toEqual(full);
  });
});

describe("withKeys", () => {
  it("clears the band key of a song with no original key", () => {
    expect(withKeys({ originalKey: "", bandKey: "A" })).toEqual({ originalKey: "", bandKey: "" });
  });
  it("starts a song with no band key in its original key", () => {
    expect(withKeys({ originalKey: "G", bandKey: "" })).toEqual({ originalKey: "G", bandKey: "G" });
  });
  it("keeps a band key that differs", () => {
    expect(withKeys({ originalKey: "G", bandKey: "A" })).toEqual({ originalKey: "G", bandKey: "A" });
  });
});

describe("keyIsUnknown", () => {
  it.each([
    { originalKey: "G", bandKey: "A", unknown: false },
    { originalKey: "", bandKey: "", unknown: true },
    { originalKey: "H", bandKey: "A", unknown: true },
  ])("$originalKey to $bandKey: $unknown", ({ originalKey, bandKey, unknown }) => {
    expect(keyIsUnknown({ originalKey, bandKey })).toBe(unknown);
  });
});

describe("shownSheet", () => {
  const content = "[ch]G[/ch] la [ch]C[/ch]";
  it("gives the sheet in the band key", () => {
    expect(shownSheet({ content, originalKey: "G", bandKey: "A" }, "sharps")).toEqual({
      content: "[ch]A[/ch] la [ch]D[/ch]",
      keyUnknown: false,
    });
  });
  it("gives the sheet as written, and says so, when a key can't be read", () => {
    expect(shownSheet({ content, originalKey: "H", bandKey: "A" }, "sharps")).toEqual({ content, keyUnknown: true });
  });
});
