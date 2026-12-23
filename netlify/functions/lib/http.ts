import { ConflictError, NotFoundError, ValidationError } from "./repo.js";

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const noContent = () => new Response(null, { status: 204 });
export const notFound = () => json({ message: "Not found" }, 404);
export const methodNotAllowed = () => json({ message: "Method not allowed" }, 405);

/** Path segments after `/api/<resource>`, e.g. /api/tracks/abc/parts/2 -> ["abc","parts","2"]. */
export function routeParts(req: Request): string[] {
  const segs = new URL(req.url).pathname.split("/").filter(Boolean);
  return segs.slice(2).map(decodeURIComponent);
}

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

/** The response for an error thrown by a handler. */
function errorResponse(e: unknown): Response {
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
    return res;
  };
}
