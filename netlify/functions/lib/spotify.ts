import { SPOTIFY_PAGE_TRACKS, type PlaylistResult, type PlaylistTrack } from "../../../src/shared/playlist";
import { isSpotifyTrackId } from "../../../src/shared/spotify";

/**
 * Reads a public Spotify playlist from its embed page, which needs no Spotify account or API key.
 * (Spotify's Web API now needs a Premium developer and a signed-in user, which this site doesn't have.)
 * The page may change without notice, so every failure ends in "paste the track list instead".
 */

export type PlaylistErrorCode = "not_spotify" | "blocked" | "parse" | "empty";

export class PlaylistError extends Error {
  constructor(public code: PlaylistErrorCode) {
    super(code);
    this.name = "PlaylistError";
  }
}

/** Give up on Spotify well before the function's own time limit. */
const FETCH_TIMEOUT_MS = 7000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const ID = /^[A-Za-z0-9]{1,64}$/;

/** The playlist id from an open.spotify.com playlist link or a spotify:playlist: URI, or null. */
export function playlistIdFrom(input: string): string | null {
  const s = input.trim();
  const uri = s.match(/^spotify:playlist:([A-Za-z0-9]+)$/);
  if (uri) return ID.test(uri[1]) ? uri[1] : null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "open.spotify.com") return null;
  // /playlist/{id}, /intl-xx/playlist/{id}, /embed/playlist/{id}
  const m = u.pathname.match(/^\/(?:intl-[a-z-]+\/|embed\/)?playlist\/([^/]+)\/?$/i);
  return m && ID.test(m[1]) ? m[1] : null;
}

/** Spotify's own image servers. A cover link from anywhere else is never fetched or shown. */
const IMAGE_HOSTS = new Set(["i.scdn.co", "mosaic.scdn.co", "image-cdn-ak.spotifycdn.com", "image-cdn-fa.spotifycdn.com"]);

export function isSpotifyImageUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 500) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && IMAGE_HOSTS.has(u.hostname) && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

/** The playlist's biggest cover picture (Spotify offers up to 640 px), else its plain cover art, else "". */
function coverOf(entity: Record<string, unknown>): string {
  const sized = (entity.visualIdentity as { image?: unknown } | undefined)?.image;
  const images = (Array.isArray(sized) ? sized : [])
    .filter((i): i is { url: string; maxWidth?: number } => !!i && isSpotifyImageUrl((i as { url?: unknown }).url))
    .sort((a, b) => (Number(b.maxWidth) || 0) - (Number(a.maxWidth) || 0));
  if (images.length > 0) return images[0].url;
  const sources = (entity.coverArt as { sources?: unknown } | undefined)?.sources;
  const art = (Array.isArray(sources) ? sources : []).find((x) => !!x && isSpotifyImageUrl((x as { url?: unknown }).url));
  return art ? (art as { url: string }).url : "";
}

/** The first object anywhere in the page data that carries a trackList: the playlist itself. */
function findEntity(v: unknown, depth = 0): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || depth > 12) return null;
  if (!Array.isArray(v) && Array.isArray((v as Record<string, unknown>).trackList)) return v as Record<string, unknown>;
  for (const child of Object.values(v)) {
    const found = findEntity(child, depth + 1);
    if (found) return found;
  }
  return null;
}

export function parseSpotifyEmbedHtml(html: string): PlaylistResult {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new PlaylistError("parse");
  let data: unknown;
  try {
    data = JSON.parse(m[1]);
  } catch {
    throw new PlaylistError("parse");
  }
  const entity = findEntity(data);
  if (!entity) throw new PlaylistError("parse");
  const list = entity.trackList as unknown[];
  const tracks: PlaylistTrack[] = [];
  for (const raw of list) {
    const t = (raw ?? {}) as Record<string, unknown>;
    const title = typeof t.title === "string" ? t.title.trim() : "";
    if (!title) continue;
    const track: PlaylistTrack = { title, artist: typeof t.subtitle === "string" ? t.subtitle.trim() : "" };
    // Kept so the song can play its original recording. A podcast episode or odd id is left out.
    const id = typeof t.uri === "string" ? t.uri.match(/^spotify:track:(.+)$/)?.[1] : undefined;
    if (isSpotifyTrackId(id)) track.spotifyTrackId = id;
    tracks.push(track);
  }
  if (tracks.length === 0) throw new PlaylistError("empty");
  const name = typeof entity.name === "string" ? entity.name : typeof entity.title === "string" ? entity.title : "";
  return { name, tracks, truncated: list.length >= SPOTIFY_PAGE_TRACKS, cover: coverOf(entity) };
}

/**
 * A playlist cover's bytes, fetched from Spotify, or null when it can't be had (the gig then saves without a
 * cover photo). `url` must already pass isSpotifyImageUrl. Anything over `maxBytes` is not downloaded.
 */
export async function fetchSpotifyCover(url: string, maxBytes: number, fetchFn: typeof fetch = fetch): Promise<ArrayBuffer | null> {
  try {
    const res = await fetchFn(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    // A redirect away from Spotify's image servers is not followed through.
    if (!res.ok || (res.url && !isSpotifyImageUrl(res.url))) return null;
    if (Number(res.headers.get("Content-Length")) > maxBytes) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

export async function importPlaylist(url: string, fetchFn: typeof fetch = fetch): Promise<PlaylistResult> {
  const id = playlistIdFrom(url);
  if (!id) throw new PlaylistError("not_spotify");
  let res: Response;
  let html: string;
  try {
    // The URL is built here from a checked id, so following Spotify's own redirects is safe.
    res = await fetchFn(`https://open.spotify.com/embed/playlist/${id}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new PlaylistError("blocked");
    html = await res.text();
  } catch {
    throw new PlaylistError("blocked");
  }
  return parseSpotifyEmbedHtml(html);
}
