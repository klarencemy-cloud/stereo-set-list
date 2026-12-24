/**
 * A stand-in for a Supabase project, in memory: a `fetch` that answers the calls supabase-js makes for supabaseKV (the
 * `kv` table through PostgREST, and the `band` bucket). No network, so the real client can be tested on every run.
 * The live service is checked by supabaseKV.integration.test.ts, on request.
 */
interface Row {
  namespace: string;
  key: string;
  value: string | null;
  is_bytes: boolean;
  version: number;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A SQL LIKE pattern as a test: % is anything, _ one character, and a backslash makes the next one plain. */
function like(pattern: string): RegExp {
  const source = pattern.replace(/\\(.)|([%*])|(_)|([^\\%*_])/gs, (_, escaped, any, one, plain) =>
    any ? "[\\s\\S]*" : one ? "[\\s\\S]" : (escaped ?? plain).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  return new RegExp(`^${source}$`);
}

export function fakeSupabase() {
  const rows = new Map<string, Row>();
  const objects = new Map<string, ArrayBuffer>();
  const requests: { method: string; path: string }[] = [];
  /** Set to make matching requests fail (with a 500: supabase-js retries a 503 for several seconds first). */
  let failing: (method: string, path: string) => boolean = () => false;
  let version = 0;
  const id = (r: { namespace: string; key: string }) => `${r.namespace}/${r.key}`;

  function matching(params: URLSearchParams): Row[] {
    const tests: ((r: Row) => boolean)[] = [];
    for (const [column, filter] of params) {
      if (["select", "order", "offset", "limit", "on_conflict", "columns"].includes(column)) continue;
      const [op, value] = [filter.slice(0, filter.indexOf(".")), filter.slice(filter.indexOf(".") + 1)];
      const of = (r: Row) => String(r[column as keyof Row]);
      if (op === "eq") tests.push((r) => of(r) === value);
      else if (op === "like") tests.push((r) => like(value).test(of(r)));
      else throw new Error(`fakeSupabase: filter ${column}=${filter}`);
    }
    return [...rows.values()].filter((r) => tests.every((t) => t(r))).sort((a, b) => (a.key < b.key ? -1 : 1));
  }

  function table(method: string, params: URLSearchParams, body: string, prefer: string): Response {
    const found = matching(params);
    const columns = params.get("select")?.split(",");
    const shown = (list: Row[]) => json(list.map((r) => Object.fromEntries((columns ?? []).map((c) => [c, r[c as keyof Row]]))));
    if (method === "GET") {
      const from = Number(params.get("offset") ?? 0);
      return shown(found.slice(from, from + Math.min(1000, Number(params.get("limit") ?? 1000))));
    }
    if (method === "POST") {
      const row = JSON.parse(body) as Row;
      if (prefer.includes("resolution=ignore-duplicates")) {
        if (rows.has(id(row))) return shown([]);
        rows.set(id(row), { ...row, version: ++version });
        return shown([row]);
      }
      rows.set(id(row), { ...row, version: ++version });
      return new Response(null, { status: 201 });
    }
    if (method === "PATCH") {
      for (const r of found) Object.assign(r, JSON.parse(body), { version: ++version });
      return shown(found);
    }
    for (const r of found) rows.delete(id(r));
    return shown(found);
  }

  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input as RequestInfo, init);
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname);
    requests.push({ method: req.method, path });
    if (failing(req.method, path)) return json({ message: "the service is down" }, 500);
    if (path === "/rest/v1/kv") return table(req.method, url.searchParams, await req.text(), req.headers.get("Prefer") ?? "");
    const object = /^\/storage\/v1\/object\/band(?:\/(.+))?$/.exec(path);
    if (!object) throw new Error(`fakeSupabase: ${req.method} ${path}`);
    if (req.method === "DELETE") {
      const { prefixes } = (await req.json()) as { prefixes: string[] };
      return json(prefixes.filter((p) => objects.delete(p)).map((name) => ({ name })));
    }
    if (req.method === "GET") {
      const bytes = objects.get(object[1]);
      return bytes ? new Response(bytes.slice(0)) : json({ message: "Object not found" }, 404);
    }
    objects.set(object[1], await req.arrayBuffer());
    return json({ Key: `band/${object[1]}`, Id: "1" });
  }) as typeof fetch;

  return { fetch: fetchFn, rows, objects, requests, failWhen: (when: typeof failing) => (failing = when) };
}
