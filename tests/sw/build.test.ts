// @vitest-environment node
import { readFileSync } from "node:fs";
import { build } from "vite";
import type { Rollup } from "vite";
import { beforeAll, describe, expect, it } from "vitest";
import { assetUrlsFromHtml } from "../../src/sw/strategy";

/** What the production build makes, without writing it. Offline mode leans on how its files refer to each other. */
describe("the production build", () => {
  let chunks: Rollup.OutputChunk[] = [];
  let assets: Rollup.OutputAsset[] = [];
  beforeAll(async () => {
    const out = (await build({ logLevel: "silent", build: { write: false } })) as Rollup.RollupOutput;
    chunks = out.output.filter((f) => f.type === "chunk");
    assets = out.output.filter((f) => f.type === "asset");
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

  describe("the font", () => {
    const text = (ending: string) => assets.filter((a) => a.fileName.endsWith(ending)).map((a) => String(a.source)).join("\n");
    /** The font files the styles ask for. */
    const fonts = () => [...text(".css").matchAll(/url\(["']?([^"')]+\.woff2)/g)].map((m) => m[1]);

    it("is named by the start page, so the service worker keeps every file of it for offline", () => {
      expect(fonts()).not.toEqual([]);
      expect(assetUrlsFromHtml(text("index.html"))).toEqual(expect.arrayContaining(fonts()));
    });

    it("comes with the build, its licence beside it, and never from another site", () => {
      const made = assets.map((a) => `/${a.fileName}`);
      expect(made).toEqual(expect.arrayContaining(fonts()));
      // public/ is copied into every build as it is.
      expect(readFileSync("public/fonts/rubik-OFL.txt", "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
      expect(text(".css") + text("index.html")).not.toMatch(/(?:url\(["']?|href="|@import ["'])(?:https?:)?\/\//);
    });
  });
});
