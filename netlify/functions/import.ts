import type { Config } from "@netlify/functions";
import { ImportError, importFromUg } from "./lib/ug.js";
import { linkImportEndpoint } from "./lib/http.js";

const MESSAGES = {
  not_ug: "That link isn't an Ultimate Guitar chords page",
  blocked: "Couldn't read that page. Paste the chords instead.",
  parse: "Couldn't read that page. Paste the chords instead.",
} as const;

export default linkImportEndpoint(importFromUg, ImportError, MESSAGES);

export const config: Config = { path: "/api/import" };
