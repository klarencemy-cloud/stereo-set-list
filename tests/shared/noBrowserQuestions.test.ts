import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name));

it("asks nothing in the browser's own box (use useQuestion)", () => {
  const asking = files.filter((name) => /(?<![\w.])(window\.|globalThis\.)?(confirm|alert|prompt)\(/.test(readFileSync(`src/${name}`, "utf8")));
  expect(files.length).toBeGreaterThan(100);
  expect(asking).toEqual([]);
});
