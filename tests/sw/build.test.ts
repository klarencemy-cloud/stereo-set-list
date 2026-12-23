// @vitest-environment node
import { build } from "vite";
import type { Rollup } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

/** What the production build makes, without writing it. Offline mode leans on how its files refer to each other. */
describe("the production build", () => {
  let chunks: Rollup.OutputChunk[] = [];
  beforeAll(async () => {
    const out = (await build({ logLevel: "silent", build: { write: false } })) as Rollup.RollupOutput;
    chunks = out.output.filter((f) => f.type === "chunk");
  }, 120_000);

  it("makes the service worker one file that imports nothing (a classic worker can't)", () => {
    const sw = chunks.find((c) => c.fileName === "sw.js")!;
    expect([...sw.imports, ...sw.dynamicImports]).toEqual([]);
  });

  it("keeps the stage PDF's libraries apart from the app's script, so a deploy doesn't rename the copies saved for offline", () => {
    const main = chunks.find((c) => c.isEntry && c.name === "main")!;
    const libraries = chunks.filter((c) => c !== main && c.fileName !== "sw.js");
    expect(libraries.some((c) => c.fileName.includes("jspdf"))).toBe(true);
    for (const c of libraries) expect([...c.imports, ...c.dynamicImports]).not.toContain(main.fileName);
  });
});
