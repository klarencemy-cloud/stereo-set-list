/**
 * A song's original recording on Spotify, stored as its track id. Used by the client (the edit form
 * and the song page's player), the server (validation) and the playlist reader, so all three accept
 * the same links.
 */

/** Spotify track ids are 22 base-62 characters. */
const TRACK_ID = /^[A-Za-z0-9]{22}$/;

export function isSpotifyTrackId(v: unknown): v is string {
  return typeof v === "string" && TRACK_ID.test(v);
}

/**
 * The track id from a Spotify track link (open.spotify.com/track/…, including share links with
 * ?si=, intl-xx links and embed links) or a spotify:track: URI. Null for anything else, including
 * album, playlist and artist links.
 */
export function spotifyTrackIdFrom(input: string): string | null {
  return spotifyIdFrom(input, "track", isSpotifyTrackId);
}

/**
 * The id from a Spotify link to one kind of thing (open.spotify.com/{kind}/…, with ?si=, intl-xx and embed
 * forms) or a spotify:{kind}: URI, if `valid` accepts it; null for anything else. Tracks and playlists both
 * read their links here.
 */
export function spotifyIdFrom(input: string, kind: "track" | "playlist", valid: (id: string) => boolean): string | null {
  const s = input.trim();
  const uri = s.match(new RegExp(`^spotify:${kind}:([^:]+)$`));
  if (uri) return valid(uri[1]) ? uri[1] : null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "open.spotify.com") return null;
  // /{kind}/{id}, /intl-xx/{kind}/{id}, /embed/{kind}/{id}
  const m = u.pathname.match(new RegExp(`^/(?:intl-[a-z-]+/|embed/)?${kind}/([^/]+)/?$`, "i"));
  return m && valid(m[1]) ? m[1] : null;
}

/** The short links Spotify's phone apps share. They don't say which song until Spotify is asked. */
const SHORT_LINK_HOSTS = new Set(["spotify.link", "spotify.app.link"]);

/**
 * Whether the text is a short Spotify link (spotify.link/…). The form can't read the song from one,
 * so it says how to get the full link instead of the usual "one song's link" help.
 */
export function isSpotifyShortLink(input: string): boolean {
  try {
    const u = new URL(input.trim());
    return u.protocol === "https:" && SHORT_LINK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/** The track's page: on a phone it opens the Spotify app. */
export const spotifyTrackUrl = (id: string) => `https://open.spotify.com/track/${id}`;

/** Spotify's embedded player for the track. */
export const spotifyEmbedUrl = (id: string) => `https://open.spotify.com/embed/track/${id}`;

/** Spotify's own login page, which sends the listener on to the track's page once they're in. */
export const spotifyLoginUrl = (id: string) =>
  `https://accounts.spotify.com/login?continue=${encodeURIComponent(spotifyTrackUrl(id))}`;

/**
 * How this device can hear the full song rather than the preview:
 * - "app": a phone or tablet, whose browser player only ever plays the preview; the Spotify app plays it all.
 * - "login": a Chrome or Edge laptop, whose player plays the full song once spotify.com is logged in.
 * - "web": a Safari or Firefox laptop, which keeps the player from seeing the login, so spotify.com it is.
 */
export type FullSongRoute = "app" | "login" | "web";

export function fullSongRoute({ touch, userAgent }: { touch: boolean; userAgent: string }): FullSongRoute {
  if (touch) return "app";
  if (/Firefox\//.test(userAgent)) return "web";
  // Chrome and Edge also say "Safari/"; only real Safari leaves out "Chrome/".
  if (/Safari\//.test(userAgent) && !/Chrome\/|Chromium\//.test(userAgent)) return "web";
  return "login";
}
