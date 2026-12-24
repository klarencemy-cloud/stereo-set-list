import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALEX, NO_SIGNAL, loginSite } from "./loginSite";

let site: ReturnType<typeof loginSite>;
beforeEach(() => void (site = loginSite()));
afterEach(() => vi.unstubAllGlobals());

const title = () => screen.getByRole("heading", { level: 1 });

describe("the privacy page", () => {
  it.each([
    ["someone logged out", () => {}],
    ["someone logged in", () => site.logInAs(ALEX)],
    ["someone who has no name yet", () => site.logInAs({ ...ALEX, displayName: "" })],
    ["someone in no HQ", () => site.logInAs({ ...ALEX, hqs: [] })],
    ["a phone that can't reach the site", () => void (site.answers["/api/me"] = NO_SIGNAL)],
  ])("opens for %s", async (_, given) => {
    given();
    await site.open("/privacy");
    expect(title()).toHaveTextContent("Privacy");
    expect(document.title).toBe("Privacy · Stereo Set");
    expect(screen.getByRole("link", { name: "stereobloc05@gmail.com" })).toHaveAttribute("href", "mailto:stereobloc05@gmail.com");
  });

  it("leads someone logged out to logging in", async () => {
    await site.open("/privacy");
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/");
  });

  // In a tab of its own, so what is typed in the form stays.
  it.each([
    ["logging in", "/", () => {}],
    ["signing up", "/?login=signup", () => {}],
    ["Account", "/account", () => site.logInAs(ALEX)],
  ])("is linked from %s, in a new tab", async (_, path, given) => {
    given();
    await site.open(path);
    const link = screen.getByRole("link", { name: "Privacy" });
    expect(link).toHaveAttribute("href", "/privacy");
    expect(link).toHaveAttribute("target", "_blank");
  });
});
