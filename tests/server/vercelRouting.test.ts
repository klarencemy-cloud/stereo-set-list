import { existsSync, readFileSync, readdirSync } from "node:fs";

// The site runs on Vercel and on Netlify from the same handlers. Netlify takes each function's addresses from its
// config.path; Vercel takes them from the file's name in api/ and from vercel.json. These keep the two the same.
interface VercelConfig {
  regions: string[];
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const vercel = (): VercelConfig => JSON.parse(readFileSync("vercel.json", "utf8"));

const functionsIn = (folder: string) =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith(".ts"))
        .map((name) => name.slice(0, -".ts".length))
        .sort()
    : [];
const names = functionsIn("netlify/functions");

/** Where the first rewrite that matches sends an address, or undefined when none does. Each source is a plain regular expression. */
function rewritten(address: string): string | undefined {
  for (const { source, destination } of vercel().rewrites) {
    const match = new RegExp(`^${source}$`).exec(address);
    if (match) return destination.replace("$1", match[1]);
  }
  return undefined;
}

it("every function has a Vercel entry point, and the other way round", () => {
  expect(names).toContain("songs"); // the folder was really read
  expect(functionsIn("api")).toEqual(names);
});

it.each(names)("the entry point for %s hands over the same handler", async (name) => {
  const entry = await import(`../../api/${name}.ts`);
  const netlify = await import(`../../netlify/functions/${name}.ts`);
  expect(entry.default.fetch).toBeTypeOf("function");
  expect(entry.default.fetch).toBe(netlify.default);
});

it.each(names)("every address of %s reaches it, never the app's page", async (name) => {
  const { config } = await import(`../../netlify/functions/${name}.ts`);
  const addresses = [config.path].flat().map((path: string) => path.replace(/:(\w+)/g, (_, param) => (param === "n" ? "2" : "abc")));
  expect(addresses.length).toBeGreaterThan(0);
  for (const address of addresses) {
    // Vercel itself serves api/<name>.ts at /api/<name>, so that address needs no rule. Anything longer does.
    expect([address, rewritten(address)]).toEqual([address, address === `/api/${name}` ? undefined : `/api/${name}`]);
  }
});

it("app pages open the app, and an unknown API address doesn't", () => {
  for (const page of ["/", "/songs/abc", "/gigs/abc", "/tools"]) expect([page, rewritten(page)]).toEqual([page, "/index.html"]);
  for (const unknown of ["/api/nope", "/api/nope/x"]) expect([unknown, rewritten(unknown)]).toEqual([unknown, undefined]);
});

it("runs beside the database", () => {
  expect(vercel().regions).toEqual(["sin1"]);
});

it("sends the same headers as Netlify", () => {
  const sent = vercel().headers.find((entry) => entry.source === "/(.*)")?.headers;
  expect(sent).toEqual([
    { key: "X-Robots-Tag", value: "noindex" },
    { key: "X-Content-Type-Options", value: "nosniff" },
  ]);
  const netlify = [...readFileSync("public/_headers", "utf8").matchAll(/^[ \t]+([\w-]+): *(.+?)\r?$/gm)].map(([, key, value]) => ({ key, value }));
  expect(netlify.length).toBeGreaterThan(0);
  for (const header of netlify) expect(sent).toContainEqual(header);
});
