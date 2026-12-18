import { describe, expect, it } from "vitest";
import { escapeLike, isValidNamespace, supabaseKV } from "../../netlify/functions/lib/supabaseKV";

describe("supabaseKV helpers", () => {
  it("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLike("songs/")).toBe("songs/");
    expect(escapeLike("a_b%c\\d")).toBe("a\\_b\\%c\\\\d");
  });

  it("accepts only short lowercase namespaces", () => {
    for (const ok of ["prod", "dev", "test-1734500000000"]) expect(isValidNamespace(ok)).toBe(true);
    for (const bad of ["", "Prod", "prod/x", "a".repeat(41), "prod "]) expect(isValidNamespace(bad)).toBe(false);
  });

  it("refuses to build with a bad namespace", () => {
    expect(() => supabaseKV({ url: "https://x.supabase.co", secretKey: "k", namespace: "" })).toThrow(/namespace/);
  });
});
