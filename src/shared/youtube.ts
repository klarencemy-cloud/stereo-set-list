/**
 * A song's reference videos on YouTube, each stored as its video id and a start time. Used by the
 * client (the edit form and the song page's player) and the server (validation), so both accept the
 * same links.
 */

/** YouTube video ids are 11 characters of base-64 (letters, digits, - and _). */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export function isYoutubeVideoId(v: unknown): v is string {
  return typeof v === "string" && VIDEO_ID.test(v);
}

export interface YoutubeLink {
  videoId: string;
  /** Seconds into the video to start at; 0 for the beginning. */
  start: number;
}

const WATCH_HOSTS = new Set(["www.youtube.com", "youtube.com", "m.youtube.com", "music.youtube.com"]);

/**
 * The video id and start time from a YouTube video link (watch, youtu.be, shorts and embed links,
 * on www, m and music.youtube.com). Null for anything else, including playlist and channel links.
 */
export function youtubeVideoFrom(input: string): YoutubeLink | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  let id: string | null | undefined;
  if (u.hostname === "youtu.be") {
    id = u.pathname.match(/^\/([^/]+)\/?$/)?.[1];
  } else if (WATCH_HOSTS.has(u.hostname) || u.hostname === "www.youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else id = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/)?.[1];
  }
  if (!isYoutubeVideoId(id)) return null;
  return { videoId: id, start: startFrom(u.searchParams.get("t") ?? u.searchParams.get("start")) };
}

/** "95", "95s", "1m35s" or "1h2m3s" in seconds; 0 when it can't be read. */
function startFrom(t: string | null): number {
  const m = t?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!m) return 0;
  const seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return Math.min(seconds, MAX_START);
}

/** Longest start time kept: 24 hours, far past any song. */
export const MAX_START = 24 * 3600;

/**
 * YouTube's embedded player for the video, from its start time. The no-cookie host keeps YouTube from
 * tracking the band until they press play; playsinline keeps an iPhone from going full screen.
 */
export const youtubeEmbedUrl = ({ videoId, start }: YoutubeLink) =>
  `https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1&rel=0${start ? `&start=${start}` : ""}`;

/**
 * What YouTube says about a video, asked when its link is pasted into the edit form:
 * - "ok": it plays in the page, and this is its title on YouTube.
 * - "blocked": its owner turned off playing it on other sites (or it's private); it opens on YouTube.
 * - "missing": YouTube has no video with that id.
 * - "unknown": YouTube couldn't be asked; the video is kept and the title is left to type.
 */
export type VideoLookup = { status: "ok"; title: string } | { status: "blocked" | "missing" | "unknown" };

/** The video's page: on a phone it opens the YouTube app. */
export const youtubeWatchUrl = ({ videoId, start }: YoutubeLink) =>
  `https://www.youtube.com/watch?v=${videoId}${start ? `&t=${start}s` : ""}`;
