import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Me } from "../../src/shared/hq";
import { ALEX, NO_SIGNAL, beaLogsIn, box, keptPerson, later, loggedOutShown, loginSite, press, send, title, type } from "./loginSite";

const ASKS = "What should your band call you?";
const NAMELESS: Me = { ...ALEX, displayName: "", suggestedName: "Alex S" };

let site: ReturnType<typeof loginSite>;
beforeEach(() => {
  site = loginSite();
  site.answers["PUT /api/me"] = [200, { ...NAMELESS, displayName: "Alex S" }];
  site.answers["/api/hq/h1/gigs"] = [200, []];
});
afterEach(() => vi.unstubAllGlobals());

function openPage() {
  site.logInAs(NAMELESS);
  return site.open("/");
}
const problem = () => document.querySelector("main [role=alert]")?.textContent;

it("saves the name and goes on to the site", async () => {
  await openPage();
  expect(title()).toBe(ASKS);
  expect(box("Display name").value).toBe("Alex S");
  await send();
  expect(site.sent[0]).toEqual({ path: "/api/me", body: { displayName: "Alex S" } });
  expect(keptPerson()).toBe("Alex S");
  expect(screen.queryByText(ASKS)).toBeNull();
});

it("shows the first letter of the name in the ring while it is typed, and the logo's bolt without one", async () => {
  await openPage();
  const ring = () => document.querySelector(".scene .ring-in")!;
  expect(ring()).toHaveTextContent(/^A$/);
  type("Display name", "lex");
  expect(ring()).toHaveTextContent(/^L$/);
  expect(ring().querySelector(".bolt")).toBeNull();
  type("Display name", "");
  expect(ring()).toHaveTextContent(/^$/);
  expect(ring().querySelector(".bolt")).not.toBeNull();
});

it("says why it couldn't be saved, and keeps what was typed", async () => {
  await openPage();
  site.answers["PUT /api/me"] = NO_SIGNAL;
  type("Display name", "Lex");
  await send();
  expect(problem()).toBe("You need a connection to save your name.");
  expect(box("Display name").value).toBe("Lex");
});

it("logs out, or says it couldn't", async () => {
  const { loads } = await openPage();
  site.answers["/api/auth/logout"] = NO_SIGNAL;
  await press("Log out");
  expect(problem()).toBe("You need a connection to log out.");
  expect(loads).toEqual([]);
  site.answers["/api/auth/logout"] = [204];
  await press("Log out");
  expect(loads).toEqual(["/"]);
  expect(keptPerson()).toBeNull();
});

it.each([["Continue", send], ["Log out", () => press("Log out")]])("%s sends nothing once someone else logged in here in another tab", async (_name, doIt) => {
  const { loads } = await openPage();
  beaLogsIn(site);
  await doIt();
  expect(site.requests).toEqual([]);
  expect(loggedOutShown()).toBe(true);
  expect(loads).toEqual([]);
  expect(keptPerson()).toBe("Bea");
});

it("an answer that comes after someone else logged in doesn't put this person back", async () => {
  await openPage();
  const answer = later();
  site.answers["PUT /api/me"] = answer.waits;
  await send();
  beaLogsIn(site);
  await answer.answer(200, { ...NAMELESS, displayName: "Alex S" });
  expect(keptPerson()).toBe("Bea");
  expect(loggedOutShown()).toBe(true);
});
