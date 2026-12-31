import { expect, it } from "vitest";
import { softHyphens } from "../../src/app/softHyphens";

const shown = (words: string) => softHyphens(words).replaceAll("\u00ad", "-");

it.each([
  ["Valentine", "Valen-tine"],
  ["Rehearsal", "Rehear-sal"],
  ["New Valentine show", "New Valen-tine show"],
])("lets a long word break near its middle, between two consonants (%s)", (words, broken) => {
  expect(shown(words)).toBe(broken);
});

it("never breaks a sound written with two letters", () => {
  expect(shown("Birthdays")).toBe("Birth-days");
});

it.each(["Rehearse", "Party", "Studio", ""])("leaves a word alone that is short or has no such place (%s)", (words) => {
  expect(shown(words)).toBe(words);
});
