import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve } from "node:path";
import { json } from "node:stream/consumers";
import { makeCategoriesHandler, makeEventsHandler } from "../../netlify/functions/calendar";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import { memoryKV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { makeSongsHandler } from "../../netlify/functions/songs";
import { makeTracksHandler } from "../../netlify/functions/tracks";
import { todayISO } from "../../src/app/formatDate";
import { addDays } from "../../src/shared/calendar";
import type { HqDetails, HqSummary, InviteView, Me, Role } from "../../src/shared/hq";

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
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

/** Made-up songs, gigs, events and recordings, in memory only: long enough to fill a page, with titles too long for their place. */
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
      // Only the second has something in its Listen sheet.
      spotifyTrackId: n === 2 ? "4uLU6hMCjMI75M1A2tKUQC" : "",
      referenceVideos: n === 2 ? [{ videoId: "dQw4w9WgXcQ", start: 0, title: "A Made Up Lesson With A Long Title" }] : [],
    });
    songIds.push(song.id);
  }
  const gig = await repo.createGig({ name: "Made Up Gig", date: "2099-01-01", setlist: songIds.map((songId) => ({ type: "song", songId })) });
  const mp3 = silentMp3();
  for (let n = 1; n <= 8; n++) {
    const track = await repo.createTrack({ title: `Made Up Recording ${n}`, size: mp3.byteLength });
    await repo.putTrackPart(track.id, 0, mp3);
  }
  // Today is as full as a day gets, and the list is long enough to scroll.
  const today = todayISO();
  await repo.createGig({ name: "Made Up Gig Of Yesterday", date: addDays(today, -1), setlist: [], start: "20:00", location: "A Made Up Hall" });
  const [rehearsal, recording] = await repo.listCategories();
  const event = { title: "Made Up Rehearsal With A Very Long Title", categoryId: rehearsal.id, date: today, start: "19:00", end: "00:30", location: "A Made Up Studio In A Very Long Street 123", notes: "Bring:\nyour own cables" };
  const [{ id: eventId }] = await repo.createEvents({ ...event, weeks: 12 });
  await repo.createEvents({ ...event, title: UNBROKEN_NAME, categoryId: recording.id, start: "09:00", end: "" });
  await repo.createEvents({ ...event, title: "Made Up Photos", start: "12:00", end: "13:00", location: "", notes: "" });
  await repo.createCategory({ name: UNBROKEN_NAME.slice(0, 30), colour: "pink" });
  return { repo, gigId: gig.id, songIds, eventId };
}

/** The HQ the made-up band is in. A page has to have it open to see the band. */
export const HQ_ID = "h1";

/** Who is logged in on the made-up phone. The HQ's name is too long for a phone's width. */
export const PERSON: Me = {
  id: "p1",
  displayName: "Nobody",
  suggestedName: "",
  email: "nobody@example.com",
  hqs: [{ id: HQ_ID, name: "Made Up Band With A Very Long Name Indeed HQ", cover: "", role: "member" }],
};

/** That person with this about their HQ. */
export const personWithHq = (hq: Partial<HqSummary>): Me => ({ ...PERSON, hqs: [{ ...PERSON.hqs[0], ...hq }] });

/** That person once their HQ is deleted. */
export const deletedPerson = (canRestore: boolean) => personWithHq({ deleted: { until: "2099-01-23T12:00:00.000Z", canRestore } });

/** An invite to another band, whose HQ's name is as long. */
export const INVITE_CODE = "K7QM-42XP";
const INVITE: InviteView = { hqId: "h2", hqName: "Another Made Up Band With A Very Long Name HQ", invitedBy: "Somebody", members: 4, hasCover: true };

/** That HQ, for someone who is in it. */
export const INVITED_HQ: HqSummary = { id: INVITE.hqId, name: INVITE.hqName, cover: "", role: "member" };

/** A name as long as one can be, with no space to break it at. */
export const UNBROKEN_NAME = "MadeUpBandWithoutAnySpaceInItsVeryLongNameWhichGoesOnAndOnAn";

/** What the HQ page shows of an HQ: who is in it, the person logged in among them, and an invite that still works. */
function details(hq: HqSummary, me: Me): HqDetails {
  const member = (id: string, name: string, role: Role) => ({ id, name, role, isYou: false });
  const others = [member("m2", "Jo", "member"), member("m3", UNBROKEN_NAME.slice(0, 40), "admin"), member("m4", "Zed", "member")];
  const owner = hq.role === "owner" ? [] : [member("m1", "Somebody", "owner")];
  return {
    ...hq,
    members: [...owner, { id: me.id, name: me.displayName, role: hq.role, isYou: true }, ...others],
    invite: { code: INVITE_CODE, expiresAt: new Date(Date.now() + 23 * 3600_000).toISOString() },
  };
}

/** A made-up photo: "wide" or "square", by its id. */
function photo(id: string): Response {
  const [width, height] = id === "wide" ? [800, 450] : [600, 600];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#7a3b69"/><circle cx="50%" cy="50%" r="${height / 2}" fill="#f2b134"/></svg>`;
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml" } });
}

/** The built app (dist) and its API over the made-up band, on a free port of this computer. */
export async function startApp() {
  const dist = resolve("dist");
  const { repo, gigId, songIds, eventId } = await madeUpBand();
  const api: Record<string, (req: Request) => Promise<Response>> = {
    songs: makeSongsHandler(repo),
    gigs: makeGigsHandler(repo),
    tracks: makeTracksHandler(repo),
    events: makeEventsHandler(repo),
    categories: makeCategoriesHandler(repo),
  };
  let person: Me | null = PERSON;
  let hqChange: Partial<HqDetails> = {};
  let created = 0;
  const letIn = (hq: HqSummary) => {
    if (person) person = { ...person, hqs: [...person.hqs.filter((h) => h.id !== hq.id), hq] };
    return Response.json({ ...hq, members: [], invite: null });
  };
  /** What the HQ page gets for one of the person's HQs. */
  const shown = (hq: HqSummary, me: Me): HqDetails => ({ ...details(hq, me), ...hqChange });
  /** A new name or photo for an HQ, or another role for someone in it. */
  const changeHq = (hq: HqSummary, me: Me, sent: Partial<HqDetails>, memberId?: string) => {
    const members = shown(hq, me).members.map((m) => (m.id === memberId ? { ...m, ...sent } : m));
    hqChange = { ...hqChange, ...(memberId ? { members } : sent) };
    return Response.json(shown(hq, me));
  };
  /** What a change to one of the person's HQs leaves of it, or null once they are out of it. */
  const change = (id: string, to: (hq: HqSummary) => HqSummary | null) => {
    if (person) person = { ...person, hqs: person.hqs.flatMap((h) => (h.id === id ? to(h) ?? [] : h)) };
    return new Response(null, { status: 204 });
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://127.0.0.1");
    const [, root, hq, id, resource, partId] = url.pathname.split("/");
    if (root === "api") {
      const theirs = hq === "hq" ? person?.hqs.find((h) => h.id === id) : undefined;
      const [coverId] = url.pathname.split("/covers/").slice(1);
      // Nothing the checks do changes the band's data: only which HQs there are, and who is in them.
      const answer = req.method === "GET" && url.pathname === "/api/me"
        ? person ? Response.json(person) : Response.json({ message: "Log in first.", code: "login" }, { status: 401 })
        : req.method === "DELETE" && url.pathname === "/api/me"
        ? ((person = null), new Response(null, { status: 204 }))
        : req.method === "POST" && url.pathname === "/api/auth/logout"
        ? ((person = null), new Response(null, { status: 204 }))
        // Nobody has a password here.
        : req.method === "POST" && url.pathname === "/api/auth/login"
        ? Response.json({ message: "That email and password don't match. Try again.", code: "wrong" }, { status: 400 })
        // Signing up, and asking for a link: no email goes anywhere.
        : req.method === "POST" && url.pathname.startsWith("/api/auth/")
        ? new Response(null, { status: 204 })
        : req.method === "GET" && url.pathname === "/api/auth/google"
        ? new Response('<title>Google</title><a href="/">Go on</a>', { headers: { "Content-Type": "text/html" } })
        : req.method === "POST" && url.pathname === "/api/hq"
        ? letIn({ id: `new${++created}`, name: "Made Up New HQ", cover: "", role: "owner" })
        : req.method === "GET" && theirs && person && !resource
        ? Response.json(shown(theirs, person))
        : req.method === "PUT" && theirs && person && (!resource || resource === "members")
        ? changeHq(theirs, person, (await json(req)) as Partial<HqDetails>, partId)
        : req.method === "DELETE" && theirs && !resource
        ? change(id, (h) => ({ ...h, deleted: { until: "2099-01-01T00:00:00.000Z", canRestore: true } }))
        : req.method === "POST" && theirs && resource === "leave"
        ? change(id, () => null)
        : req.method === "POST" && url.pathname === `/api/invites/${INVITE_CODE}/join`
        ? letIn(INVITED_HQ)
        : req.method === "GET" && url.pathname === `/api/invites/${INVITE_CODE}`
        ? Response.json(INVITE)
        : req.method === "GET" && url.pathname === `/api/invites/${INVITE_CODE}/photo`
        ? photo("wide")
        : req.method === "GET" && hq === "hq" && coverId
        ? photo(coverId)
        : req.method === "GET" && hq === "hq" && api[resource]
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
    eventId,
    /** What the site says about who is logged in, from now on: null for nobody. */
    answerMe: (me: Me | null) => void (person = me),
    /** What is different about the HQ the HQ page shows, from now on. */
    answerHq: (change: Partial<HqDetails>) => void (hqChange = change),
    created: () => created,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
