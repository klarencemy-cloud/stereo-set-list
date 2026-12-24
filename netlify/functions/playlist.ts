import type { Config } from "@netlify/functions";
import { PlaylistError, importPlaylist } from "./lib/spotify.js";
import { loggedIn } from "./lib/access.js";
import { linkImportEndpoint } from "./lib/http.js";

const UNREADABLE = "Couldn't read that playlist. Paste the track list instead.";
const MESSAGES = {
  not_spotify: "That link isn't a Spotify playlist",
  blocked: UNREADABLE,
  parse: UNREADABLE,
  empty: UNREADABLE,
} as const;

export const playlistHandler = linkImportEndpoint(importPlaylist, PlaylistError, MESSAGES);

export default loggedIn(playlistHandler);

export const config: Config = { path: "/api/playlist" };
