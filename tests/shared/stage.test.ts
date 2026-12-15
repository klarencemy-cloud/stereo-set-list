import { describe, it, expect } from "vitest";
import { anchorOf, placeNote, stageSlides, type Slide, type StageMode } from "../../src/shared/stage";

/** Each slide as its columns of plain strings: labels as "[Label]", lines as their text (chords inline). */
function show(slides: Slide[]): string[][][] {
  return slides.map((s) =>
    s.columns.map((col) =>
      col.map((r) =>
        r.line.kind === "section"
          ? `[${r.line.label}]`
          : r.line.parts.map((p) => (p.type === "chord" ? p.chord : p.text)).join(""),
      ),
    ),
  );
}

const slides = (
  content: string,
  opts: { mode?: StageMode; capacity?: number; columns?: Record<string, 1 | 2>; width?: number } = {},
) =>
  stageSlides(content, {
    mode: opts.mode ?? "both",
    capacity: opts.capacity ?? Infinity,
    columnsOf: (part) => opts.columns?.[part] ?? 1,
    widthOf: (columns) => (opts.width ?? Infinity) / columns,
  });

describe("stageSlides", () => {
  it("starts a slide at every part, with the part's label at the top", () => {
    const out = slides("[Verse 1]\nHello\nthere\n\n[Chorus]\nSing it");
    expect(show(out)).toEqual([[["[Verse 1]", "Hello", "there"]], [["[Chorus]", "Sing it"]]]);
    expect(out.map((s) => s.part)).toEqual(["Verse 1", "Chorus"]);
    expect(out.every((s) => !s.cont)).toBe(true);
  });

  it("carries a part too long for the screen onto the next slide, with its label again", () => {
    const out = slides("[Verse 1]\nA\nB\nC\nD\nE\n[Chorus]\nF", { capacity: 4 });
    expect(show(out)).toEqual([
      [["[Verse 1]", "A", "B", "C"]],
      [["[Verse 1]", "D", "E"]],
      [["[Chorus]", "F"]],
    ]);
    expect(out.map((s) => s.cont)).toEqual([false, true, false]);
    expect(out.map((s) => s.part)).toEqual(["Verse 1", "Verse 1", "Chorus"]);
  });

  it("never cuts a chord line off from the lyric under it", () => {
    const out = slides("[Verse 1]\n[ch]G[/ch]\nHello\n[ch]C[/ch]\nthere\n[ch]D[/ch]\nfriend", { capacity: 4 });
    expect(show(out)).toEqual([
      [["[Verse 1]", "G", "Hello"]],
      [["[Verse 1]", "C", "there"]],
      [["[Verse 1]", "D", "friend"]],
    ]);
  });

  it("cuts at a blank line when there is one in the second half of the screen", () => {
    const out = slides("[Verse 1]\nA\nB\n\nC\nD\nE", { capacity: 5 });
    expect(show(out)).toEqual([[["[Verse 1]", "A", "B"]], [["[Verse 1]", "C", "D", "E"]]]);
  });

  describe("two columns", () => {
    const song = "[Verse 1]\nA\nB\n[Chorus]\nC\nD\n[Bridge]\nE\nF\nG\n[Outro]\nH";

    it("puts the next part in the right column, and more under it while it stays no taller than the left", () => {
      const long = "[Verse 1]\nA\nB\nC\nD\nE\n[Chorus]\nF\n[Bridge]\nG\n[Outro]\nH\nI";
      const out = slides(long, { capacity: 8, columns: { "Verse 1": 2 } });
      expect(show(out)).toEqual([
        [["[Verse 1]", "A", "B", "C", "D", "E"], ["[Chorus]", "F", "", "[Bridge]", "G"]],
        [["[Outro]", "H", "I"]],
      ]);
      expect(out.map((s) => s.part)).toEqual(["Verse 1", "Outro"]);
    });

    it("takes in no more parts than keep the text as big as the slide's own part allows", () => {
      const out = slides(song, { capacity: 8, columns: { "Verse 1": 2 } });
      expect(show(out)).toEqual([
        [["[Verse 1]", "A", "B"], ["[Chorus]", "C", "D"]],
        [["[Bridge]", "E", "F", "G"]],
        [["[Outro]", "H"]],
      ]);
    });

    it("leaves a part that doesn't fit whole for the next slide", () => {
      const out = slides(song, { capacity: 4, columns: { "Verse 1": 2 } });
      expect(show(out)).toEqual([
        [["[Verse 1]", "A", "B"], ["[Chorus]", "C", "D"]],
        [["[Bridge]", "E", "F", "G"]],
        [["[Outro]", "H"]],
      ]);
    });

    it("runs a long part down the left column, on into the right, then onto the next slide", () => {
      const out = slides("[Verse 1]\nA\nB\nC\nD\nE\nF\n[Chorus]\nG", { capacity: 3, columns: { "Verse 1": 2 } });
      expect(show(out)).toEqual([
        [["[Verse 1]", "A", "B"], ["C", "D", "E"]],
        [["[Verse 1]", "F"], ["[Chorus]", "G"]],
      ]);
      expect(out.map((s) => s.cont)).toEqual([false, true]);
    });

    it("leaves one-column slides to their own part", () => {
      const out = slides(song, { capacity: 20, columns: { Chorus: 2 } });
      expect(show(out)[0]).toEqual([["[Verse 1]", "A", "B"]]);
      expect(show(out)[1]).toEqual([["[Chorus]", "C", "D"], ["[Bridge]", "E", "F", "G"]]);
    });
  });

  describe("modes", () => {
    const song = "[Verse 1]\n[ch]G[/ch]\nHello\n[ch]D[/ch]there\n[Solo]\n[ch]Em[/ch]  [ch]C[/ch]";

    it("shows lyrics only, keeping every label, with each line's place in its part", () => {
      const out = slides(song, { mode: "lyrics" });
      expect(show(out)).toEqual([[["[Verse 1]", "Hello", "there"]], [["[Solo]"]]]);
      expect(out[0].columns[0].map((r) => r.src)).toEqual([-1, 1, 2]);
    });

    it("shows chords only", () => {
      const out = slides(song, { mode: "chords" });
      expect(show(out)).toEqual([[["[Verse 1]", "G", "D"]], [["[Solo]", "Em  C"]]]);
      expect(out[0].columns[0].map((r) => r.src)).toEqual([-1, 0, 2]);
    });
  });

  it("counts a line too wide for the screen as the screen lines it wraps onto", () => {
    const out = slides("[Verse 1]\nshort\nthis line is twenty ch\nend", { capacity: 4, width: 10 });
    expect(show(out)).toEqual([[["[Verse 1]", "short"]], [["[Verse 1]", "this line is twenty ch"]], [["[Verse 1]", "end"]]]);
  });

  it("still moves on when a label alone fills the screen", () => {
    const out = slides("[A label far too long]\nabc\ndef", { capacity: 2, width: 5 });
    expect(show(out)).toEqual([[["[A label far too long]", "abc"]], [["[A label far too long]", "def"]]]);
  });

  it("counts lines as wrapping sooner in a half-width column", () => {
    const out = slides("[Verse 1]\nabcdefghij\nk\n[Chorus]\nl", { capacity: 3, width: 20, columns: { "Verse 1": 2 } });
    expect(show(out)).toEqual([[["[Verse 1]", "abcdefghij", "k"], ["[Chorus]", "l"]]]);
    const narrow = slides("[Verse 1]\nabcdefghijk\nk\n[Chorus]\nl", { capacity: 3, width: 20, columns: { "Verse 1": 2 } });
    expect(show(narrow)).toEqual([[["[Verse 1]", "abcdefghijk"], ["k"]], [["[Chorus]", "l"]]]);
  });

  it("makes no slides for an empty sheet, or one of blank lines", () => {
    expect(slides("")).toEqual([]);
    expect(slides("\n  \n")).toEqual([]);
  });

  it("splits a sheet with no labels into screen-sized slides", () => {
    const out = slides("A\nB\nC\nD\nE", { capacity: 2 });
    expect(show(out)).toEqual([[["A", "B"]], [["C", "D"]], [["E"]]]);
    expect(out.map((s) => s.cont)).toEqual([false, true, true]);
  });
});

describe("placeNote", () => {
  const song = "[Verse 1]\n[ch]G[/ch]\nHello\nthere\n[Chorus]\n[ch]D[/ch]\nSing it\nloud";
  /** The text of the line a note lands on, and whether it had to move. */
  const land = (content: string, anchor: Parameters<typeof placeNote>[0], mode: StageMode = "both") => {
    const out = slides(content, { mode });
    const place = placeNote(anchor, out);
    if (!place) return null;
    const row = out[place.slide].columns[place.column][place.row];
    const text = row.line.kind === "section" ? `[${row.line.label}]` : row.line.parts.map((p) => (p.type === "chord" ? p.chord : p.text)).join("");
    return { slide: place.slide, text, moved: place.moved };
  };
  const sing = { part: "Chorus", src: 1, line: "Sing it" };

  it("finds the line it was pinned to", () => {
    expect(land(song, sing)).toEqual({ slide: 1, text: "Sing it", moved: false });
  });

  it("follows its line when a bandmate adds a line above it", () => {
    expect(land(song.replace("[Chorus]\n", "[Chorus]\nOh\n"), sing)).toEqual({ slide: 1, text: "Sing it", moved: false });
  });

  it("goes to the nearest line when its own line was edited", () => {
    expect(land(song.replace("Sing it", "Shout it"), sing)).toEqual({ slide: 1, text: "Shout it", moved: false });
  });

  it("goes to the nearest line shown when its line is hidden in this mode", () => {
    expect(land(song, { part: "Chorus", src: 0, line: "D" }, "lyrics")).toEqual({ slide: 1, text: "Sing it", moved: false });
  });

  it("moves to the first slide, marked moved, when its part is gone", () => {
    expect(land(song.replace("[Chorus]", "[Refrain]"), sing)).toEqual({ slide: 0, text: "G", moved: true });
  });

  it("has nowhere to go in an empty song", () => {
    expect(placeNote(sing, [])).toBeNull();
  });

  it("anchors to a row by its part, place and text", () => {
    const out = slides(song);
    expect(anchorOf(out[1].columns[0][2])).toEqual(sing);
  });
});
