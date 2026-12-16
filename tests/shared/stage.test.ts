import { describe, it, expect } from "vitest";
import { anchorOf, placeNote, slideShowing, stageSlides, type Slide, type StageMode } from "../../src/shared/stage";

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

    it("takes the indent off lyric lines, which only lined them up under chords", () => {
      const out = slides("[Verse 1]\n[ch]G[/ch]      [ch]A7[/ch]\n   Nung tayo ay bata pa.  \nAt ang galing", { mode: "lyrics" });
      expect(show(out)).toEqual([[["[Verse 1]", "Nung tayo ay bata pa.", "At ang galing"]]]);
    });

    it("keeps the indent in both, where it lines the words up under the chords", () => {
      const out = slides("[Verse 1]\n   [ch]G[/ch]\n   Nung", { mode: "both" });
      expect(show(out)).toEqual([[["[Verse 1]", "   G", "   Nung"]]]);
    });

    it("shows chords only", () => {
      const out = slides(song, { mode: "chords" });
      expect(show(out)).toEqual([[["[Verse 1]", "G", "D"]], [["[Solo]", "Em  |  C"]]]);
      expect(out[0].columns[0].map((r) => r.src)).toEqual([-1, 0, 2]);
    });

    it("puts bars between the chords in chords only, in place of the spacing that lined them up over words", () => {
      const src = "[Intro]\n[ch]G[/ch]   [ch]A7[/ch]  |  [ch]C[/ch]       [ch]G[/ch]   x2\n([ch]G[/ch]  [ch]A7[/ch])\n( [ch]C[/ch] )  [ch]D[/ch]";
      expect(show(slides(src, { mode: "chords" }))).toEqual([
        [["[Intro]", "G  |  A7  |  C  |  G  |  x2", "(G  |  A7)", "(C)  |  D"]],
      ]);
    });
  });

  it("breaks a line too wide for the screen between words, each piece a row of its own", () => {
    const out = slides("[Verse 1]\nshort\nthis line is twenty ch\nend", { capacity: 4, width: 10 });
    expect(show(out)).toEqual([[["[Verse 1]", "short", "this line", "is twenty"]], [["[Verse 1]", "ch", "end"]]]);
  });

  it("breaks a chord line together with the lyric under it, at the same word, so the chords stay over their words", () => {
    const src = "[Pre-chorus]\n[ch]Em[/ch]         [ch]G[/ch]         [ch]C[/ch]\n   Pagkagaling sa skwela ay";
    expect(show(slides(src, { width: 16 }))).toEqual([
      [["[Pre-chorus]", "Em         G", "   Pagkagaling", "      C", "sa skwela ay"]],
    ]);
  });

  it("leaves a pair that fits as written", () => {
    const src = "[Verse 1]\n[ch]G[/ch]    [ch]A7[/ch]\nMagkahawak ang";
    expect(show(slides(src, { width: 16 }))).toEqual([[["[Verse 1]", "G    A7", "Magkahawak ang"]]]);
  });

  it("pins a note on a broken line to the whole line, so it finds it again at any size", () => {
    const src = "[Verse 1]\nthis line is twenty ch";
    const piece = slides(src, { width: 10 })[0].columns[0][2];
    expect(anchorOf(piece)).toEqual({ part: "Verse 1", src: 0, line: "this line is twenty ch" });
    const place = placeNote(anchorOf(piece)!, slides(src));
    expect(place).toEqual({ slide: 0, column: 0, row: 1, moved: false });
  });

  describe("guitar tab", () => {
    const tab = "e|--0--1--|--2--3--|\nB|--1--2--|--3--4--|\nG|--2--3--|--4--5--|";

    it("cuts a tab block wider than the column with every string at the same place, so the strings stay stacked", () => {
      const out = slides(`[Intro]\n${tab}`, { width: 10 });
      expect(show(out)).toEqual([
        [["[Intro]", "e|--0--1--", "B|--1--2--", "G|--2--3--", "|--2--3--|", "|--3--4--|", "|--4--5--|"]],
      ]);
      const rows = out[0].columns[0];
      expect(rows.every((r) => r.line.kind !== "line" || r.line.parts.map((p) => (p.type === "chord" ? p.chord : p.text)).join("").length <= 10)).toBe(true);
      expect(rows.map((r) => r.src)).toEqual([-1, 0, 1, 2, 0, 1, 2]);
      expect(anchorOf(rows[5])).toEqual({ part: "Intro", src: 1, line: "B|--1--2--|--3--4--|" });
    });

    it("takes the chord row above along, each chord over the piece it starts in", () => {
      const out = slides(`[Intro]\n  [ch]Bb[/ch]          [ch]Gm[/ch]\n${tab}`, { width: 10 });
      expect(show(out)[0][0]).toEqual([
        "[Intro]", "  Bb      ", "e|--0--1--", "B|--1--2--", "G|--2--3--", "    Gm", "|--2--3--|", "|--3--4--|", "|--4--5--|",
      ]);
      expect(out[0].columns[0].map((r) => r.src)).toEqual([-1, 0, 1, 2, 3, 0, 1, 2, 3]);
    });

    it("keeps one piece's strings in one column", () => {
      const out = slides(`[Intro]\n${tab}`, { width: 20, capacity: 5, columns: { Intro: 2 } });
      expect(show(out)).toEqual([[["[Intro]", "e|--0--1--", "B|--1--2--", "G|--2--3--"], ["|--2--3--|", "|--3--4--|", "|--4--5--|"]]]);
    });

    it("leaves the chord row above a tab block as written in chords only", () => {
      const out = slides(`[Intro]\n[ch]Bb[/ch]         [ch]Gm[/ch]\n${tab}`, { mode: "chords" });
      expect(show(out)[0][0]).toEqual(["[Intro]", "Bb         Gm", ...tab.split("\n")]);
    });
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

  it("goes to the line below when two lines are as near, as a chord line belongs to the lyric under it", () => {
    const two = "[Verse 1]\nHello\n[ch]G[/ch]\nthere";
    expect(land(two, { part: "Verse 1", src: 1, line: "G" }, "lyrics")).toEqual({ slide: 0, text: "there", moved: false });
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

describe("slideShowing", () => {
  const song = "[Verse 1]\n[ch]G[/ch]\nHello\n[ch]C[/ch]\nthere\n[Solo]\n[ch]Am[/ch]\n[Chorus]\n[ch]D[/ch]\nSing it\n[ch]E[/ch]\nloud";

  it("finds the slide holding the same line", () => {
    const out = slides(song, { capacity: 3 });
    const i = slideShowing({ part: "Chorus", src: 2 }, out);
    expect(out[i].columns.flat().some((r) => r.part === "Chorus" && r.src === 2)).toBe(true);
  });

  it("goes to the slide with the part's nearest line when this mode hides it", () => {
    const out = slides(song, { mode: "lyrics", capacity: 2 });
    // "loud" is the Chorus's src 3; its chord line E (src 2) is hidden in lyrics.
    const i = slideShowing({ part: "Chorus", src: 2 }, out);
    expect(show([out[i]])[0].flat()).toContain("loud");
  });

  it("goes to the part's first slide when none of its lines is shown", () => {
    const out = slides(song, { mode: "lyrics", capacity: 2 });
    const i = slideShowing({ part: "Solo", src: 0 }, out);
    expect(show([out[i]])[0].flat()).toContain("[Solo]");
  });

  it("has no slide for a part that is gone", () => {
    expect(slideShowing({ part: "Bridge", src: 0 }, slides(song, { capacity: 2 }))).toBe(-1);
    expect(slideShowing({ part: "Chorus", src: 0 }, [])).toBe(-1);
  });
});
