import { isYoutubeVideoId, youtubeWatchUrl, type VideoLookup } from "../../../src/shared/youtube.js";

/**
 * Asks YouTube's oEmbed endpoint about a video. It needs no API key or quota, but browsers can't call
 * it (no CORS), so the edit form asks through this function. YouTube answers 401 for a video whose
 * owner turned off embedding (and for private ones), and 400 or 404 for an id it doesn't know.
 */

/** Give up on YouTube well before the function's own time limit. */
const FETCH_TIMEOUT_MS = 5000;

export async function lookupVideo(videoId: string, fetchFn: typeof fetch = fetch): Promise<VideoLookup> {
  // The URL below is built from the id, so it must never be anything but an id.
  if (!isYoutubeVideoId(videoId)) throw new Error("not a YouTube video id");
  const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl({ videoId, start: 0 }))}`;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (res.status === 401 || res.status === 403) return { status: "blocked" };
    if (res.status === 400 || res.status === 404) return { status: "missing" };
    if (!res.ok) return { status: "unknown" };
    const body = (await res.json()) as { title?: unknown };
    return typeof body?.title === "string" ? { status: "ok", title: body.title.trim() } : { status: "unknown" };
  } catch {
    return { status: "unknown" };
  }
}
