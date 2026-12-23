import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { guard, json } from "../../netlify/functions/lib/http";
import { NotFoundError } from "../../netlify/functions/lib/repo";

/** The site's address is its only protection, so it must stay out of search results. */
const PRIVATE = { "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" };

describe("headers that keep the site private", () => {
  const request = new Request("https://example.test/api/songs");

  it("go with every API answer, a file or an error included", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const answers = [
      async () => json([]),
      async () => new Response(new Uint8Array([1]), { headers: { "Content-Type": "audio/mpeg" } }),
      async () => Promise.reject(new NotFoundError("Song not found")),
      async () => Promise.reject(new Error("boom")),
    ];
    for (const answer of answers) {
      const res = await guard(answer)(request);
      for (const [name, value] of Object.entries(PRIVATE)) expect(res.headers.get(name)).toBe(value);
    }
    vi.restoreAllMocks();
  });

  it("keep the answer's own headers and status", async () => {
    const res = await guard(async () => json({ ok: true }, 201))(request);
    expect(res.status).toBe(201);
    expect(res.headers.get("Content-Type")).toBe("application/json");
  });

  it("go with every page and file Netlify serves (functions don't read _headers)", () => {
    const [path, ...headers] = readFileSync("public/_headers", "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
    expect(path).toBe("/*");
    expect(headers.map((h) => h.trim())).toEqual(Object.entries(PRIVATE).map(([name, value]) => `${name}: ${value}`));
  });
});
