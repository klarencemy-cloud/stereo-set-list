import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HqDetails, Me, Role } from "../../src/shared/hq";
import { COULD_NOT_READ_PHOTO } from "../../src/shared/types";
import { ALEX, NO_SIGNAL, SERVER_FAILED, beaLogsIn, box, expectScreen, fillStorage, later, loggedOutShown, lossShown, loginSite, pick, press, rememberedHq, settle, title, type, type Answer } from "./loginSite";

const CODE = "K7QM-42XP";
const LINK = `http://localhost/join/${CODE}`;
const REFUSED: Answer = [403, { message: "Your role in this HQ doesn't allow that.", code: "role" }];
const OTHER_HQ: Me["hqs"][number] = { id: "h2", name: "Night Shift", cover: "", role: "member" };
const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();

/** Alex's HQ with a bandmate of every role. `mine` is Alex's. */
function hqAs(mine: Role, changed: Partial<HqDetails> = {}): HqDetails {
  return {
    id: "h1",
    name: "Stereobloc HQ",
    cover: "",
    role: mine,
    members: [
      ...(mine === "owner" ? [] : [{ id: "O", name: "Olive", role: "owner" as const, isYou: false }]),
      { id: "A", name: "Alex", role: mine, isYou: true },
      { id: "D", name: "Dana", role: "admin", isYou: false },
      { id: "M", name: "Max", role: "member", isYou: false },
    ],
    invite: { code: CODE, expiresAt: hours(20) },
    ...changed,
  };
}
const withRole = (hq: HqDetails, id: string, role: Role) => ({ ...hq, members: hq.members.map((m) => (m.id === id ? { ...m, role } : m)) });
const without = (hq: HqDetails, id: string) => ({ ...hq, members: hq.members.filter((m) => m.id !== id) });

/** What copying does on this phone; undefined where the browser has no way to copy. */
function copyWith(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: writeText && { writeText } });
}

let site: ReturnType<typeof loginSite>;
beforeEach(() => {
  site = loginSite();
  URL.createObjectURL = () => "blob:1";
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  copyWith(undefined);
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

const meAs = (role: Role, others: Me["hqs"] = []): Me => ({ ...ALEX, hqs: [{ ...ALEX.hqs[0], role }, ...others] });
async function openHq(hq: HqDetails, others: Me["hqs"] = []) {
  site.logInAs(meAs(hq.role, others));
  site.answers["GET /api/hq/h1"] = [200, hq];
  const page = await site.open("/hq");
  site.requests.length = 0;
  site.sent.length = 0;
  return page;
}
const has = (name: string) => screen.queryByRole("button", { name }) !== null;
const off = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled;
const pressStarting = async (name: RegExp) => {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  await settle();
};
const sheet = () => screen.queryByRole("dialog");
const problem = () => {
  const alert = screen.queryByRole("alert");
  return (alert?.querySelector(".note-text") ?? alert)?.textContent ?? null;
};
const said = () => screen.getAllByRole("status").map((s) => s.textContent).join("");
const keptMe = () => JSON.parse(localStorage.getItem("stereo-set:me")!) as Me;
const keptHq = () => keptMe().hqs.find((hq) => hq.id === "h1");
const switcher = () => document.querySelector(".hq-button-name")?.textContent;
const memberNames = () => [...document.querySelectorAll(".member b")].map((b) => b.textContent);

describe("what each role is offered", () => {
  it("a member sees no Rename, Delete, photo or Manage buttons", async () => {
    await openHq(hqAs("member"));
    expectScreen("Stereobloc HQ", "first");
    expect(screen.getByText("4 members")).toBeTruthy();
    expect(screen.queryByText(/Rename|Delete|Add photo|Hand over/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Manage/ })).toBeNull();
    expect(screen.getByText("You, member")).toBeTruthy();
    expect(screen.getByText("Leave this HQ")).toBeTruthy();
  });

  it("an admin sees no Hand over or Take admin away, and nothing to do for the owner or another admin", async () => {
    await openHq(hqAs("admin"));
    expect(screen.queryByText("Hand over")).toBeNull();
    expect(screen.getByText("Rename HQ")).toBeTruthy();
    expect(screen.getByText("Delete HQ")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Manage/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Manage Max"]);
    await press("Manage Max");
    expect(has("Make admin")).toBe(true);
    expect(has("Remove from HQ")).toBe(true);
    expect(has("Take admin away")).toBe(false);
  });

  it("an owner can manage everybody else, and hands over instead of leaving", async () => {
    await openHq(hqAs("owner"));
    expect(screen.getAllByRole("button", { name: /^Manage/ })).toHaveLength(2);
    expect(screen.queryByText("Leave this HQ")).toBeNull();
    await press("Manage Dana");
    expect(has("Take admin away")).toBe(true);
    expect(has("Make admin")).toBe(false);
  });
});

describe("reading the HQ", () => {
  it("says that it is loading, under the name this phone knows", async () => {
    site.logInAs(ALEX);
    const { waits, answer } = later();
    site.answers["GET /api/hq/h1"] = waits;
    await site.open("/hq");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Stereobloc HQ");
    expect(await screen.findByText("Loading...")).toHaveAttribute("role", "status");
    await answer(200, hqAs("member"));
    expect(memberNames()).toEqual(["Olive", "Alex", "Dana", "Max"]);
    expect(screen.queryByText("Loading...")).toBeNull();
  });

  it("offline, the HQ page says it needs a connection", async () => {
    site.logInAs(ALEX);
    site.answers["GET /api/hq/h1"] = NO_SIGNAL;
    await site.open("/hq");
    expect(problem()).toBe("You need a connection to see your HQ.");
    expect(has("Create an invite")).toBe(false);
    site.answers["GET /api/hq/h1"] = [200, hqAs("member")];
    await press("Try again");
    expect(memberNames()).toEqual(["Olive", "Alex", "Dana", "Max"]);
    expect(problem()).toBeNull();
  });

  it("says why it couldn't be read, with a way to try again", async () => {
    site.logInAs(ALEX);
    site.answers["GET /api/hq/h1"] = SERVER_FAILED;
    await site.open("/hq");
    expect(problem()).toBe("Something went wrong");
    expect(has("Try again")).toBe(true);
  });

  it("the top bar and this phone learn a name and role that changed meanwhile", async () => {
    site.logInAs(meAs("member"));
    site.answers["GET /api/hq/h1"] = [200, { ...hqAs("admin"), name: "Renamed HQ", cover: "c9" }];
    const { me } = await site.open("/hq");
    expect(title()).toBe("Renamed HQ");
    expect(switcher()).toBe("Renamed HQ");
    const now = { id: "h1", name: "Renamed HQ", cover: "c9", role: "admin" };
    expect(me.memoryMe()?.hqs).toEqual([now]);
    expect(keptHq()).toEqual(now);
  });
});

describe("the invite", () => {
  it("shows the full link, the code and until when it works", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 24, 16, 20) });
    await openHq(hqAs("member", { invite: { code: CODE, expiresAt: new Date(2026, 11, 25, 16, 20).toISOString() } }));
    expect(screen.getByText(LINK)).toBeTruthy();
    expect(screen.getByText(CODE)).toBeTruthy();
    expect(screen.getByText(/can join until tomorrow, 4:20 PM\./)).toBeTruthy();
  });

  it("an ended invite shows Create an invite, not the old code", async () => {
    await openHq(hqAs("member", { invite: { code: CODE, expiresAt: hours(-1) } }));
    expect(screen.queryByText(CODE)).toBeNull();
    expect(has("Copy link")).toBe(false);
    site.answers["POST /api/hq/h1/invite"] = [200, hqAs("member", { invite: { code: "AAAA-2222", expiresAt: hours(24) } })];
    await press("Create an invite");
    expect(sheet()).toBeNull();
    expect(screen.getByText("AAAA-2222")).toBeTruthy();
    expect(said()).toBe("New invite ready");
  });

  it("an invite that runs out while the page is open goes away by itself", async () => {
    await openHq(hqAs("member", { invite: { code: CODE, expiresAt: new Date(Date.now() + 1200).toISOString() } }));
    expect(screen.getByText(CODE)).toBeTruthy();
    await act(async () => void (await new Promise((done) => setTimeout(done, 1300))));
    expect(screen.queryByText(CODE)).toBeNull();
    expect(has("Create an invite")).toBe(true);
  });

  it("moves to how it went when it is said, not when the invite runs out later", async () => {
    await openHq(hqAs("member", { invite: { code: CODE, expiresAt: new Date(Date.now() + 1200).toISOString() } }));
    const moved: (string | null)[] = [];
    Element.prototype.scrollIntoView = function () {
      moved.push(this.textContent);
    };
    copyWith(async () => {});
    await press("Copy link");
    expect(moved).toEqual(["Link copied"]);
    await act(async () => void (await new Promise((done) => setTimeout(done, 1300))));
    expect(has("Create an invite")).toBe(true);
    expect(said()).toBe("Link copied");
    expect(moved).toHaveLength(1);
  });

  it("asking for a new invite ends when the invite does", async () => {
    await openHq(hqAs("member", { invite: { code: CODE, expiresAt: new Date(Date.now() + 1200).toISOString() } }));
    await press("New invite");
    expect(sheet()).not.toBeNull();
    await act(async () => void (await new Promise((done) => setTimeout(done, 1300))));
    expect(sheet()).toBeNull();
    expect(has("Create an invite")).toBe(true);
  });

  it("asking for a new invite ends when a bandmate cancelled the invite, and the reason stays", async () => {
    await openHq(hqAs("member"));
    await press("New invite");
    site.answers["POST /api/hq/h1/invite"] = [409, { message: "Try that again." }];
    site.answers["GET /api/hq/h1"] = [200, hqAs("member", { invite: null })];
    await press("Make a new invite");
    expect(sheet()).toBeNull();
    expect(problem()).toBe("Try that again.");
  });

  it("Copy link copies the full address; when copying is blocked the link is shown to copy by hand", async () => {
    await openHq(hqAs("member"));
    const copied: string[] = [];
    copyWith(async (text: string) => void copied.push(text));
    await press("Copy link");
    expect(copied).toEqual([LINK]);
    expect(said()).toBe("Link copied");
    await press("Copy code");
    expect(copied[1]).toBe(CODE);
    expect(said()).toBe("Code copied");

    copyWith(async () => { throw new DOMException("no", "NotAllowedError"); });
    await press("Copy link");
    expect(problem()).toBe("Copying is blocked here. The link is selected, so you can copy it by hand.");
    expect(getSelection()!.toString()).toBe(LINK);
    expect(said()).toBe("");
    copyWith(undefined);
    await press("Copy code");
    expect(problem()).toContain("The code is selected");
    expect(getSelection()!.toString()).toBe(CODE);
  });

  it("making a new invite asks first only when one still works", async () => {
    await openHq(hqAs("member"));
    site.answers["POST /api/hq/h1/invite"] = [200, hqAs("member", { invite: { code: "AAAA-2222", expiresAt: hours(24) } })];
    await press("New invite");
    expect(sheet()!.textContent).toContain("The current link and code stop working straight away.");
    expect(site.requests).toEqual([]);
    await press("Make a new invite");
    expect(sheet()).toBeNull();
    expect(screen.getByText("AAAA-2222")).toBeTruthy();

    site.answers["DELETE /api/hq/h1/invite"] = [200, hqAs("member", { invite: null })];
    await press("Cancel invite");
    expect(screen.queryByText("AAAA-2222")).toBeNull();
    expect(said()).toBe("Invite cancelled. The link and code no longer work.");
    await press("Create an invite");
    expect(site.requests).toEqual(["POST /api/hq/h1/invite", "DELETE /api/hq/h1/invite", "POST /api/hq/h1/invite"]);
  });
});

describe("changes", () => {
  it("a new name reaches the page, the top bar and this phone", async () => {
    await openHq(hqAs("owner"));
    await pressStarting(/^Rename HQ/);
    expect(off("Save")).toBe(true);
    type("HQ name", "   ");
    expect(off("Save")).toBe(true);
    type("HQ name", " Loud HQ ");
    site.answers["PUT /api/hq/h1"] = [200, { ...hqAs("owner"), name: "Loud HQ" }];
    await press("Save");
    expect(site.sent[0].body).toEqual({ name: "Loud HQ" });
    expect(sheet()).toBeNull();
    expect(title()).toBe("Loud HQ");
    expect(switcher()).toBe("Loud HQ");
    expect(keptHq()?.name).toBe("Loud HQ");
    expect(said()).toBe("Saved");
    expect(document.activeElement?.textContent).toContain("Rename HQ");
  });

  it("a refused change shows the reason and the HQ as it is now", async () => {
    await openHq(hqAs("admin"));
    await pressStarting(/^Rename HQ/);
    type("HQ name", "Loud HQ");
    site.answers["PUT /api/hq/h1"] = REFUSED;
    site.answers["GET /api/hq/h1"] = [200, hqAs("member")];
    await press("Save");
    expect(problem()).toBe("Your role in this HQ doesn't allow that.");
    expect(sheet()).toBeNull();
    expect(screen.queryByText("Rename HQ")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Manage/ })).toBeNull();
    expect(keptHq()?.role).toBe("member");
  });

  it("a failed change says so inside the sheet and keeps what was typed", async () => {
    await openHq(hqAs("owner"));
    await pressStarting(/^Rename HQ/);
    type("HQ name", "Loud HQ");
    site.answers["PUT /api/hq/h1"] = [400, { message: "That name is too loud." }];
    await press("Save");
    expect(within(sheet()!).getByRole("alert").textContent).toBe("That name is too loud.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(box("HQ name").value).toBe("Loud HQ");
    await press("Cancel");
    expect(problem()).toBeNull();
  });

  it("two quick presses send one change", async () => {
    await openHq(hqAs("owner"));
    const { waits, answer } = later();
    site.answers["PUT /api/hq/h1"] = waits;
    await pressStarting(/^Rename HQ/);
    type("HQ name", "Loud HQ");
    const form = document.querySelector(".bottom-sheet form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await answer(200, { ...hqAs("owner"), name: "Loud HQ" });
    expect(site.requests).toEqual(["PUT /api/hq/h1"]);
  });

  it("nothing else can be started while one is sent, and what looks pressable is", async () => {
    const hq = hqAs("admin");
    await openHq(hq);
    const { waits, answer } = later();
    site.answers["DELETE /api/hq/h1/invite"] = waits;
    await press("Cancel invite");
    const rows = () => [/^Rename HQ/, /^Leave this HQ/, /^Delete HQ/, /^Manage Max/].map((name) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled);
    expect(rows()).toEqual([true, true, true, true]);
    await answer(200, { ...hq, invite: null });
    expect(rows()).toEqual([false, false, false, false]);
  });

  it("Hand over waits too", async () => {
    await openHq(hqAs("owner"));
    site.answers["DELETE /api/hq/h1/invite"] = later().waits;
    await press("Cancel invite");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Hand over/ }).disabled).toBe(true);
  });

  it("when the site refuses to say whether it worked, its own words are said", async () => {
    await openHq(hqAs("owner"));
    await pressStarting(/^Rename HQ/);
    type("HQ name", "Loud HQ");
    site.answers["PUT /api/hq/h1"] = NO_SIGNAL;
    site.answers["GET /api/hq/h1"] = [403, { message: "You're no longer in this HQ.", code: "not-member" }];
    await press("Save");
    expect(within(sheet()!).getByRole("alert").textContent).toBe("You're no longer in this HQ.");
  });

  it("a late read never replaces the answer of a newer change", async () => {
    await openHq(hqAs("admin"));
    const { waits, answer } = later();
    await press("Manage Max");
    site.answers["PUT /api/hq/h1/members/M"] = [404, { message: "That person isn't a member of this HQ." }];
    site.answers["GET /api/hq/h1"] = waits;
    await press("Make admin");
    expect(problem()).toBe("That person isn't a member of this HQ.");
    await press("Cancel");
    site.answers["DELETE /api/hq/h1/invite"] = [200, without(hqAs("admin", { invite: null }), "M")];
    await press("Cancel invite");
    await answer(200, hqAs("admin"));
    expect(screen.queryByText(CODE)).toBeNull();
    expect(memberNames()).toEqual(["Olive", "Alex", "Dana"]);
  });

  it("makes an admin, takes admin away and removes someone", async () => {
    const hq = hqAs("owner");
    await openHq(hq);
    site.answers["PUT /api/hq/h1/members/M"] = [200, withRole(hq, "M", "admin")];
    await press("Manage Max");
    await press("Make admin");
    expect(said()).toBe("Max is now an admin");
    site.answers["PUT /api/hq/h1/members/D"] = [200, withRole(hq, "D", "member")];
    await press("Manage Dana");
    await press("Take admin away");
    expect(said()).toBe("Dana is now a member");
    expect(site.sent.map((s) => s.body)).toEqual([{ role: "admin" }, { role: "member" }]);

    site.answers["DELETE /api/hq/h1/members/M"] = [200, { ...without(hq, "M"), invite: null }];
    await press("Manage Max");
    await press("Remove from HQ");
    expect(sheet()!.textContent).toContain("Max loses access to Stereobloc HQ. What they added stays. The current invite stops working too.");
    await press("Remove Max");
    expect(memberNames()).toEqual(["Alex", "Dana"]);
    expect(said()).toBe("Max was removed");
    // What opened the sheet is gone: the focus isn't lost with it.
    expect(document.activeElement).not.toBe(document.body);
  });

  it("an answer that comes after the page was left still reaches the top bar", async () => {
    const { router } = await openHq(hqAs("owner"));
    const { waits, answer } = later();
    site.answers["PUT /api/hq/h1"] = waits;
    await pressStarting(/^Rename HQ/);
    type("HQ name", "Loud HQ");
    await press("Save");
    await act(async () => void (await router.navigate("/tools")));
    await answer(200, { ...hqAs("owner"), name: "Loud HQ" });
    expect(switcher()).toBe("Loud HQ");
  });

  it("asks the site before saying a change without an answer failed", async () => {
    await openHq(hqAs("owner"));
    await pressStarting(/^Rename HQ/);
    type("HQ name", "Loud HQ");
    site.answers["PUT /api/hq/h1"] = NO_SIGNAL;
    site.answers["GET /api/hq/h1"] = [200, { ...hqAs("owner"), name: "Loud HQ" }];
    await press("Save");
    expect(problem()).toBeNull();
    expect(title()).toBe("Loud HQ");
  });
});

describe("the band cover photo", () => {
  it("adds one, and removes it", async () => {
    await openHq(hqAs("admin"));
    expect(screen.getByText("Any shape works. The whole photo shows.")).toBeTruthy();
    site.answers["/api/hq/h1/covers"] = [201, { id: "c1" }];
    site.answers["PUT /api/hq/h1"] = [200, hqAs("admin", { cover: "c1" })];
    await pick();
    expect(site.sent.map((s) => s.body)).toEqual([expect.any(Blob), { cover: "c1" }]);
    expect(document.querySelector("main .hq-banner img")?.getAttribute("src")).toBe("/api/hq/h1/covers/c1");
    expect(keptHq()?.cover).toBe("c1");
    site.answers["PUT /api/hq/h1"] = [200, hqAs("admin")];
    await press("Remove photo");
    expect(site.sent[2].body).toEqual({ cover: "" });
    expect(document.querySelector("main .hq-banner img")).toBeNull();
  });

  it("keeps the picked photo in sight until the saved one is there, or can't be had", async () => {
    const banner = () => document.querySelector<HTMLElement>("main .hq-banner")!;
    const arrive = () => fireEvent.load(banner().querySelector("img")!);
    const revoked: string[] = [];
    URL.revokeObjectURL = (url) => void revoked.push(url);
    await openHq(hqAs("admin"));
    site.answers["/api/hq/h1/covers"] = [201, { id: "c1" }];
    const { waits, answer } = later();
    site.answers["PUT /api/hq/h1"] = waits;
    await pick();
    arrive();
    await answer(200, hqAs("admin", { cover: "c1" }));
    expect(said()).toBe("Photo saved");
    expect(banner().style.backgroundImage).toContain("blob:1");
    expect(revoked).toEqual([]);
    arrive();
    expect(banner().style.backgroundImage).toContain("/api/hq/h1/covers/c1");

    site.answers["PUT /api/hq/h1"] = [200, hqAs("admin", { cover: "c2" })];
    await pick("Change photo");
    fireEvent.error(banner().querySelector("img")!);
    expect(banner().textContent).toBe("S");
  });

  it("Remove photo takes away what was said about a file that is no picture", async () => {
    await openHq(hqAs("admin", { cover: "c0" }));
    site.answers["PUT /api/hq/h1"] = [200, hqAs("admin")];
    await pick("Change photo", undefined, 0);
    expect(problem()).toBe(COULD_NOT_READ_PHOTO);
    await press("Remove photo");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a photo that can't be sent leaves the old one, and says so", async () => {
    await openHq(hqAs("admin", { cover: "c0" }));
    site.answers["/api/hq/h1/covers"] = NO_SIGNAL;
    await pick("Change photo");
    expect(problem()).toBe("You need a connection to change the photo.");
    expect(document.querySelector("main .hq-banner img")?.getAttribute("src")).toBe("/api/hq/h1/covers/c0");
  });
});

describe("a photo that is still being read", () => {
  it("holds every other change and sheet back, and is then sent", async () => {
    await openHq(hqAs("owner", { invite: null }));
    const { waits, answer } = later();
    await pick("Add photo", waits);
    await press("Create an invite");
    fireEvent.click(screen.getByRole("button", { name: /^Rename HQ/ }));
    await press("Manage Max");
    expect(sheet()).toBeNull();
    expect(site.requests).toEqual([]);
    site.answers["/api/hq/h1/covers"] = [201, { id: "c1" }];
    site.answers["PUT /api/hq/h1"] = [200, hqAs("owner", { cover: "c1" })];
    await answer(200);
    await settle();
    expect(site.requests).toEqual(["POST /api/hq/h1/covers", "PUT /api/hq/h1"]);
    expect(said()).toBe("Photo saved");
    expect(off("Manage Max")).toBe(false);
  });
});

describe("someone else logged in on this phone in another tab", () => {
  const inSheet = async (name: string) => {
    fireEvent.click(within(sheet()!).getByRole("button", { name }));
    await settle();
  };
  it.each<[string, () => Promise<void>]>([
    ["Leave", async () => { await pressStarting(/^Leave this HQ/); await inSheet("Leave"); }],
    ["Delete HQ", async () => { await pressStarting(/^Delete HQ/); type("Type Stereobloc HQ to delete it", "Stereobloc HQ"); await inSheet("Delete HQ"); }],
    ["Rename HQ", async () => { await pressStarting(/^Rename HQ/); type("HQ name", "Loud HQ"); await inSheet("Save"); }],
    ["Remove Max", async () => { await press("Manage Max"); await press("Remove from HQ"); await inSheet("Remove Max"); }],
    ["Cancel invite", () => press("Cancel invite")],
    ["Add photo", () => pick()],
  ])("%s sends nothing with their login, and says this one ended", async (_name, doIt) => {
    const { loads } = await openHq(hqAs("admin"));
    beaLogsIn(site);
    await doIt();
    expect(site.requests).toEqual([]);
    expect(loads).toEqual([]);
    expect(loggedOutShown()).toBe(true);
    expect(keptMe().id).toBe("B");
  });

  it("while a photo is sent: the HQ isn't changed", async () => {
    await openHq(hqAs("admin"));
    const { waits, answer } = later();
    site.answers["/api/hq/h1/covers"] = waits;
    await pick();
    beaLogsIn(site);
    await answer(201, { id: "c1" });
    expect(site.requests).toEqual(["POST /api/hq/h1/covers"]);
    expect(loggedOutShown()).toBe(true);
  });

  it("after a Leave without an answer: theirs says nothing about it, and Leave isn't sent again", async () => {
    const { loads } = await openHq(hqAs("member"));
    site.answers["POST /api/hq/h1/leave"] = NO_SIGNAL;
    beaLogsIn(site, { stored: false });
    await pressStarting(/^Leave this HQ/);
    await inSheet("Leave");
    expect(within(sheet()!).getByRole("alert").textContent).toBe("You've been logged out.");
    await inSheet("Leave");
    expect(site.requests).toEqual(["POST /api/hq/h1/leave"]);
    expect(loads).toEqual([]);
    expect(loggedOutShown()).toBe(true);
  });
});

describe("handing over", () => {
  it("handing over with nobody else says Nobody else is in this HQ yet", async () => {
    await openHq(hqAs("owner", { members: [{ id: "A", name: "Alex", role: "owner", isYou: true }] }));
    expect(screen.getByText("1 member")).toBeTruthy();
    await pressStarting(/^Hand over/);
    expect(within(sheet()!).getByText("Nobody else is in this HQ yet.")).toBeTruthy();
    expect(within(sheet()!).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel"]);
  });

  it("nobody is chosen beforehand, unless there is only one", async () => {
    await openHq(hqAs("owner"));
    await pressStarting(/^Hand over/);
    expect(within(sheet()!).getAllByRole<HTMLInputElement>("radio").map((r) => r.checked)).toEqual([false, false]);
    expect(within(sheet()!).getByRole<HTMLButtonElement>("button", { name: "Hand over" }).disabled).toBe(true);
    fireEvent.click(within(sheet()!).getByRole("radio", { name: /Max/ }));
    site.answers["POST /api/hq/h1/owner"] = [200, withRole(hqAs("admin"), "M", "owner")];
    fireEvent.click(within(sheet()!).getByRole("button", { name: "Hand over" }));
    await settle();
    expect(site.sent[0].body).toEqual({ personId: "M" });
    expect(said()).toBe("Max is now the owner");
    expect(screen.getByText("Leave this HQ")).toBeTruthy();
    expect(keptHq()?.role).toBe("admin");
  });

  it("the only other member is chosen already", async () => {
    await openHq(without(hqAs("owner"), "D"));
    await pressStarting(/^Hand over/);
    expect(within(sheet()!).getByRole<HTMLInputElement>("radio").checked).toBe(true);
  });

  it("signal lost in the middle: says it can't tell, and looks before asking again", async () => {
    await openHq(without(hqAs("owner"), "D"));
    await pressStarting(/^Hand over/);
    site.answers["POST /api/hq/h1/owner"] = NO_SIGNAL;
    site.answers["GET /api/hq/h1"] = NO_SIGNAL;
    const go = () => fireEvent.click(within(sheet()!).getByRole("button", { name: "Hand over" }));
    go();
    await settle();
    expect(problem()).toBe("We can't tell if that worked. Try again when you have a connection.");
    site.answers["GET /api/hq/h1"] = [200, withRole(without(hqAs("admin"), "D"), "M", "owner")];
    site.requests.length = 0;
    go();
    await settle();
    expect(site.requests).toEqual(["GET /api/hq/h1"]);
    expect(said()).toBe("Max is now the owner");
  });
});

describe("leaving", () => {
  const leave = async () => {
    await pressStarting(/^Leave this HQ/);
    await press("Leave");
  };

  it("opens another of their HQs, and never says they lost this one", async () => {
    const { loads } = await openHq(hqAs("member"), [OTHER_HQ]);
    site.answers["/api/me"] = [200, { ...ALEX, hqs: [OTHER_HQ] }];
    await leave();
    expect(site.requests).toEqual(["POST /api/hq/h1/leave"]);
    expect(loads).toEqual(["/"]);
    expect(document.body.textContent).not.toContain("You're no longer in");
    expect(keptMe().hqs.map((hq) => hq.id)).toEqual(["h2"]);
    expect(localStorage.getItem("stereo-set:hq-lost")).toBeNull();
    // Also when the site can't be asked right after.
    site.answers["/api/me"] = NO_SIGNAL;
    document.body.innerHTML = "";
    await site.open("/");
    expect(rememberedHq()).toBe("h2");
    expect(switcher()).toBe("Night Shift");
  });

  it("without another HQ, the next page is the one for who has none", async () => {
    await openHq(hqAs("member"));
    await leave();
    site.answers["/api/me"] = NO_SIGNAL;
    document.body.innerHTML = "";
    await site.open("/");
    expect(title()).not.toContain("no longer");
    expect(screen.getByText("Create an HQ")).toBeTruthy();
  });

  it("with storage that is full, the next page asks the site instead of saying the HQ was lost", async () => {
    const { loads } = await openHq(hqAs("member"), [OTHER_HQ]);
    fillStorage();
    await leave();
    expect(loads).toEqual(["/"]);
    site.answers["/api/me"] = [200, { ...ALEX, hqs: [OTHER_HQ] }];
    document.body.innerHTML = "";
    await site.open("/");
    expect(document.body.textContent).not.toContain("You're no longer in");
    expect(switcher()).toBe("Night Shift");
  });

  it("asks the site when the answer is lost: they had left", async () => {
    const { loads } = await openHq(hqAs("member"), [OTHER_HQ]);
    site.answers["POST /api/hq/h1/leave"] = NO_SIGNAL;
    site.answers["/api/me"] = [200, { ...ALEX, hqs: [OTHER_HQ] }];
    await leave();
    expect(loads).toEqual(["/"]);
    expect(lossShown()).toBe(false);
  });

  it("an HQ that someone deleted while they were leaving has ended for them too", async () => {
    const { loads } = await openHq(hqAs("member"), [OTHER_HQ]);
    site.answers["POST /api/hq/h1/leave"] = NO_SIGNAL;
    site.answers["/api/me"] = [200, { ...ALEX, hqs: [{ ...ALEX.hqs[0], deleted: { until: hours(700), canRestore: false } }, OTHER_HQ] }];
    await leave();
    expect(loads).toEqual(["/"]);
    expect(lossShown()).toBe(false);
  });

  it("asks the site when the answer is lost: they hadn't", async () => {
    const { loads } = await openHq(hqAs("member"));
    site.answers["POST /api/hq/h1/leave"] = NO_SIGNAL;
    await leave();
    expect(loads).toEqual([]);
    expect(problem()).toBe("You need a connection to leave.");
    expect(has("Leave")).toBe(true);
  });

  it("someone who was made owner meanwhile is told to hand over first, and is offered it", async () => {
    await openHq(hqAs("admin"));
    site.answers["POST /api/hq/h1/leave"] = [409, { message: "Hand over the HQ before you leave.", code: "owner" }];
    site.answers["GET /api/hq/h1"] = [200, hqAs("owner")];
    await leave();
    expect(problem()).toBe("Hand over the HQ before you leave.");
    expect(screen.getByText("Hand over")).toBeTruthy();
  });
});

describe("deleting", () => {
  const openSheet = () => pressStarting(/^Delete HQ/);
  const FIELD = "Type Stereobloc HQ to delete it";

  it("Delete HQ stays off until the exact name is typed", async () => {
    const { loads } = await openHq(hqAs("owner"));
    await openSheet();
    expect(sheet()!.textContent).toContain("All 3 members lose its gigs, songs and recordings.");
    const button = within(sheet()!).getByRole<HTMLButtonElement>("button", { name: "Delete HQ" });
    expect(button.disabled).toBe(true);
    for (const wrong of ["Stereobloc", "stereobloc hq"]) {
      type(FIELD, wrong);
      expect(button.disabled).toBe(true);
    }
    type(FIELD, " Stereobloc HQ ");
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await settle();
    expect(site.sent).toEqual([{ path: "/api/hq/h1", body: { name: "Stereobloc HQ" } }]);
    expect(loads).toEqual(["/"]);
    expect(document.body.textContent).not.toContain("You're no longer in");
    // The next page offers to bring it back, also when the site can't be asked.
    site.answers["/api/me"] = NO_SIGNAL;
    document.body.innerHTML = "";
    await site.open("/");
    expect(title()).toBe("Stereobloc HQ was deleted");
    expect(has("Bring it back")).toBe(true);
  });

  it("a name with two spaces in a row can be typed as it is shown", async () => {
    await openHq({ ...hqAs("owner"), name: "Night  Shift" });
    await openSheet();
    type("Type Night Shift to delete it", "Night Shift");
    fireEvent.click(within(sheet()!).getByRole("button", { name: "Delete HQ" }));
    await settle();
    expect(site.sent).toEqual([{ path: "/api/hq/h1", body: { name: "Night  Shift" } }]);
  });

  it("says You lose to who is alone in it", async () => {
    await openHq(hqAs("owner", { members: [{ id: "A", name: "Alex", role: "owner", isYou: true }] }));
    await openSheet();
    expect(sheet()!.textContent).toContain("You lose its gigs, songs and recordings.");
  });

  it("asks the site when the answer is lost: it was deleted", async () => {
    const { loads } = await openHq(hqAs("owner"));
    await openSheet();
    type(FIELD, "Stereobloc HQ");
    site.answers["DELETE /api/hq/h1"] = NO_SIGNAL;
    site.answers["/api/me"] = [200, { ...ALEX, hqs: [{ ...ALEX.hqs[0], role: "owner", deleted: { until: hours(700), canRestore: true } }] }];
    fireEvent.click(within(sheet()!).getByRole("button", { name: "Delete HQ" }));
    await settle();
    expect(loads).toEqual(["/"]);
  });
});

it("Escape and a press beside a sheet close it, and the focus goes back", async () => {
  await openHq(hqAs("owner"));
  const opener = screen.getByRole("button", { name: /^Delete HQ/ });
  opener.focus();
  fireEvent.click(opener);
  expect(document.activeElement).toBe(sheet());
  fireEvent.keyDown(document, { key: "Escape" });
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(opener);
  fireEvent.click(opener);
  fireEvent.click(document.querySelector(".sheet-backdrop")!);
  expect(sheet()).toBeNull();
});

it("closing a sheet that another one led to puts the focus back on what opened the first", async () => {
  await openHq(hqAs("owner"));
  const opener = screen.getByRole("button", { name: /^Manage Max/ });
  opener.focus();
  fireEvent.click(opener);
  const remove = within(sheet()!).getByRole("button", { name: "Remove from HQ" });
  remove.focus();
  fireEvent.click(remove);
  fireEvent.click(within(sheet()!).getByRole("button", { name: "Cancel" }));
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("losing access while a sheet is open keeps the reason in sight, and the announcement", async () => {
  await openHq(hqAs("admin"));
  const LOST: Answer = [403, { message: "You're no longer in this HQ.", code: "not-member" }];
  site.answers["/api/me"] = [200, { ...ALEX, hqs: [] }];
  site.answers["PUT /api/hq/h1"] = LOST;
  site.answers["GET /api/hq/h1"] = LOST;
  await pressStarting(/^Rename HQ/);
  type("HQ name", "Loud HQ");
  await press("Save");
  expect(within(sheet()!).getByRole("alert").textContent).toBe("You're no longer in this HQ.");
  expect(lossShown()).toBe(true);
});
