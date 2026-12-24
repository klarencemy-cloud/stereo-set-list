import { readFileSync, readdirSync } from "node:fs";
import { routeParts } from "../../netlify/functions/lib/http";

// Every function stands behind the checks in lib/access.ts: inHq for a band's own data, loggedIn for the rest. They also
// open the storage, which STORAGE_BACKEND picks through storeKV(). A function that exported its handler bare would answer
// anyone, and one that opened a backend itself would read and write in the wrong place on the live site.
const FOLDER = "netlify/functions";
/** These check for themselves: part of what they do is for people who aren't logged in, or not in an HQ yet. */
const OWN_CHECKS = ["auth.ts", "me.ts", "hq.ts", "invites.ts"];
const CHECKED = /^export default (?:inHq|loggedIn)\(/m;
const ONE_BACKEND = /\b(?:blobsKV|supabaseKV|memoryKV|getStore)\b/;

const functions = readdirSync(FOLDER)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(`${FOLDER}/${name}`, "utf8") }));

it("every function is behind the login or membership check", () => {
  const checked = functions.filter(({ name }) => !OWN_CHECKS.includes(name));
  expect(checked.map(({ name }) => name)).toEqual(expect.arrayContaining(["covers.ts", "gigs.ts", "songs.ts", "tracks.ts"])); // the scan really found them
  expect(checked.filter(({ source }) => !CHECKED.test(source)).map(({ name }) => name)).toEqual([]);
});

it("a band's own data is found at its HQ's address", () => {
  const resources = functions
    .filter(({ source }) => source.includes("export default inHq("))
    .flatMap(({ source }) => [...source.matchAll(/"\/api\/hq\/:hqId\/(\w+)/g)].map(([, resource]) => resource));
  expect(resources).toEqual(expect.arrayContaining(["songs", "events", "categories"])); // the scan really found them
  for (const resource of resources) {
    const parts = routeParts(new Request(`https://band.test/api/hq/h1/${resource}/abc`));
    expect([resource, parts]).toEqual([resource, ["abc"]]);
  }
});

it("a band's own data is behind the membership check", () => {
  const storing = functions.filter(({ source }) => /\brepo: Repo\b/.test(source));
  expect(storing.map(({ name }) => name)).toEqual(expect.arrayContaining(["covers.ts", "gigs.ts", "songs.ts", "tracks.ts"]));
  expect(storing.filter(({ source }) => !source.includes("export default inHq(")).map(({ name }) => name)).toEqual([]);
});

it("the login function turns errors into answers, and refuses other sites like the rest", () => {
  const source = functions.find(({ name }) => name === "auth.ts")?.source ?? "";
  expect(source).toMatch(/^export function makeAuthHandler\([^)]*\)[^{]*\{\s*return guard\(/m);
  expect(source).toMatch(/^\s*refuseOtherSites\(req\);/m);
  expect(source).toMatch(/^export default makeAuthHandler\(liveSite\);/m);
});

it.each(["me.ts", "hq.ts", "invites.ts"])("%s turns errors into answers and checks the login itself", (name) => {
  const source = functions.find((f) => f.name === name)?.source ?? "";
  expect(source).toMatch(/^export function make\w+Handler\([^)]*\)[^{]*\{\s*return guard\(/m);
  expect(source).toMatch(/\bawait requireLogin\(here, req\)/);
  expect(source).toMatch(/make\w+Handler\(liveSite\b/);
});

it("no function opens one backend itself", () => {
  expect(functions.filter(({ source }) => ONE_BACKEND.test(source)).map(({ name }) => name)).toEqual([]);
});
