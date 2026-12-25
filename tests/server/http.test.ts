import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { guard, HttpError, json } from "../../netlify/functions/lib/http";
import { NotFoundError } from "../../netlify/functions/lib/checks";

/** A band's things are for its members, so no answer may turn up in search results. */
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

describe("an HttpError", () => {
  it("becomes its own status, with its message and whatever else it carries", async () => {
    const fails = guard(async () => Promise.reject(new HttpError(410, "This invite has ended.", { code: "invite-ended" })));
    const res = await fails(new Request("https://example.test/api/invites/x"));
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ message: "This invite has ended.", code: "invite-ended" });
  });

  it("needs nothing else", async () => {
    const res = await guard(async () => Promise.reject(new HttpError(403, "No")))(new Request("https://example.test/api/hq/x"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ message: "No" });
  });
});
