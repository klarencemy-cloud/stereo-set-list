import type { Config } from "@netlify/functions";
import { inHq } from "./lib/access.js";
import { guard, json, methodNotAllowed, noContent, notFound, readBody, routeParts } from "./lib/http.js";
import { parseRange } from "./lib/range.js";
import { ValidationError, type Repo } from "./lib/repo.js";

/** An upload that is still incomplete after this long is treated as abandoned. */
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Sent with every stored mp3 byte, whole part or streamed range. Track ids are random and the
 * audio is never rewritten, so the browser can keep it for replays, for a day: not longer, as
 * someone can leave the HQ. "private" keeps the hosts' own caches from serving it to someone who isn't a member.
 */
const AUDIO_HEADERS = { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" };

export function makeTracksHandler(repo: Repo) {
  return guard(async (req) => {
    const [id, sub, num, extra] = routeParts(req);
    if (id === undefined) {
      if (req.method === "GET") {
        // Tidy up uploads that were started but never finished. Never let this break the list.
        await repo.purgeAbandonedTracks(ABANDONED_AFTER_MS).catch(() => {});
        return json(await repo.listTracks());
      }
      if (req.method === "POST") {
        const body = await readBody<{ title: string; size: number }>(req);
        return json(await repo.createTrack({ title: body?.title, size: body?.size }), 201);
      }
      return methodNotAllowed();
    }
    if (sub === undefined) {
      if (req.method === "GET") {
        const track = await repo.getTrack(id);
        return track ? json(track) : notFound();
      }
      if (req.method === "PUT") {
        const body = await readBody<{ title: string }>(req);
        return json(await repo.renameTrack(id, body?.title));
      }
      if (req.method === "DELETE") {
        await repo.deleteTrack(id);
        return noContent();
      }
      return methodNotAllowed();
    }
    if (sub === "audio" && num === undefined) {
      if (req.method === "GET") return streamAudio(repo, id, req.headers.get("Range"));
      return methodNotAllowed();
    }
    if (sub === "song" && num === undefined) {
      if (req.method === "POST") return json(await repo.linkTrackSong(id));
      return methodNotAllowed();
    }
    if (sub !== "parts" || num === undefined || extra !== undefined) return notFound();
    const n = Number(num);
    if (!Number.isInteger(n)) throw new ValidationError("part number must be an integer");
    if (req.method === "PUT") {
      await repo.putTrackPart(id, n, await req.arrayBuffer());
      return noContent();
    }
    if (req.method === "GET") {
      const bytes = await repo.getTrackPart(id, n);
      if (!bytes) return notFound();
      return new Response(bytes, { status: 200, headers: AUDIO_HEADERS });
    }
    return methodNotAllowed();
  });
}

/**
 * The whole recording as one file, a byte range at a time, so a player can start before it has
 * all of it (and seek). Each answer stops at the end of a stored part: one part read per call.
 */
async function streamAudio(repo: Repo, id: string, rangeHeader: string | null): Promise<Response> {
  const track = await repo.getFinishedTrack(id);
  if (!track) return notFound();
  const span = parseRange(rangeHeader, track.size);
  if (span === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${track.size}` } });
  }
  const read = await repo.readTrackSpan(track, span);
  if (!read) return notFound();
  // Always 206, even with no Range header: the whole file can be larger than one function answer.
  // The ETag lets the browser reuse ranges it already has. The audio never changes, so the id is
  // enough, and an If-Range from the browser always matches: no need to read it.
  return new Response(read.bytes, {
    status: 206,
    headers: {
      ...AUDIO_HEADERS,
      ETag: `"${track.id}"`,
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${read.sent.start}-${read.sent.end}/${track.size}`,
      "Content-Length": String(read.bytes.byteLength),
    },
  });
}

export default inHq(makeTracksHandler);

export const config: Config = { path: ["/api/hq/:hqId/tracks", "/api/hq/:hqId/tracks/:id", "/api/hq/:hqId/tracks/:id/parts/:n", "/api/hq/:hqId/tracks/:id/song", "/api/hq/:hqId/tracks/:id/audio"] };
