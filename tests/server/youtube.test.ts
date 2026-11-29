import { describe, expect, it, vi } from "vitest";
import { lookupVideo } from "../../netlify/functions/lib/youtube";
import { makeVideoHandler } from "../../netlify/functions/video";

const ID = "dQw4w9WgXcQ";
const reply = (status: number, body: unknown = "") =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

describe("lookupVideo", () => {
  it("gives the video's title and that it plays in the page", async () => {
    const fetchFn = reply(200, { title: "The Cure - Just Like Heaven", author_name: "The Cure" });
    expect(await lookupVideo(ID, fetchFn)).toEqual({ status: "ok", title: "The Cure - Just Like Heaven" });
    const url = new URL(String(fetchFn.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe("https://www.youtube.com/oembed");
    expect(url.searchParams.get("url")).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it("says the video can't play in the page when YouTube refuses to describe it (embedding off, or private)", async () => {
    expect(await lookupVideo(ID, reply(401, "Unauthorized"))).toEqual({ status: "blocked" });
    expect(await lookupVideo(ID, reply(403, "Forbidden"))).toEqual({ status: "blocked" });
  });

  it("says there is no such video when YouTube doesn't know the id", async () => {
    expect(await lookupVideo(ID, reply(400, "Bad Request"))).toEqual({ status: "missing" });
    expect(await lookupVideo(ID, reply(404, "Not Found"))).toEqual({ status: "missing" });
  });

  it("says it couldn't tell when YouTube is down, slow or answers oddly", async () => {
    expect(await lookupVideo(ID, reply(500))).toEqual({ status: "unknown" });
    expect(await lookupVideo(ID, reply(200, "<html>not json</html>"))).toEqual({ status: "unknown" });
    expect(await lookupVideo(ID, reply(200, { no: "title" }))).toEqual({ status: "unknown" });
    const offline = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await lookupVideo(ID, offline)).toEqual({ status: "unknown" });
  });

  it("never asks YouTube about something that isn't a video id", async () => {
    const fetchFn = reply(200, { title: "x" });
    await expect(lookupVideo("../../evil", fetchFn)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("GET /api/video/:id", () => {
  const get = (path: string, handler = makeVideoHandler(reply(200, { title: "Live 1986" }))) =>
    handler(new Request(`http://localhost/api/video${path}`));

  it("answers with the lookup", async () => {
    const res = await get(`/${ID}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", title: "Live 1986" });
  });

  it("rejects a bad id and other methods", async () => {
    expect((await get("/not-an-id")).status).toBe(400);
    expect((await get("")).status).toBe(400);
    const post = await makeVideoHandler(reply(200, {}))(new Request(`http://localhost/api/video/${ID}`, { method: "POST" }));
    expect(post.status).toBe(405);
  });
});
