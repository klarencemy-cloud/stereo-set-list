import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Pages without the note, or with some of their states without it: how many, and why. A new page needs the note, or a line here. */
const WITHOUT: Record<string, { states: number; why: string }> = {
  EmailLinkPage: { states: 3, why: "a new password: says itself that it needs a connection" },
  JoinPage: { states: 6, why: "joining: says itself that it needs a connection" },
  LostHqPage: { states: 1, why: "an HQ someone was taken out of: nothing to change, only where to go next" },
  MovedPage: { states: 1, why: "only a link" },
  NoHqPage: { states: 1, why: "only where to go next" },
  NotFoundPage: { states: 1, why: "only a way back" },
  PrivacyPage: { states: 1, why: "only words" },
  ToolsPage: { states: 1, why: "works without internet" },
  WelcomePage: { states: 1, why: "logging in: says itself that it needs a connection" },
};

const pages = readdirSync("src/app/pages").map((file) => ({ page: file.replace(".tsx", ""), code: readFileSync(`src/app/pages/${file}`, "utf8") }));
const count = (code: string, part: RegExp) => code.match(part)?.length ?? 0;

/** The states of a page (each is drawn in a <main>, BoxPage, ScenePage or SceneLayout of its own) that lack the note. */
const statesWithout = (code: string) => count(code, /<(main|BoxPage|ScenePage|SceneLayout)\b/g) - count(code, /<OfflineNote\b/g);
/** What decides whether the note is there. It looks for itself whether there is internet, and `loaded` changes its words. */
const conditions = (code: string) => [...code.matchAll(/([^\s{(][^{}\n]*?)\s*(?:&&|\?\?|\|\||\?|:)\s*\(?\s*<OfflineNote\b/g)].map(([, condition]) => condition);

describe("the note about no internet", () => {
  it.each(pages)("is in every state of $page, or it says why not", ({ page, code }) => {
    expect(statesWithout(code)).toBe(WITHOUT[page]?.states ?? 0);
  });

  it("is never kept back by an error, or anything else", () => {
    const found = pages.flatMap(({ page, code }) => conditions(code).map((condition) => `${page}: ${condition}`));
    // Someone who can't bring the HQ back can't change anything there.
    expect(found).toEqual(["LostHqPage: canRestore"]);
  });

  it("has no reason left for a page that is gone", () => {
    expect(Object.keys(WITHOUT).filter((name) => !pages.some(({ page }) => page === name))).toEqual([]);
  });

  // So the checks above can't pass because they see nothing.
  it.each([
    { what: "a state without it", code: "<main><OfflineNote /></main> <main></main>", states: 1, kept: [] },
    { what: "an error in its way", code: "<main>\n  {!error && <OfflineNote />}\n</main>", states: 0, kept: ["!error"] },
    { what: "one of two things", code: "<main>{error ? <Note /> : <OfflineNote />}</main>", states: 0, kept: ["error ? <Note />"] },
    { what: "nothing wrong", code: "<main>\n  <OfflineNote loaded={!error} />\n</main>", states: 0, kept: [] },
  ])("notices $what", ({ code, states, kept }) => {
    expect([statesWithout(code), conditions(code)]).toEqual([states, kept]);
  });
});
