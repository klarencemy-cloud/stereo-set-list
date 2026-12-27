import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../src/shared/types";
import type { Me } from "../../src/shared/hq";
import { ALEX, LOGGED_OUT, NO_SIGNAL, SERVER_FAILED, beaLogsIn, box, expectScreen, keptPerson, later, loggedOutShown, loginSite, loseHq, lossShown, press, rememberedHq, settle, type } from "./loginSite";

const OWNER: Me = { ...ALEX, hqs: [{ ...ALEX.hqs[0], role: "owner" }] };

let site: ReturnType<typeof loginSite>;
beforeEach(() => {
  site = loginSite();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openAccount(me: Me = ALEX) {
  site.logInAs(me);
  const page = await site.open("/account");
  site.requests.length = 0;
  return page;
}
const sheet = () => screen.queryByRole("dialog");
/** The button in the open sheet: the one that opened it can have the same name. */
const pressInSheet = async (name: string) => {
  fireEvent.click(within(sheet()!).getByRole("button", { name }));
  await settle();
};
const pressRow = async (name: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const problem = () => screen.queryByRole("alert")?.textContent ?? null;
const said = () => screen.getAllByRole("status").map((s) => s.textContent).join("");
const saveOff = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled;
const initial = () => screen.getByRole("link", { name: "Account" }).textContent;
const circle = () => document.querySelector(".account-letter")!.textContent;

describe("Display name", () => {
  it("is saved, and the top bar and this phone have it at once", async () => {
    await openAccount();
    expectScreen("Account", "first");
    expect(circle()).toBe("A");
    expect(box("Display name").maxLength).toBe(LIMITS.displayName);
    expect(saveOff()).toBe(true);
    type("Display name", "  ");
    expect(saveOff()).toBe(true);
    type("Display name", " Zed ");
    site.answers["PUT /api/me"] = [200, { ...ALEX, displayName: "Zed" }];
    await press("Save");
    expect(site.sent.at(-1)?.body).toEqual({ displayName: "Zed" });
    expect(said()).toBe("Saved");
    expect(saveOff()).toBe(true);
    expect(initial()).toBe("Z");
    expect(circle()).toBe("Z");
    expect(keptPerson()).toBe("Zed");
  });

  it("stays typed when it couldn't be saved", async () => {
    await openAccount();
    type("Display name", "Zed");
    site.answers["PUT /api/me"] = NO_SIGNAL;
    await press("Save");
    expect(problem()).toBe("You need a connection to save your name.");
    expect(box("Display name").value).toBe("Zed");
    expect(saveOff()).toBe(false);
  });

  it.each([
    ["is the new one in the box, too, when it was changed on another phone", null, "Zed", true],
    ["stays typed when the site then says it was changed on another phone", "Yan", "Yan", false],
  ])("%s", async (_what, typed, shown, off) => {
    site.logInAs(ALEX);
    const { waits, answer } = later();
    site.answers["/api/me"] = waits;
    await site.open("/account");
    expect(box("Display name").value).toBe("Alex");
    if (typed) type("Display name", typed);
    await answer(200, { ...ALEX, displayName: "Zed" });
    expect(circle()).toBe("Z");
    expect(box("Display name").value).toBe(shown);
    expect(saveOff()).toBe(off);
  });

  it("an answer that no longer lists the open HQ doesn't take it away unannounced, nor undoes an announced loss", async () => {
    const { me } = await openAccount();
    type("Display name", "Zed");
    site.answers["PUT /api/me"] = [200, { ...ALEX, displayName: "Zed", hqs: [] }];
    await press("Save");
    expect(me.memoryMe()?.hqs).toHaveLength(1);
    await loseHq(site);
    type("Display name", "Yan");
    site.answers["PUT /api/me"] = [200, { ...ALEX, displayName: "Yan" }];
    await press("Save");
    expect(lossShown()).toBe(true);
  });

  it("an answer after someone else logged in on this phone changes nothing of theirs", async () => {
    await openAccount();
    type("Display name", "Zed");
    const { waits, answer } = later();
    site.answers["PUT /api/me"] = waits;
    await press("Save");
    beaLogsIn(site);
    await answer(200, { ...ALEX, displayName: "Zed" });
    expect(keptPerson()).toBe("Bea");
  });
});

it("Change password sends the email and says to check it", async () => {
  await openAccount();
  expect(screen.getByText("alex@example.com")).toBeTruthy();
  expect(screen.getByText("Only you can see this.")).toBeTruthy();
  await pressRow(/^Change password/);
  expect(site.sent.at(-1)).toEqual({ path: "/api/auth/forgot", body: { email: "alex@example.com" } });
  expect(said()).toBe("Check your email: we sent a link to alex@example.com. Open it to choose a new password.");
  site.answers["/api/auth/forgot"] = NO_SIGNAL;
  await pressRow(/^Change password/);
  expect(problem()).toBe("You need a connection to change your password.");
});

describe("someone else logged in on this phone in another tab", () => {
  it.each<[string, () => Promise<void>]>([
    ["Save", async () => { type("Display name", "Zed"); await press("Save"); }],
    ["Change password", () => pressRow(/^Change password/)],
    ["Log out", async () => { await pressRow(/^Log out/); await pressInSheet("Log out"); }],
    ["Delete account", async () => { await press("Delete account"); await pressInSheet("Delete account"); }],
  ])("%s sends nothing with their login, and says this one ended", async (_name, doIt) => {
    const { loads } = await openAccount();
    beaLogsIn(site);
    await doIt();
    expect(site.requests).toEqual([]);
    expect(said()).toBe("");
    expect(loggedOutShown()).toBe(true);
    expect(loads).toEqual([]);
    expect(keptPerson()).toBe("Bea");
  });

  it("after a delete without an answer: theirs says nothing about it, and it isn't sent again", async () => {
    const { loads } = await openAccount();
    site.answers["DELETE /api/me"] = NO_SIGNAL;
    beaLogsIn(site, { stored: false });
    await press("Delete account");
    await pressInSheet("Delete account");
    expect(within(sheet()!).getByRole("alert").textContent).toBe("You've been logged out.");
    await pressInSheet("Delete account");
    expect(site.requests).toEqual(["DELETE /api/me"]);
    expect(loads).toEqual([]);
    expect(loggedOutShown()).toBe(true);
  });

  it.each([["Log out", "/api/auth/logout"], ["Delete account", "DELETE /api/me"]])("while %s is on its way: they stay on this phone", async (name, request) => {
    await openAccount();
    const { waits, answer } = later();
    site.answers[request] = waits;
    await pressRow(new RegExp(`^${name}`));
    await pressInSheet(name);
    beaLogsIn(site);
    await answer(204);
    expect(keptPerson()).toBe("Bea");
  });
});

describe.each([["Log out", "/api/auth/logout"], ["Delete account", "DELETE /api/me"]])("the %s sheet closed while it is sent", (name, request) => {
  const opener = () => screen.getByRole<HTMLButtonElement>("button", { name: new RegExp(`^${name}`) });
  async function sendAndClose() {
    const page = await openAccount();
    const { waits, answer } = later();
    site.answers[request] = waits;
    await pressRow(new RegExp(`^${name}`));
    await pressInSheet(name);
    await pressInSheet("Cancel");
    expect(sheet()).toBeNull();
    expect(opener().disabled).toBe(true);
    fireEvent.click(opener());
    expect(sheet()).toBeNull();
    return { ...page, answer };
  }

  it("a failure is said on the page, once", async () => {
    const { answer, loads } = await sendAndClose();
    await answer(400, { message: "Not now." });
    expect(problem()).toBe(name === "Log out" ? "You need a connection to log out." : "Not now.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(loads).toEqual([]);
    expect(site.requests).toHaveLength(1);
    await pressRow(new RegExp(`^${name}`));
    expect(problem()).toBeNull();
  });

  it("done, the Welcome page opens", async () => {
    const { answer, loads } = await sendAndClose();
    await answer(204);
    expect(loads).toEqual(["/"]);
    expect(keptPerson()).toBeNull();
    expect(site.requests).toHaveLength(1);
  });
});

describe("Log out", () => {
  it("asks first, and then opens the Welcome page as a new page load", async () => {
    const { loads } = await openAccount();
    await pressRow(/^Log out/);
    expect(sheet()!.textContent).toContain("Log out on this phone?");
    expect(site.requests).toEqual([]);
    await pressInSheet("Log out");
    expect(site.requests).toEqual(["POST /api/auth/logout"]);
    expect(loads).toEqual(["/"]);
    expect(keptPerson()).toBeNull();
  });

  it("without signal says so in the sheet, and nothing changes", async () => {
    const { loads } = await openAccount();
    site.answers["/api/auth/logout"] = NO_SIGNAL;
    await pressRow(/^Log out/);
    await pressInSheet("Log out");
    expect(within(sheet()!).getByRole("alert").textContent).toBe("You need a connection to log out.");
    expect(loads).toEqual([]);
    expect(keptPerson()).toBe("Alex");
  });
});

describe("Delete account", () => {
  const openSheet = () => press("Delete account");

  it("an owner deleting their account is sent to the HQ they own", async () => {
    const { loads } = await openAccount({ ...OWNER, hqs: [{ id: "h0", name: "First HQ", cover: "", role: "member" }, ...OWNER.hqs] });
    await openSheet();
    expect(sheet()!.textContent).toContain("You own Stereobloc HQ. Hand it over or delete it first.");
    expect(within(sheet()!).queryByRole("button", { name: "Delete account" })).toBeNull();
    await pressInSheet("Go to Stereobloc HQ");
    expect(rememberedHq()).toBe("h1");
    expect(loads).toEqual(["/hq"]);
    expect(site.requests).toEqual([]);
  });

  it("an HQ they own that is deleted doesn't count", async () => {
    await openAccount({ ...OWNER, hqs: [{ ...OWNER.hqs[0], deleted: { until: "2027-01-01T00:00:00Z", canRestore: true } }] });
    await openSheet();
    expect(within(sheet()!).getByRole("button", { name: "Delete account" })).toBeTruthy();
  });

  it("shows the HQs the site says they own", async () => {
    await openAccount();
    site.answers["DELETE /api/me"] = [409, { message: "Hand over or delete every HQ you own first.", code: "owner", hqs: [{ id: "h1", name: "Stereobloc HQ" }, { id: "h2", name: "Night Shift" }] }];
    await openSheet();
    await pressInSheet("Delete account");
    expect(sheet()!.textContent).toContain("You own Stereobloc HQ and Night Shift. Hand them over or delete them first.");
    expect(within(sheet()!).getByRole("button", { name: "Go to Night Shift" })).toBeTruthy();
    expect(within(sheet()!).queryByRole("button", { name: "Delete account" })).toBeNull();
  });

  it("a refusal to an owner who closed the sheet is said on the page", async () => {
    await openAccount();
    const { waits, answer } = later();
    site.answers["DELETE /api/me"] = waits;
    await openSheet();
    await pressInSheet("Delete account");
    await pressInSheet("Cancel");
    site.answers["/api/me"] = [200, OWNER];
    await answer(409, { message: "Hand over or delete every HQ you own first.", code: "owner", hqs: [{ id: "h1", name: "Stereobloc HQ" }] });
    expect(problem()).toBe("Hand over or delete every HQ you own first.");
    await openSheet();
    expect(within(sheet()!).getByRole("button", { name: "Go to Stereobloc HQ" })).toBeTruthy();
  });

  it("not knowing whether it worked is remembered when the sheet is closed", async () => {
    const { loads } = await openAccount();
    site.answers["DELETE /api/me"] = NO_SIGNAL;
    site.answers["/api/me"] = SERVER_FAILED;
    await openSheet();
    await pressInSheet("Delete account");
    expect(problem()).toBe("We can't tell if that worked. Try again when you have a connection.");
    await pressInSheet("Cancel");
    await openSheet();
    site.answers["/api/me"] = LOGGED_OUT;
    await pressInSheet("Delete account");
    expect(site.requests).toEqual(["DELETE /api/me"]);
    expect(loads).toEqual(["/"]);
  });

  it("shows nothing of theirs on the phone, stage notes included, and opens the Welcome page", async () => {
    const { loads } = await openAccount();
    // As their login left them on this phone.
    localStorage.setItem("stereo-set:stage-notes:s1", "[]");
    await openSheet();
    await pressInSheet("Delete account");
    expect(site.requests).toEqual(["DELETE /api/me"]);
    expect(loads).toEqual(["/"]);
    expect(keptPerson()).toBeNull();
    expect(rememberedHq()).toBeNull();
    expect(localStorage.getItem("stereo-set:stage-notes:s1")).toBeNull();
  });

  it("asks the site when the answer is lost", async () => {
    const { loads } = await openAccount();
    site.answers["DELETE /api/me"] = NO_SIGNAL;
    await openSheet();
    await pressInSheet("Delete account");
    expect(problem()).toBe("You need a connection to delete your account.");
    expect(loads).toEqual([]);
    site.answers["/api/me"] = NO_SIGNAL;
    await pressInSheet("Delete account");
    expect(problem()).toBe("We can't tell if that worked. Try again when you have a connection.");
    site.answers["/api/me"] = LOGGED_OUT;
    site.requests.length = 0;
    await pressInSheet("Delete account");
    expect(site.requests).toEqual([]);
    expect(loads).toEqual(["/"]);
    expect(keptPerson()).toBeNull();
  });
});

it("opens for someone without an HQ", async () => {
  await openAccount({ ...ALEX, hqs: [] });
  expectScreen("Account", "first");
});
