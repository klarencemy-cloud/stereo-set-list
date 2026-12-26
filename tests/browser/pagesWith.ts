import { readFileSync } from "node:fs";
import { matchPath } from "react-router-dom";
import type { Path } from "./coveredPhone";

/** The pages that have something in their code, with the addresses App.tsx gives them. */
function pagesWith(part: RegExp): Map<string, string[]> {
  const pages = new Map<string, string[]>();
  for (const [, address, page] of readFileSync("src/app/App.tsx", "utf8").matchAll(/<Route path="([^"*]+)" element=\{<(\w+)/g))
    if (part.test(readFileSync(`src/app/pages/${page}.tsx`, "utf8"))) pages.set(page, [...(pages.get(page) ?? []), address]);
  if (pages.size < 5) throw new Error("App.tsx names its pages in another way now");
  return pages;
}

const covers = (cases: { path: Path }[], address: string) =>
  cases.some(({ path }) => matchPath(address, (typeof path === "string" ? path : path()).replace(/\?.*/, "")));

/** Pages with `part` that none of the cases opens. Only once the app has started. */
export const pagesLeftOut = (part: RegExp, cases: { path: Path }[]) =>
  [...pagesWith(part)].filter(([, addresses]) => !addresses.some((address) => covers(cases, address))).map(([page]) => page);

/** The same, for each address of those pages. */
export const addressesLeftOut = (part: RegExp, cases: { path: Path }[]) => [...pagesWith(part).values()].flat().filter((address) => !covers(cases, address));
