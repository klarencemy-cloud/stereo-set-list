import { readdirSync, readFileSync } from "node:fs";

/**
 * Reads the files styles.css imports, in its order, for tests: jsdom lays nothing out, so rules a phone depends on (sizes,
 * room, colours) are checked in the stylesheets themselves.
 */
interface Rule {
  selectors: string[];
  /** The @media condition it sits in; "" outside any. */
  media: string;
  declarations: Record<string, string>;
}

/** The selectors of a rule, apart: a comma inside brackets, as in :not(a, b), belongs to one of them. */
function eachSelector(head: string): string[] {
  let depth = 0;
  const marked = head.replace(/[(),]/g, (c) => {
    if (c !== ",") depth += c === "(" ? 1 : -1;
    return c === "," && depth === 0 ? ";" : c;
  });
  return marked.split(";").map((s) => s.trim().replace(/\s+/g, " "));
}

function parse(css: string, media = ""): Rule[] {
  const rules: Rule[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    let depth = 1;
    let end = open + 1;
    while (depth > 0 && end < css.length) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}") depth--;
      end++;
    }
    const head = css.slice(i, open).trim();
    const body = css.slice(open + 1, end - 1);
    if (head.startsWith("@media")) rules.push(...parse(body, head.slice(6).trim()));
    else if (!head.startsWith("@")) {
      const declarations: Record<string, string> = {};
      for (const d of body.split(";")) {
        const colon = d.indexOf(":");
        if (colon > 0) declarations[d.slice(0, colon).trim()] = d.slice(colon + 1).trim();
      }
      rules.push({ selectors: eachSelector(head), media, declarations });
    }
    i = end;
  }
  return rules;
}

const folder = "src/app/styles";
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const importLine = /^@import "\.\/styles\/(.+)";\r?$/gm;
const index = withoutComments(readFileSync("src/app/styles.css", "utf8"));
const imported = [...index.matchAll(importLine)].map((m) => m[1]);
const other = index.replace(importLine, "").trim();
if (other) throw new Error(`styles.css may only import the files in ${folder}, but also holds: ${other}`);
const forgotten = readdirSync(folder).filter((file) => !imported.includes(file));
if (forgotten.length) throw new Error(`styles.css doesn't import ${forgotten.join(", ")}`);

const css = imported.map((file) => readFileSync(`${folder}/${file}`, "utf8")).join("\n");
const rules = parse(withoutComments(css));

/** What the stylesheets say for exactly this selector, later rules winning; `media` picks an @media block's rules instead. */
export function styleOf(selector: string, media = ""): Record<string, string> {
  return Object.assign({}, ...rules.filter((r) => r.media === media && r.selectors.includes(selector)).map((r) => r.declarations));
}

/** What a value comes to: "var(--x)" as what --x is among `vars`, following a variable that names another one. */
export function valueOf(value: string, vars = styleOf(":root")): string {
  const name = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
  return name ? valueOf(vars[name], vars) : value;
}

/** Every rule of the stylesheets, in order. */
export const allRules: readonly Rule[] = rules;
