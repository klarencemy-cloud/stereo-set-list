import type { Config } from "@netlify/functions";
import { ImportError, importFromUg } from "./lib/ug.js";
import { loggedIn } from "./lib/access.js";
import { linkImportEndpoint } from "./lib/http.js";

const MESSAGES = {
  not_ug: "That link isn't an Ultimate Guitar chords page",
  blocked: "Couldn't read that page. Paste the chords instead.",
  parse: "Couldn't read that page. Paste the chords instead.",
} as const;

export const importHandler = linkImportEndpoint(importFromUg, ImportError, MESSAGES);

export default loggedIn(importHandler);

export const config: Config = { path: "/api/import" };
