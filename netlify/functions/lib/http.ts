import { ConflictError, NotFoundError, ValidationError } from "./checks.js";

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const noContent = () => new Response(null, { status: 204 });
export const notFound = () => json({ message: "Not found" }, 404);
export const methodNotAllowed = () => json({ message: "Method not allowed" }, 405);

/**
 * /api/hq/<id>/<resource>, with what follows it. Only letters, digits, "-" and "_" may follow: Netlify Blobs puts a key
 * in a web address, where an id holding "../" would lead out of the HQ's own data and into another's.
 */
const BAND_ADDRESS = /^\/api\/hq\/([^/]+)\/(songs|gigs|tracks|covers|events|categories)((?:\/[\w-]+)*)\/?$/;

/** The HQ id, the resource and the segments after it, in the address of something of a band's; null for any other address. */
export function bandAddress(req: Request): { hqId: string; resource: string; parts: string[] } | null {
  const match = BAND_ADDRESS.exec(new URL(req.url).pathname);
  return match && { hqId: match[1], resource: match[2], parts: match[3].split("/").filter(Boolean) };
}

/** Path segments after `/api/<resource>` or `/api/hq/<id>/<resource>`, e.g. /api/hq/x/tracks/abc/parts/2 -> ["abc","parts","2"]. */
export function routeParts(req: Request): string[] {
  const band = bandAddress(req);
  if (band) return band.parts;
  const segs = new URL(req.url).pathname.split("/").filter(Boolean);
  try {
    return segs.slice(2).map(decodeURIComponent);
  } catch {
    throw new NotFoundError("Not found"); // "%zz" and the like: no address of ours
  }
}

/** The answer for a stored photo; 404 when there is none. Never kept on the way unless `headers` says otherwise. */
export const photo = (found: { bytes: ArrayBuffer; type: string } | null, headers: Record<string, string> = {}) =>
  found ? new Response(found.bytes, { headers: { "Content-Type": found.type, ...headers } }) : notFound();

export async function readBody<T>(req: Request): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ValidationError("Invalid JSON body");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("Request body must be a JSON object");
  }
  return body as T;
}

/**
 * A POST endpoint that reads one link from the body's `url` and imports from it. The importer's own errors
 * (of `errorType`) become 422s carrying their `code` and the message for it; anything else goes to guard().
 */
export function linkImportEndpoint<C extends string>(
  run: (url: string) => Promise<unknown>,
  errorType: abstract new (...args: never[]) => Error & { code: C },
  messages: Record<C, string>,
) {
  return guard(async (req) => {
    // Not methodNotAllowed(): every error from these endpoints carries a `code`, so this one does too.
    if (req.method !== "POST") return json({ code: "method", message: "Method not allowed" }, 405);
    let url: unknown;
    try {
      url = ((await req.json()) as { url?: unknown })?.url;
    } catch {
      url = undefined;
    }
    try {
      return json(await run(typeof url === "string" ? url : ""));
    } catch (e) {
      if (e instanceof errorType) return json({ code: e.code, message: messages[e.code] }, 422);
      throw e;
    }
  });
}

/** A refusal with its own status. `extra` goes into the answer beside the message, such as a `code` the app acts on. */
export class HttpError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.extra = extra;
  }
}

function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ message: e.message, ...e.extra }, e.status);
  if (e instanceof ValidationError) return json({ message: e.message }, 400);
  if (e instanceof NotFoundError) return json({ message: e.message }, 404);
  if (e instanceof ConflictError) return json({ message: e.message, current: e.current }, 409);
  console.error(e);
  return json({ message: "Something went wrong" }, 500);
}

/** Wrap a handler so repo errors become HTTP responses, and every response carries the headers public/_headers gives pages. */
export function guard(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const res = await fn(req).catch(errorResponse);
    res.headers.set("X-Robots-Tag", "noindex");
    res.headers.set("X-Content-Type-Options", "nosniff");
    // What someone gets depends on who they are, so nothing on the way may keep it, unless the handler says otherwise.
    if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", "private, no-store");
    return res;
  };
}
