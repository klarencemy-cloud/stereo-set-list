import type { Config } from "@netlify/functions";
import { isYoutubeVideoId } from "../../src/shared/youtube.js";
import { loggedIn } from "./lib/access.js";
import { lookupVideo } from "./lib/youtube.js";
import { guard, json, methodNotAllowed, routeParts } from "./lib/http.js";
import { ValidationError } from "./lib/checks.js";

/** GET /api/video/:videoId — what YouTube says about a reference video: its title, and whether it plays in the page. */
export function makeVideoHandler(fetchFn: typeof fetch = fetch) {
  return guard(async (req) => {
    if (req.method !== "GET") return methodNotAllowed();
    const [videoId] = routeParts(req);
    if (!isYoutubeVideoId(videoId)) throw new ValidationError("That isn't a YouTube video id");
    return json(await lookupVideo(videoId, fetchFn));
  });
}

export default loggedIn(makeVideoHandler());

export const config: Config = { path: "/api/video/:videoId" };
