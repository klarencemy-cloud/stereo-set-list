import { describe, it, expect } from "vitest";
import { slideShowing, stageSlides, type Slide, type StageMode, type StageRow } from "../../src/shared/stage";
import { rowLength } from "../../src/shared/stageWrap";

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
    expect(out.every((s) => !s.continued)).toBe(true);
  });

  it("carries a part too long for the screen onto the next slide, with its label again", () => {
    const out = slides("[Verse 1]\nA\nB\nC\nD\nE\n[Chorus]\nF", { capacity: 4 });
    expect(show(out)).toEqual([
      [["[Verse 1]", "A", "B", "C"]],
      [["[Verse 1]", "D", "E"]],
      [["[Chorus]", "F"]],
    ]);
    expect(out.map((s) => s.continued)).toEqual([false, true, false]);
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
      expect(out.map((s) => s.continued)).toEqual([false, true]);
    });

    describe("with the text fitted to the screen", () => {
      // A stand-in for stage's fitted text size: the biggest at which the rows fit down and the longest line fits
      // across a column half of 1000 px wide, capped at 56 px.
      const sizeOf = (columns: StageRow[][]) => {
        const rows = Math.max(1, ...columns.map((c) => c.length));
        const chars = Math.max(1, ...columns.flat().map(rowLength));
        return Math.min(56, 1000 / (rows * 1.3), 470 / (chars * 0.6));
      };
      const fitted = (content: string, withSize = true) =>
        stageSlides(content, {
          mode: "lyrics",
          capacity: 42,
          columnsOf: (part) => (part === "Verse" ? 2 : 1),
          widthOf: () => 43,
          sizeOf: withSize ? sizeOf : undefined,
        });
      const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");

      it("leaves a part with more rows than the slide for the next slide, as it would make the text smaller", () => {
        const out = fitted(`[Verse]\nHi\n[Chorus]\n${lines(20)}`);
        expect(show(out).map((s) => s.length)).toEqual([1, 1]);
        expect(out.map((s) => s.part)).toEqual(["Verse", "Chorus"]);
      });

      it("leaves a part with a wider line for the next slide, as it would make the text smaller", () => {
        const out = fitted(`[Verse]\nHi\n[Chorus]\n${"x".repeat(40)}`);
        expect(show(out)).toEqual([[["[Verse]", "Hi"]], [["[Chorus]", "x".repeat(40)]]]);
      });

      it("takes in a part that leaves the text as big", () => {
        const out = fitted("[Verse]\nHi\n[Chorus]\nla la");
        expect(show(out)).toEqual([[["[Verse]", "Hi"], ["[Chorus]", "la la"]]]);
      });

      it("puts nothing under the right column that would make the text smaller", () => {
        const out = fitted(`[Verse]\n${lines(5)}\n[Chorus]\nla\n[Bridge]\n${"x".repeat(40)}`);
        expect(show(out)).toEqual([
          [["[Verse]", ...lines(5).split("\n")], ["[Chorus]", "la"]],
          [["[Bridge]", "x".repeat(40)]],
        ]);
      });

      it("takes in parts as before when there is no text size to keep", () => {
        const out = fitted(`[Verse]\nHi\n[Chorus]\n${lines(20)}`, false);
        expect(show(out).map((s) => s.length)).toEqual([2]);
      });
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
      expect(out[0].columns[0].map((r) => r.sourceIndex)).toEqual([-1, 1, 2]);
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
      expect(out[0].columns[0].map((r) => r.sourceIndex)).toEqual([-1, 0, 2]);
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

  describe("guitar tab", () => {
    const tab = "e|--0--1--|--2--3--|\nB|--1--2--|--3--4--|\nG|--2--3--|--4--5--|";

    it("cuts a tab block wider than the column with every string at the same place, so the strings stay stacked", () => {
      const out = slides(`[Intro]\n${tab}`, { width: 10 });
      expect(show(out)).toEqual([
        [["[Intro]", "e|--0--1--", "B|--1--2--", "G|--2--3--", "|--2--3--|", "|--3--4--|", "|--4--5--|"]],
      ]);
      const rows = out[0].columns[0];
      expect(rows.every((r) => r.line.kind !== "line" || r.line.parts.map((p) => (p.type === "chord" ? p.chord : p.text)).join("").length <= 10)).toBe(true);
      expect(rows.map((r) => r.sourceIndex)).toEqual([-1, 0, 1, 2, 0, 1, 2]);
    });

    it("takes the chord row above along, each chord over the piece it starts in", () => {
      const out = slides(`[Intro]\n  [ch]Bb[/ch]          [ch]Gm[/ch]\n${tab}`, { width: 10 });
      expect(show(out)[0][0]).toEqual([
        "[Intro]", "  Bb      ", "e|--0--1--", "B|--1--2--", "G|--2--3--", "    Gm", "|--2--3--|", "|--3--4--|", "|--4--5--|",
      ]);
      expect(out[0].columns[0].map((r) => r.sourceIndex)).toEqual([-1, 0, 1, 2, 3, 0, 1, 2, 3]);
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
    expect(out.map((s) => s.continued)).toEqual([false, true, true]);
  });
});

describe("slideShowing", () => {
  const song = "[Verse 1]\n[ch]G[/ch]\nHello\n[ch]C[/ch]\nthere\n[Solo]\n[ch]Am[/ch]\n[Chorus]\n[ch]D[/ch]\nSing it\n[ch]E[/ch]\nloud";

  it("finds the slide holding the same line", () => {
    const out = slides(song, { capacity: 3 });
    const i = slideShowing({ part: "Chorus", sourceIndex: 2 }, out);
    expect(out[i].columns.flat().some((r) => r.part === "Chorus" && r.sourceIndex === 2)).toBe(true);
  });

  it("goes to the slide with the part's nearest line when this mode hides it", () => {
    const out = slides(song, { mode: "lyrics", capacity: 2 });
    // "loud" is the Chorus's line 3; its chord line E (line 2) is hidden in lyrics.
    const i = slideShowing({ part: "Chorus", sourceIndex: 2 }, out);
    expect(show([out[i]])[0].flat()).toContain("loud");
  });

  it("goes to the part's first slide when none of its lines is shown", () => {
    const out = slides(song, { mode: "lyrics", capacity: 2 });
    const i = slideShowing({ part: "Solo", sourceIndex: 0 }, out);
    expect(show([out[i]])[0].flat()).toContain("[Solo]");
  });

  it("goes to the line below when two lines of the part are as near", () => {
    // Line 1 (the chord G) is hidden in lyrics; Hello (0) and there (2) are as near, and there is on the next slide.
    const out = slides("[Verse 1]\nHello\n[ch]G[/ch]\nthere", { mode: "lyrics", capacity: 2 });
    expect(show(out)).toEqual([[["[Verse 1]", "Hello"]], [["[Verse 1]", "there"]]]);
    expect(slideShowing({ part: "Verse 1", sourceIndex: 1 }, out)).toBe(1);
  });

  it("has no slide for a part that is gone", () => {
    expect(slideShowing({ part: "Bridge", sourceIndex: 0 }, slides(song, { capacity: 2 }))).toBe(-1);
    expect(slideShowing({ part: "Chorus", sourceIndex: 0 }, [])).toBe(-1);
  });
});
