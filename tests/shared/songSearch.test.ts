import { describe, it, expect } from "vitest";
import { matchesSearch } from "../../src/shared/songSearch";

const song = (title: string, artist = "") => ({ title, artist });

describe("matchesSearch", () => {
  it("finds part of the title or the artist, ignoring case", () => {
    expect(matchesSearch(song("Wonderwall", "Oasis"), "WONDER")).toBe(true);
    expect(matchesSearch(song("Wonderwall", "Oasis"), "oAs")).toBe(true);
  });

  it("ignores spaces around the typed text", () => {
    expect(matchesSearch(song("Wonderwall"), "  wonder ")).toBe(true);
  });

  // Written as escapes, since the two forms look the same: one character, or a letter followed by its mark.
  it.each([
    ["one character", "Se\u00f1orita"],
    ["a letter and its mark", "Sen\u0303orita"],
  ])("finds an accented title without typing the accent (%s)", (_form, title) => {
    expect(matchesSearch(song(title), "senorita")).toBe(true);
  });

  it.each([
    ["one character", "Beyonc\u00e9"],
    ["a letter and its mark", "Beyonce\u0301"],
  ])("finds an accented artist without typing the accent (%s)", (_form, artist) => {
    expect(matchesSearch(song("Halo", artist), "beyonce")).toBe(true);
  });

  it.each([
    ["one character", "SE\u00d1ORITA"],
    ["a letter and its mark", "SEN\u0303ORITA"],
  ])("finds a title and an artist without accents when the accent is typed (%s)", (_form, typed) => {
    expect(matchesSearch(song("Senorita"), typed)).toBe(true);
    expect(matchesSearch(song("Halo", "Senorita"), typed)).toBe(true);
  });

  it("matches every song when nothing, or only spaces, is typed", () => {
    expect(matchesSearch(song("Wonderwall"), "")).toBe(true);
    expect(matchesSearch(song("Wonderwall"), "   ")).toBe(true);
  });

  it("doesn't match a different word", () => {
    expect(matchesSearch(song("Se\u00f1orita", "Beyonc\u00e9"), "senora")).toBe(false);
  });

  it("still tells \u00f8 from o and \u00df from ss", () => {
    expect(matchesSearch(song("S\u00f8nder", "Stra\u00dfe"), "sonder")).toBe(false);
    expect(matchesSearch(song("S\u00f8nder", "Stra\u00dfe"), "strasse")).toBe(false);
    expect(matchesSearch(song("S\u00f8nder", "Stra\u00dfe"), "s\u00f8n")).toBe(true);
  });
});
