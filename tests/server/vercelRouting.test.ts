import { existsSync, readFileSync, readdirSync } from "node:fs";

// The site runs on Vercel and on Netlify from the same handlers. Netlify takes each function's addresses from its
// config.path; Vercel takes them from the file's name in api/ and from vercel.json. These keep the two the same.
interface VercelConfig {
  regions: string[];
  crons: { path: string; schedule: string }[];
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
    if (match) return destination.replace(/\$([12])/g, (_, n) => match[Number(n)]);
  }
  return undefined;
}

it("every function has a Vercel entry point, and the other way round", () => {
  expect(names).toContain("songs"); // the folder was really read
  expect(functionsIn("api")).toEqual(names);
});

it("there are no more functions than Vercel's free plan allows: one more and nothing is deployed", () => {
  expect(functionsIn("api").length).toBeLessThanOrEqual(12);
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

it("an HQ's own data goes to the function for it, everything else about an HQ to hq", () => {
  const HQ = "/api/hq/0b1c2d3e-0000-4000-8000-000000000000";
  expect(rewritten(`${HQ}/tracks/T/parts/2`)).toBe("/api/tracks");
  expect(rewritten(`${HQ}/songs`)).toBe("/api/songs");
  expect(rewritten(`${HQ}/events/E`)).toBe("/api/calendar");
  expect(rewritten(`${HQ}/categories`)).toBe("/api/calendar");
  expect(rewritten(`${HQ}/members/P`)).toBe("/api/hq");
  expect(rewritten(HQ)).toBe("/api/hq");
  expect(rewritten("/api/invites/K7QM-42XP/join")).toBe("/api/invites");
  expect(rewritten("/join/K7QM-42XP")).toBe("/index.html");
});

it("the addresses from before HQs reach nothing", () => {
  for (const old of ["/api/songs/x", "/api/gigs/x", "/api/tracks/x/audio", "/api/covers/x"]) expect([old, rewritten(old)]).toEqual([old, undefined]);
});

it("the daily clean-up is sent to hq", () => {
  expect(vercel().crons.map(({ path }) => rewritten(path))).toEqual(["/api/hq"]);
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
