import { describe, expect, it } from "vitest";
import { readFlags } from "../../scripts/lib/commandLine";

describe("readFlags", () => {
  const read = (...argv: string[]) => readFlags(argv, ["namespace", "to"], ["dry-run"]);

  it("reads the flags in any order", () => {
    expect(read("--dry-run", "--to", "x", "--namespace", "dev")).toEqual({ namespace: "dev", to: "x", "dry-run": true });
    expect(read("--namespace", "dev")).toEqual({ namespace: "dev", "dry-run": false });
  });

  it("refuses a flag it doesn't know, and one with its value missing", () => {
    expect(() => read("--dry-rnu")).toThrow("unknown argument --dry-rnu");
    expect(() => read("dev")).toThrow("unknown argument dev");
    expect(() => read("--namespace")).toThrow("--namespace needs a value");
    expect(() => read("--namespace", "--dry-run")).toThrow("--namespace needs a value");
  });
});
