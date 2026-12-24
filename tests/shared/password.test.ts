import { describe, expect, it } from "vitest";
import { canBePassword } from "../../src/shared/password";

// The shortest is counted in letters and the longest in bytes, as Supabase does.
describe("canBePassword", () => {
  it.each(["x".repeat(8), "x".repeat(72), "é".repeat(8), "é".repeat(36), "\u{1F3B8}".repeat(8)])("takes %s", (password) => {
    expect(canBePassword(password)).toBe(true);
  });
  it.each(["", "x".repeat(7), "x".repeat(73), "é".repeat(37), "\u{1F3B8}".repeat(4)])("refuses %s", (password) => {
    expect(canBePassword(password)).toBe(false);
  });
});
