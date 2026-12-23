import { describe, expect, it } from "vitest";
import {
  KEYS,
  isChord,
  isSameKey,
  isValidKey,
  prefersFlats,
  semitonesBetween,
  showsAsWritten,
  transposeChord,
  spellKey,
  transposeKey,
} from "../../src/shared/transpose";

describe("KEYS", () => {
  it("lists the 12 major keys", () => {
    expect(KEYS).toEqual(["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]);
  });
});

describe("semitonesBetween", () => {
  it("measures upward distance using the root only", () => {
    expect(semitonesBetween("G", "A")).toBe(2);
    expect(semitonesBetween("A", "G")).toBe(10);
    expect(semitonesBetween("Em", "Gm")).toBe(3);
  });
  it("throws on an unknown key", () => {
    expect(() => semitonesBetween("H", "C")).toThrow();
  });
});

describe("prefersFlats", () => {
  it("is true for flat keys and flat minor keys", () => {
    for (const k of ["F", "Bb", "Eb", "Ab", "Db", "Gb", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"]) {
      expect(prefersFlats(k)).toBe(true);
    }
  });
  it("is false for sharp keys", () => {
    for (const k of ["C", "G", "D", "A", "E", "B", "Em", "Am"]) {
      expect(prefersFlats(k)).toBe(false);
    }
  });
});

describe("transposeKey", () => {
  it("transposes keys", () => {
    expect(transposeKey("G", 2)).toBe("A");
    expect(transposeKey("G", -2)).toBe("F");
    expect(transposeKey("C", 1)).toBe("Db");
    expect(transposeKey("Em", 1)).toBe("Fm");
  });
});

describe("transposeChord", () => {
  it("transposes roots, keeping suffixes", () => {
    expect(transposeChord("A7", 2, false)).toBe("B7");
    expect(transposeChord("Bbmaj7", 2, false)).toBe("Cmaj7");
    expect(transposeChord("F#m7b5", 1, false)).toBe("Gm7b5");
  });
  it("transposes slash bass and brackets", () => {
    expect(transposeChord("C/G", 2, false)).toBe("D/A");
    expect(transposeChord("(G)", 2, false)).toBe("(A)");
  });
  it("chooses flats or sharps", () => {
    expect(transposeChord("G", 3, true)).toBe("Bb");
    expect(transposeChord("G", 3, false)).toBe("A#");
  });
  it("returns non-chords unchanged", () => {
    expect(transposeChord("x2", 2, false)).toBe("x2");
    expect(transposeChord("N.C.", 2, false)).toBe("N.C.");
  });
  it("transposes chords with bracketed or unusual suffixes", () => {
    expect(transposeChord("C7(b9)", 2, false)).toBe("D7(b9)");
    expect(transposeChord("Am(maj7)", 2, false)).toBe("Bm(maj7)");
    expect(transposeChord("Cmaj7(9)", 2, false)).toBe("Dmaj7(9)");
    expect(transposeChord("Bm7(b5)", 1, false)).toBe("Cm7(b5)");
    expect(transposeChord("C(add9)", 2, false)).toBe("D(add9)");
    expect(transposeChord("(C7(b9))", 2, false)).toBe("(D7(b9))");
  });
  it("treats 6/9 as a suffix, not a slash bass", () => {
    expect(transposeChord("G6/9", 2, false)).toBe("A6/9");
    expect(transposeChord("G6/9/B", 2, false)).toBe("A6/9/C#");
  });
  it("leaves chords with an unknown root alone", () => {
    expect(transposeChord("H7", 2, false)).toBe("H7");
    expect(transposeChord("N.C.", 2, false)).toBe("N.C.");
  });
  it("moves Cb, Fb, E# and B#, as a root and as a bass", () => {
    expect(transposeChord("Cb", 2, true)).toBe("Db");
    expect(transposeChord("Cb", 1, false)).toBe("C");
    expect(transposeChord("Fbmaj7", 1, false)).toBe("Fmaj7");
    expect(transposeChord("E#m7b5", 2, false)).toBe("Gm7b5");
    expect(transposeChord("B#", 2, false)).toBe("D");
    expect(transposeChord("C#/E#", 1, false)).toBe("D/F#");
    expect(transposeChord("G#/B#", 2, false)).toBe("A#/D");
    expect(transposeChord("Abm/Cb", 1, false)).toBe("Am/C");
  });
  it("moves a chord with only one of its brackets, as in (G  D)", () => {
    expect(transposeChord("(G", 2, false)).toBe("(A");
    expect(transposeChord("D)", 2, false)).toBe("E)");
    expect(transposeChord("(C7(b9)", 2, false)).toBe("(D7(b9)");
    expect(transposeChord("C7(b9))", 2, false)).toBe("D7(b9))");
  });
});

describe("isValidKey", () => {
  it("accepts a root with an optional minor m", () => {
    for (const k of ["C", "F#", "Bb", "Em", "F#m", "Bbm", "Gb", "A#m"]) expect(isValidKey(k)).toBe(true);
  });
  it("rejects anything else", () => {
    for (const k of ["", "H", "Cb", "Emaj", "C7", "c", "Am7", " G"]) expect(isValidKey(k)).toBe(false);
  });
});

describe("isSameKey", () => {
  it("is true for one key under two names", () => {
    for (const [a, b] of [["Gb", "F#"], ["C#", "Db"], ["Abm", "G#m"], ["G", "G"]]) {
      expect(isSameKey(a, b)).toBe(true);
      expect(isSameKey(b, a)).toBe(true);
    }
  });
  it("is false for another note, or major against minor", () => {
    for (const [a, b] of [["G", "A"], ["Gb", "G"], ["C", "Cm"], ["Gb", "F#m"]]) expect(isSameKey(a, b)).toBe(false);
  });
  it("compares empty and unreadable keys as text", () => {
    for (const k of ["", "H", "Dbmaj"]) expect(isSameKey(k, k)).toBe(true);
    for (const [a, b] of [["", "G"], ["G", ""], ["H", "J"], ["H", "G"], ["Dbmaj", "C#maj"]]) expect(isSameKey(a, b)).toBe(false);
  });
});

describe("showsAsWritten", () => {
  it("needs a key that can be read, and no spelling chosen", () => {
    expect(showsAsWritten("Gb", "F#", null)).toBe(true);
    expect(showsAsWritten("Gb", "Gb", "flats")).toBe(false);
    expect(showsAsWritten("Dbmaj", "Dbmaj", null)).toBe(false);
    expect(showsAsWritten("", "", null)).toBe(false);
  });
});

describe("isChord", () => {
  it("accepts chords", () => {
    for (const t of ["G", "(G)", "C/G", "F#m7b5", "Bbmaj7", "A", "A7", "Em", "Cmaj7", "Gm7b5", "Dsus4", "Asus2", "Cadd9", "Bdim", "Caug", "C+", "Dm7", "G6", "E9", "A13", "D7sus4"]) expect(isChord(t)).toBe(true);
  });
  it("answers at once for a long run of digits that is no chord", () => {
    const started = performance.now();
    expect(isChord(`A${"1".repeat(5000)}x`)).toBe(false);
    expect(isChord(`A(${"1".repeat(5000)}x`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });
  it("accepts bracketed alterations", () => {
    for (const t of ["E7(#9)", "Bm7(b5)", "C(add9)", "Am(maj7)", "G7(b9,#11)", "(C7(b9))"]) expect(isChord(t)).toBe(true);
    for (const t of ["A(long)", "G(x2)", "C()"]) expect(isChord(t)).toBe(false);
  });
  it("handles degree and o-slash suffixes", () => {
    expect(isChord("C°")).toBe(true);
    expect(isChord("Bø7")).toBe(true);
    expect(isChord("C�")).toBe(false);
  });
  it("rejects non-chords", () => {
    for (const t of ["x2", "|", "-", "day", "[Verse", "Bed", "Dead", "Dog", "Game", "Cat", "Chorus", "Bridge", "Coda", "Fade"]) expect(isChord(t)).toBe(false);
  });
});

describe("spellKey", () => {
  it("spells a transposed band key in sharps or flats", () => {
    expect(spellKey("Db", "D", "sharps")).toBe("C#");
    expect(spellKey("Bbm", "Bm", "sharps")).toBe("A#m");
    expect(spellKey("F#", "G", "flats")).toBe("Gb");
    expect(spellKey("D#m", "Em", "flats")).toBe("Ebm");
  });
  it("leaves natural keys alone", () => {
    expect(spellKey("A", "G", "flats")).toBe("A");
  });
  it("spells a transposed key in sharps when this phone has not chosen", () => {
    expect(spellKey("Db", "D", null)).toBe("C#");
  });
  it("shows the original key as written until this phone chooses a spelling", () => {
    expect(spellKey("Bb", "Bb", null)).toBe("Bb");
    expect(spellKey("F#", "Gb", null)).toBe("Gb");
  });
  it("re-spells the original key once this phone has chosen", () => {
    expect(spellKey("Bb", "Bb", "sharps")).toBe("A#");
    expect(spellKey("F#", "Gb", "sharps")).toBe("F#");
    expect(spellKey("F#", "F#", "flats")).toBe("Gb");
  });
  it("keeps the band key's own major or minor when it shares a root with the original key", () => {
    expect(spellKey("C", "Cm", null)).toBe("C");
    expect(spellKey("Gbm", "F#", null)).toBe("F#m");
  });
  it("returns an empty or unreadable key unchanged", () => {
    expect(spellKey("", "", "sharps")).toBe("");
    expect(spellKey("H", "G", "sharps")).toBe("H");
    expect(spellKey("Db", "", "sharps")).toBe("C#");
  });
});
