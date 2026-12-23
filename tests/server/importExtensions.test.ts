import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Vercel compiles each file on its own and Node then loads the result, and Node needs the ending on a relative import.
// Without it everything still builds, here and there, and the live site then crashes on every request.
const FOLDERS = ["api", "netlify/functions", "src/shared"];
const RELATIVE = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.\.?\/[^"']+)["']/g;

it("relative imports in code the functions load end in .js", () => {
  const files = FOLDERS.filter((folder) => existsSync(folder)).flatMap((folder) =>
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".ts"))
      .map((name) => join(folder, name).replaceAll("\\", "/")),
  );
  const missing = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(RELATIVE)]
      .map((match) => match[1])
      .filter((specifier) => !specifier.endsWith(".js"))
      .map((specifier) => `${file}: ${specifier}`),
  );
  expect(files.length).toBeGreaterThan(20); // the scan really found the code
  expect(missing).toEqual([]);
});
