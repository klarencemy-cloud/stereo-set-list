import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import { memoryKV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { makeSongsHandler } from "../../netlify/functions/songs";
import { makeTracksHandler } from "../../netlify/functions/tracks";

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

/** A minute of silence, so a recording really plays: 32 kbps mp3 frames with nothing in them. */
function silentMp3(): ArrayBuffer {
  const FRAME = 104;
  const FRAMES = 2300;
  const bytes = new Uint8Array(FRAME * FRAMES);
  for (let i = 0; i < FRAMES; i++) bytes.set([0xff, 0xfb, 0x10, 0xc4], i * FRAME);
  return bytes.buffer;
}

/** Made-up songs, a gig and recordings, in memory only: long enough to fill a page, with titles too long for their place. */
async function madeUpBand() {
  const repo = makeRepo(memoryKV());
  const lines = Array.from({ length: 24 }, (_, n) => `[ch]G[/ch]        [ch]Am[/ch]        [ch]D7[/ch]\nMade up words for line number ${n + 1}`);
  const songIds: string[] = [];
  for (const n of [1, 2, 3]) {
    const song = await repo.createSong({
      title: `Made Up Song With A Long Title ${n}`,
      artist: "Nobody",
      sourceUrl: null,
      originalKey: "F#m",
      bandKey: "F#m",
      capo: 0,
      content: ["[Verse 1]", ...lines].join("\n"),
      bpm: 120,
      beatsPerBar: 4,
      spotifyTrackId: "",
      referenceVideos: [],
    });
    songIds.push(song.id);
  }
  const gig = await repo.createGig({ name: "Made Up Gig", date: "2099-01-01", setlist: songIds.map((songId) => ({ type: "song", songId })) });
  const mp3 = silentMp3();
  for (let n = 1; n <= 8; n++) {
    const track = await repo.createTrack({ title: `Made Up Recording ${n}`, size: mp3.byteLength });
    await repo.putTrackPart(track.id, 0, mp3);
  }
  return { repo, gigId: gig.id, songIds };
}

/** The built app (dist) and its API over the made-up band, on a free port of this computer. */
export async function startApp() {
  const dist = resolve("dist");
  const { repo, gigId, songIds } = await madeUpBand();
  const api: Record<string, (req: Request) => Promise<Response>> = {
    songs: makeSongsHandler(repo),
    gigs: makeGigsHandler(repo),
    tracks: makeTracksHandler(repo),
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://127.0.0.1");
    const [, root, resource] = url.pathname.split("/");
    if (root === "api") {
      // Reading only: nothing the checks do saves anything.
      const answer = req.method === "GET" && api[resource]
        ? await api[resource](new Request(url, { headers: req.headers as Record<string, string> }))
        : new Response(null, { status: 404 });
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      res.end(Buffer.from(await answer.arrayBuffer()));
      return;
    }
    const asked = join(dist, url.pathname);
    // Any other address is one of the app's pages, as public/_redirects has it on the live site.
    const file = existsSync(asked) && statSync(asked).isFile() ? asked : join(dist, "index.html");
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    gigId,
    songIds,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
