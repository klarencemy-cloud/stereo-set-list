import { describe, expect, it } from "vitest";
import {
  changesOf, contentOf, formOf, inputOf, isUnsaved, newForm, problemsOf, withImport, withOriginalKey, type SongForm,
} from "../../src/app/songForm";
import { markupFromPlainText } from "../../src/shared/sheet";
import type { ImportedSong, Song } from "../../src/shared/types";

const SPOTIFY = "4uLU6hMCjMI75M1A2tKUQC";
const VIDEO = { videoId: "dQw4w9WgXcQ", start: 95, title: "Live" };

const song: Song = {
  id: "s1", title: "Stored", artist: "Band", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0,
  content: "[ch]G[/ch]", bpm: 120, beatsPerBar: 4, spotifyTrackId: SPOTIFY, referenceVideos: [VIDEO], updatedAt: "x",
};
/** Saved before tempo, the Spotify link and reference videos existed. */
const older = {
  id: "s1", title: "Stored", artist: "Band", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0,
  content: "[ch]G[/ch]", updatedAt: "x",
} as Song;

/** An import that answers before anything else is typed or picked. */
const importInto = (form: SongForm, imported: ImportedSong) => withImport(form, imported, form);

describe("a song in the form", () => {
  it("shows every field as it is typed", () => {
    expect(formOf({ ...song, sourceUrl: "https://example.com/tab" })).toMatchObject({
      title: "Stored", artist: "Band", link: "https://example.com/tab", spotify: `https://open.spotify.com/track/${SPOTIFY}`,
      originalKey: "G", bandKey: "G", capo: 0, bpm: "120", beatsPerBar: "4", chords: "G", videos: [VIDEO], videoLink: "",
    });
  });

  it("shows what an older song doesn't have as empty", () => {
    expect(formOf(older)).toMatchObject({ link: "", spotify: "", bpm: "", beatsPerBar: "", videos: [] });
  });
});

describe("what Save sends", () => {
  it("sends every field of a new song, with what nobody filled in left empty", () => {
    expect(changesOf({ ...newForm(), title: " Hello ", artist: " Me " })).toEqual({
      title: "Hello", artist: "Me", sourceUrl: null, originalKey: "", bandKey: "", capo: 0, content: "",
      bpm: null, beatsPerBar: null, spotifyTrackId: "", referenceVideos: [],
    });
  });

  it("can also give the whole song, changed or not", () => {
    const { id, updatedAt, ...input } = song;
    expect(inputOf(formOf(song))).toEqual(input);
    expect(() => inputOf({ ...formOf(song), spotify: "x" })).toThrow(/spotify/);
  });

  it("sends nothing for a song nobody changed", () => {
    expect(changesOf(formOf(song))).toEqual({});
    expect(changesOf(formOf(older))).toEqual({});
  });

  it("sends only what changed", () => {
    expect(changesOf({ ...formOf(song), title: "Renamed" })).toEqual({ title: "Renamed" });
    expect(changesOf({ ...formOf(older), beatsPerBar: "6" })).toEqual({ beatsPerBar: 6 });
    expect(changesOf({ ...formOf(song), bpm: "96", link: " https://example.com/tab " })).toEqual({
      bpm: 96, sourceUrl: "https://example.com/tab",
    });
  });

  it("needs no key: a song nobody has worked out sends just its other changes", () => {
    expect(changesOf({ ...formOf({ ...song, originalKey: "", bandKey: "" }), title: "Renamed" })).toEqual({ title: "Renamed" });
  });

  it("empties a tempo, a link and the videos", () => {
    const emptied = { ...formOf({ ...song, sourceUrl: "https://example.com/tab" }), bpm: "", beatsPerBar: "", link: " ", spotify: "  ", videos: [] };
    expect(changesOf(emptied)).toEqual({
      bpm: null, beatsPerBar: null, sourceUrl: null, spotifyTrackId: "", referenceVideos: [],
    });
  });

  it("puts https:// in front of a chords link typed without it", () => {
    const link = " tabs.ultimate-guitar.com/tab/123 ";
    expect(changesOf({ ...formOf(song), link })).toEqual({ sourceUrl: "https://tabs.ultimate-guitar.com/tab/123" });
    expect(inputOf({ ...newForm(), title: "New", link }).sourceUrl).toBe("https://tabs.ultimate-guitar.com/tab/123");
  });

  it.each(["example.com/tab", " https://example.com/tab ", "hello not a link", "javascript:alert(1)", "", "  "])(
    "leaves an untouched chords link as it is stored: '%s'",
    (sourceUrl) => {
      const form = formOf({ ...song, sourceUrl });
      expect(problemsOf(form)).toEqual([]);
      expect(changesOf(form)).toEqual({});
      expect(changesOf({ ...form, title: "Renamed" })).toEqual({ title: "Renamed" });
      // A link box drops the spaces around its text once it is typed in.
      expect(changesOf({ ...form, link: sourceUrl.trim() })).toEqual({});
    },
  );

  it("doesn't ask for a chords link on a song stored without the field", () => {
    const { sourceUrl: _none, ...withoutLink } = song;
    expect(problemsOf(formOf(withoutLink as Song))).toEqual([]);
  });

  it("sends a Spotify share link as the track it points to", () => {
    const spotify = "https://open.spotify.com/intl-de/track/0000000000000000000009?si=abc123";
    expect(changesOf({ ...formOf(song), spotify })).toEqual({ spotifyTrackId: "0000000000000000000009" });
  });

  it("trims a video's title, and doesn't send spaces alone", () => {
    expect(changesOf({ ...formOf(song), videos: [{ ...VIDEO, title: " Studio " }] })).toEqual({
      referenceVideos: [{ ...VIDEO, title: "Studio" }],
    });
    expect(changesOf({ ...formOf(song), title: "Stored ", videos: [{ ...VIDEO, title: "Live " }] })).toEqual({});
  });
});

describe("choosing the original key", () => {
  it("moves the band key along on a new song", () => {
    expect(withOriginalKey(withOriginalKey(newForm(), "G"), "D")).toMatchObject({ originalKey: "D", bandKey: "D" });
  });

  it("moves the band key along when nobody had transposed the song, so its chords stay as written", () => {
    expect(changesOf(withOriginalKey(formOf(song), "A"))).toEqual({ originalKey: "A", bandKey: "A" });
  });

  // Transposing up and back down stores the app's own name for the key. Every key: keyRoundTrip.test.ts.
  it.each([["Gb", "F#"], ["C#", "Db"], ["Abm", "G#m"]])("moves the band key along when it is %s under its other name, %s", (originalKey, bandKey) => {
    expect(changesOf(withOriginalKey(formOf({ ...song, originalKey, bandKey }), "D"))).toEqual({ originalKey: "D", bandKey: "D" });
  });

  it("moves the band key along when both are empty, or the same text that can't be read", () => {
    for (const key of ["", "H"]) {
      const form = formOf({ ...song, originalKey: key, bandKey: key });
      expect(withOriginalKey(form, "D")).toMatchObject({ originalKey: "D", bandKey: "D" });
    }
  });

  it("leaves the band key alone when only one key is known, or they can't be read and differ", () => {
    for (const [originalKey, bandKey] of [["", "G"], ["G", ""], ["H", "J"], ["H", "G"]]) {
      expect(withOriginalKey(formOf({ ...song, originalKey, bandKey }), "D")).toMatchObject({ originalKey: "D", bandKey });
    }
  });

  it("keeps a band key the band had chosen, even when a passing choice happens to match it", () => {
    const transposed = formOf({ ...song, originalKey: "C", bandKey: "D" });
    expect(changesOf(withOriginalKey(withOriginalKey(transposed, "D"), "G"))).toEqual({ originalKey: "G" });
  });

  it("clears a chosen band key when the original key is removed", () => {
    const transposed = formOf({ ...song, originalKey: "G", bandKey: "A" });
    expect(changesOf(withOriginalKey(transposed, ""))).toEqual({ originalKey: "", bandKey: "" });
  });
});

describe("the chords", () => {
  // Text and back again would lose this chord: "Am intro riff" on its own reads as words.
  const ODD = "[ch]Am[/ch] intro riff";

  it("are the stored sheet, exactly, while the box is untouched, emptied, or changed back", () => {
    const form = formOf({ ...song, content: ODD });
    expect(form.chords).toBe("Am intro riff");
    for (const chords of [form.chords, "", " \n "]) expect(contentOf({ ...form, chords })).toBe(ODD);
  });

  it("are the typed text as markup once edited", () => {
    expect(changesOf({ ...formOf(song), chords: "A" })).toEqual({ content: "[ch]A[/ch]" });
  });

  it("keep the stored lines that weren't edited", () => {
    const form = formOf({ ...song, content: `${ODD}\nla la` });
    expect(contentOf({ ...form, chords: "Am intro riff\nla la la" })).toBe(`${ODD}\nla la la`);
  });

  it("are the pasted text as markup on a new song, and nothing before that", () => {
    expect(contentOf(newForm())).toBe("");
    expect(contentOf({ ...newForm(), chords: "G\nHello" })).toBe("[ch]G[/ch]\nHello");
  });
});

describe("importing into the form", () => {
  const imported: ImportedSong = {
    title: "Yellow (Acoustic)", artist: "Cold Play", originalKey: "B", capo: 2, sourceUrl: "https://example.com/tab",
    content: "[ch]Am[/ch] intro riff",
  };
  const link = "https://example.com/tab?typed";
  const keyless = { ...song, originalKey: "", bandKey: "", content: "" };

  it("fills in a new song, in its original key, and keeps the link that was typed", () => {
    expect(changesOf(importInto({ ...newForm(), link, title: "Typed" }, imported))).toMatchObject({
      title: "Yellow (Acoustic)", artist: "Cold Play", sourceUrl: link, originalKey: "B", bandKey: "B", capo: 2,
      content: imported.content,
    });
  });

  it("replaces chords pasted before it on a new song; chords pasted after it replace the import", () => {
    const form = importInto({ ...newForm(), chords: "G\nHello" }, imported);
    expect(form.chords).toBe("");
    expect(contentOf(form)).toBe(imported.content);
    expect(contentOf({ ...form, chords: "G\nHello" })).toBe(markupFromPlainText("G\nHello"));
  });

  it("while editing, brings the key, capo and chords but keeps the title, artist and link", () => {
    const form = importInto({ ...formOf(keyless), link }, imported);
    expect(form).toMatchObject({ title: "Stored", artist: "Band", link, chords: "Am intro riff" });
    expect(changesOf(form)).toEqual({ sourceUrl: link, originalKey: "B", bandKey: "B", capo: 2, content: imported.content });
  });

  it("while editing, an emptied box means the imported chords, not the ones before", () => {
    expect(contentOf({ ...importInto(formOf(song), imported), chords: "" })).toBe(imported.content);
  });

  it("sends chords that read the same but are stored differently, though it doesn't count them as unsaved", () => {
    const form = importInto(formOf({ ...song, content: "Am intro riff", originalKey: "B", bandKey: "B", capo: 2 }), imported);
    expect(changesOf(form)).toEqual({ content: imported.content });
    expect(isUnsaved(form)).toBe(false);
  });

  it("while editing, keeps a band key the band already chose", () => {
    expect(changesOf(importInto(formOf({ ...song, bandKey: "A" }), imported))).toEqual({
      originalKey: "B", capo: 2, content: imported.content,
    });
  });

  it("while editing, keeps both keys when the page has none", () => {
    expect(changesOf(importInto(formOf({ ...song, bandKey: "A" }), { ...imported, originalKey: "" }))).toEqual({
      capo: 2, content: imported.content,
    });
  });

  it("doesn't take a key picked while the import was loading as the band's own", () => {
    const asked = formOf(keyless);
    const now = { ...withOriginalKey(asked, "G"), title: "Typed meanwhile" };
    expect(withImport(now, imported, asked)).toMatchObject({ title: "Typed meanwhile", originalKey: "B", bandKey: "B" });
    expect(withImport(now, imported, now)).toMatchObject({ originalKey: "B", bandKey: "G" });
  });
});

describe("whether anything is unsaved", () => {
  it("is false for a form nobody touched", () => {
    for (const form of [newForm(), formOf(song), formOf(older)]) expect(isUnsaved(form)).toBe(false);
  });

  it.each<[string, Partial<SongForm>]>([
    ["title", { title: "Stored " }],
    ["artist", { artist: "" }],
    ["link", { link: "x" }],
    ["Spotify link", { spotify: "x" }],
    ["original key", { originalKey: "A" }],
    ["band key", { bandKey: "A" }],
    ["capo", { capo: 2 }],
    ["tempo", { bpm: "96" }],
    ["beats per bar", { beatsPerBar: "3" }],
    ["chords", { chords: "" }],
    ["videos", { videos: [{ ...VIDEO, title: "Studio" }] }],
    ["YouTube link box", { videoLink: "x" }],
  ])("is true once the %s changes, and false again once it is changed back", (_, change) => {
    const form = formOf(song);
    const changed = { ...form, ...change };
    expect(isUnsaved(changed)).toBe(true);
    const back = Object.fromEntries(Object.keys(change).map((k) => [k, form[k as keyof SongForm]]));
    expect(isUnsaved({ ...changed, ...back })).toBe(false);
  });

  it("is true after an import", () => {
    const imported = { title: "T", artist: "A", originalKey: "", capo: 0, sourceUrl: null, content: "[ch]A[/ch]" };
    expect(isUnsaved(importInto(newForm(), imported))).toBe(true);
    expect(isUnsaved(importInto(formOf(song), imported))).toBe(true);
  });
});

describe("what stops Save", () => {
  it("is only the missing title on an empty form", () => {
    expect(problemsOf(newForm())).toEqual(["title"]);
    expect(problemsOf({ ...newForm(), title: "  " })).toEqual(["title"]);
    expect(problemsOf({ ...newForm(), title: "Hello" })).toEqual([]);
  });

  it.each(["29", "301", "96.5", "fast"])("is a tempo of %s", (bpm) => {
    expect(problemsOf({ ...formOf(song), bpm })).toEqual(["tempo"]);
  });

  it.each(["", " ", "30", "300"])("isn't a tempo of '%s'", (bpm) => {
    expect(problemsOf({ ...formOf(song), bpm })).toEqual([]);
  });

  it.each([`https://open.spotify.com/album/${SPOTIFY}`, "https://spotify.link/AbC123xYz", "nonsense"])(
    "is a Spotify link to anything but one song: %s",
    (spotify) => expect(problemsOf({ ...formOf(song), spotify })).toEqual(["spotify"]),
  );

  it.each(["hello not a link", "localhost:3000", "javascript:alert(1)", "a@b.com"])("is a chords link that isn't a web link: %s", (link) => {
    expect(problemsOf({ ...formOf(song), link })).toEqual(["link"]);
    expect(() => changesOf({ ...formOf(song), link })).toThrow(/link/);
  });

  it.each(["", " ", "example.com/tab", "http://example.com"])("isn't a chords link of '%s'", (link) => {
    expect(problemsOf({ ...formOf(song), link })).toEqual([]);
  });

  it("is a YouTube link still in its box, which saving would drop", () => {
    expect(problemsOf({ ...formOf(song), videoLink: "https://youtu.be/dQw4w9WgXcQ" })).toEqual(["videoLink"]);
    expect(problemsOf({ ...formOf(song), videoLink: "  " })).toEqual([]);
  });

  it("can be several things at once", () => {
    expect(problemsOf({ ...newForm(), bpm: "5", spotify: "x", videoLink: "x" })).toEqual(["title", "tempo", "spotify", "videoLink"]);
  });

  it("makes the form refuse to say what to send, rather than send a wrong tempo as empty", () => {
    expect(() => changesOf({ ...formOf(song), bpm: "500" })).toThrow(/tempo/);
    expect(() => changesOf({ ...formOf(song), videoLink: "x" })).toThrow(/videoLink/);
  });
});
