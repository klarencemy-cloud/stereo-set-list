import { readFileSync } from "node:fs";
import { matchPath } from "react-router-dom";
import type { Path } from "./coveredPhone";

const APP = () => readFileSync("src/app/App.tsx", "utf8");
const NAMED_DIFFERENTLY = "App.tsx names its pages in another way now";

/** The pages that have something in their code, with the addresses App.tsx gives them. */
function pagesWith(part: RegExp): Map<string, string[]> {
  const pages = new Map<string, string[]>();
  for (const [, address, page] of APP().matchAll(/<Route path="([^"*]+)" element=\{<(\w+)/g))
    if (part.test(readFileSync(`src/app/pages/${page}.tsx`, "utf8"))) pages.set(page, [...(pages.get(page) ?? []), address]);
  if (pages.size < 5) throw new Error(NAMED_DIFFERENTLY);
  return pages;
}

const covers = (cases: { path: Path }[], address: string) =>
  cases.some(({ path }) => matchPath(address, (typeof path === "string" ? path : path()).replace(/\?.*/, "")));

/** Pages with `part` that none of the cases opens. Only once the app has started. */
export const pagesLeftOut = (part: RegExp, cases: { path: Path }[]) =>
  [...pagesWith(part)].filter(([, addresses]) => !addresses.some((address) => covers(cases, address))).map(([page]) => page);

/** The same, for each address of those pages. */
export const addressesLeftOut = (part: RegExp, cases: { path: Path }[]) => [...pagesWith(part).values()].flat().filter((address) => !covers(cases, address));

/**
 * Pages with `part` that an address shows when it has no page of its own (App.tsx's `otherwise`), and that none of the
 * cases says it opens.
 */
export function insteadLeftOut(part: RegExp, cases: { instead?: string }[]): string[] {
  const app = APP();
  const [otherwise = ""] = app.match(/function otherwise\([^]*?\n\}/) ?? [];
  const pages = [...otherwise.matchAll(/<(\w+)/g)].map(([, page]) => page);
  if (pages.length < 5) throw new Error(NAMED_DIFFERENTLY);
  const code = (page: string) => {
    const [, file] = app.match(new RegExp(`import .*\\b${page}\\b.* from "./(pages/\\w+)"`)) ?? [];
    if (!file) throw new Error(NAMED_DIFFERENTLY);
    return readFileSync(`src/app/${file}.tsx`, "utf8");
  };
  return pages.filter((page) => part.test(code(page)) && !cases.some(({ instead }) => instead === page));
}
