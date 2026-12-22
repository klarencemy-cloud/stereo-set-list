import { describe, expect, it } from "vitest";
import { markupFromPlainText, mergeEditedText, parseSheet, plainTextFromMarkup, transposeContent } from "../../src/shared/sheet";

describe("parseSheet", () => {
  it("parses sections, chords, tab blocks and CRLF", () => {
    const src =
      "[Intro]\r\n[ch]G[/ch]   [ch]A7[/ch]   x2\r\n[tab][ch]C[/ch]    [ch]G[/ch]\r\nHello there[/tab]";
    expect(parseSheet(src)).toEqual([
      { kind: "section", label: "Intro" },
      {
        kind: "line",
        parts: [
          { type: "chord", chord: "G" },
          { type: "text", text: "   " },
          { type: "chord", chord: "A7" },
          { type: "text", text: "   x2" },
        ],
      },
      {
        kind: "line",
        parts: [
          { type: "chord", chord: "C" },
          { type: "text", text: "    " },
          { type: "chord", chord: "G" },
        ],
      },
      { kind: "line", parts: [{ type: "text", text: "Hello there" }] },
    ]);
  });

  it("does not treat a lone chord line as a section", () => {
    expect(parseSheet("[ch]G[/ch]")).toEqual([
      { kind: "line", parts: [{ type: "chord", chord: "G" }] },
    ]);
  });
});

describe("transposeContent", () => {
  it("keeps columns aligned when chords get longer", () => {
    expect(transposeContent("[ch]G[/ch]    [ch]C[/ch]", "G", "Bb", "flats")).toBe(
      "[ch]Bb[/ch]   [ch]Eb[/ch]",
    );
  });
  it("keeps columns aligned when chords get shorter", () => {
    expect(transposeContent("[ch]Bb[/ch]   [ch]Eb[/ch]", "Bb", "G", "flats")).toBe(
      "[ch]G[/ch]    [ch]C[/ch]",
    );
  });
  it("keeps at least one space between chords when they get longer", () => {
    const out = transposeContent("[ch]G[/ch] [ch]D[/ch] [ch]Em[/ch] [ch]C[/ch]", "G", "Bb", "flats");
    expect(out).toBe("[ch]Bb[/ch] [ch]F[/ch] [ch]Gm[/ch] [ch]Eb[/ch]");
    expect(out).not.toMatch(/\[\/ch\]\[ch\]/);
  });
  it("still closes up extra spaces down to one", () => {
    expect(transposeContent("[ch]G[/ch]  [ch]D[/ch]", "G", "Bb", "flats")).toBe("[ch]Bb[/ch] [ch]F[/ch]");
  });
  it("never adds trailing spaces", () => {
    expect(transposeContent("[ch]Bb[/ch]", "Bb", "G", "flats")).toBe("[ch]G[/ch]");
  });
  it("is unchanged for same key", () => {
    expect(transposeContent("[ch]G[/ch]", "G", "G", "sharps")).toBe("[ch]G[/ch]");
  });
  it("spells a transposed sheet in sharps, even in a key that used to get flats", () => {
    expect(transposeContent("[ch]D[/ch] [ch]G[/ch]", "D", "Db", "sharps")).toBe("[ch]C#[/ch] [ch]F#[/ch]");
  });
  it("spells a transposed sheet in flats when asked", () => {
    expect(transposeContent("[ch]G[/ch] [ch]D[/ch]", "G", "F#", "flats")).toBe("[ch]Gb[/ch] [ch]Db[/ch]");
  });
  it("spells a transposed sheet in sharps when this phone has not chosen", () => {
    expect(transposeContent("[ch]D[/ch] [ch]G[/ch]", "D", "Db", null)).toBe("[ch]C#[/ch] [ch]F#[/ch]");
  });
  it("leaves a sheet in its original key exactly as written until this phone chooses a spelling", () => {
    const sheet = "[ch]C[/ch] [ch]Bb[/ch] [ch]F#m[/ch]";
    expect(transposeContent(sheet, "C", "C", null)).toBe(sheet);
  });
  it("re-spells a sheet in its original key once this phone has chosen", () => {
    const sheet = "[ch]C[/ch] [ch]Bb[/ch] [ch]F#m[/ch]";
    expect(transposeContent(sheet, "C", "C", "sharps")).toBe("[ch]C[/ch] [ch]A#[/ch] [ch]F#m[/ch]");
    expect(transposeContent(sheet, "C", "C", "flats")).toBe("[ch]C[/ch] [ch]Bb[/ch] [ch]Gbm[/ch]");
  });
});

describe("markupFromPlainText", () => {
  it("wraps chords on chord lines only", () => {
    expect(markupFromPlainText("G      A7\nA day in the life")).toBe(
      "[ch]G[/ch]      [ch]A7[/ch]\nA day in the life",
    );
  });
  it("leaves repeat markers alone", () => {
    expect(markupFromPlainText("C  G  x2")).toBe("[ch]C[/ch]  [ch]G[/ch]  x2");
  });
  it.each([
    ["G  D  (x2)", "A  E  (x2)"],
    ["| G | D ||", "| A | E ||"],
    ["G / / D", "A / / E"],
    ["G  D  %", "A  E  %"],
    ["G  D  N.C.", "A  E  N.C."],
    ["NC  G", "NC  A"],
    ["( G  D )", "( A  E )"],
    ["(G  D) x4", "(A  E) x4"],
    ["E7(#9)  A", "F#7(#9)  B"],
    ["Bm7(b5)  E7(b9,#11)", "C#m7(b5)  F#7(b9,#11)"],
  ])("sees %s as a chord line, so it transposes", (line, moved) => {
    const markup = markupFromPlainText(line);
    expect(plainTextFromMarkup(markup)).toBe(line);
    // Chord names change length, and the spaces with them: only the words matter here.
    const words = (s: string) => s.trim().split(/\s+/);
    expect(words(plainTextFromMarkup(transposeContent(markup, "G", "A", null)))).toEqual(words(moved));
  });
  it.each(["A day in the life", "Dead End Road", "(x2)", "N.C.", "%  ||", "A (long) way", "Am I / are you"])("leaves %s alone: words, or marks with no chord", (line) => {
    expect(markupFromPlainText(line)).toBe(line);
  });
  it("leaves section labels alone", () => {
    expect(markupFromPlainText("[Verse 1]")).toBe("[Verse 1]");
  });
  it("leaves lines without a real chord alone", () => {
    expect(markupFromPlainText("x2")).toBe("x2");
    expect(markupFromPlainText("| - |")).toBe("| - |");
  });
  it("leaves lyric lines alone", () => {
    expect(markupFromPlainText("Dead End Road")).toBe("Dead End Road");
  });
});

describe("mergeEditedText", () => {
  const stored = "[Intro]\n[tab][ch]G[/ch]  [ch]D[/ch]\nHello [ch]Am[/ch] world\nBye[/tab]";
  const plain = plainTextFromMarkup(stored);

  it("keeps tab tags and inline chords on untouched lines after a one-line edit", () => {
    const edited = plain.replace("Bye", "Goodbye");
    expect(mergeEditedText(stored, edited)).toBe(
      "[Intro]\n[tab][ch]G[/ch]  [ch]D[/ch]\nHello [ch]Am[/ch] world\nGoodbye",
    );
  });

  it("tags chords on new lines and drops removed ones", () => {
    const edited = "[Intro]\nC  F\nHello Am world";
    expect(mergeEditedText(stored, edited)).toBe("[Intro]\n[ch]C[/ch]  [ch]F[/ch]\nHello [ch]Am[/ch] world");
  });

  it("is the original when nothing changed", () => {
    expect(mergeEditedText(stored, plain)).toBe(stored);
  });
});

describe("plainTextFromMarkup", () => {
  it("removes chord tags but keeps section lines", () => {
    expect(plainTextFromMarkup("[Verse]\n[ch]G[/ch]   [ch]D/F#[/ch]\nHello there")).toBe("[Verse]\nG   D/F#\nHello there");
  });

  it("removes tab tags", () => {
    expect(plainTextFromMarkup("[tab][ch]Am[/ch]\nla[/tab]")).toBe("Am\nla");
  });

  it("normalises CRLF like parseSheet does", () => {
    expect(plainTextFromMarkup("[ch]G[/ch]\r\nHi")).toBe("G\nHi");
  });

  it("round-trips through markupFromPlainText", () => {
    const plain = "[Chorus]\nG  D  Em  C\nSing it loud\nAm x2 | C";
    expect(markupFromPlainText(plainTextFromMarkup(markupFromPlainText(plain)))).toBe(markupFromPlainText(plain));
  });
});
