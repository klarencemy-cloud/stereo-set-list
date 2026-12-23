import { readFileSync, readdirSync } from "node:fs";

// STORAGE_BACKEND decides where the band's data is, and only storeKV() reads it. A function that opened one backend itself
// would build and pass its own tests, then read and write in the wrong place on the live site.
const FOLDER = "netlify/functions";
const REPO_CALL = /\bmakeRepo\(\s*(?!storeKV\(\)\s*\))/;
const ONE_BACKEND = /\b(?:blobsKV|supabaseKV|memoryKV|getStore)\b/;

const functions = readdirSync(FOLDER)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(`${FOLDER}/${name}`, "utf8") }));

it("every function that stores data gets its storage from storeKV", () => {
  const storing = functions.filter(({ source }) => source.includes("makeRepo(")).map(({ name }) => name);
  expect(storing).toEqual(expect.arrayContaining(["covers.ts", "gigs.ts", "songs.ts", "tracks.ts"])); // the scan really found them
  const wrong = functions.filter(({ source }) => REPO_CALL.test(source) || ONE_BACKEND.test(source)).map(({ name }) => name);
  expect(wrong).toEqual([]);
});
