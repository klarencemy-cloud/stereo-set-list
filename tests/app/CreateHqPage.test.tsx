import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COULD_NOT_READ_PHOTO, LIMITS } from "../../src/shared/types";
import type { HqDetails, Me } from "../../src/shared/hq";
import { ALEX, NO_SIGNAL, PHOTO, SERVER_FAILED, beaLogsIn, box, expectScreen, fillStorage, keptPerson, later, loggedOutShown, loginSite, loseHq, lossShown, pick, press, rememberedHq, send, sendButton, settle, title, type, type Answer } from "./loginSite";
import { answer as answerQuestion } from "./question";

const NEW_HQ: HqDetails = { id: "h9", name: "Night Shift", cover: "", role: "owner", members: [], invite: null };
const NOBODYS: Me = { ...ALEX, hqs: [] };

let site: ReturnType<typeof loginSite>;
let revoked: string[];
beforeEach(() => {
  site = loginSite();
  site.answers["/api/hq"] = [201, NEW_HQ];
  site.answers["/api/hq/h9/covers"] = [201, { id: "c9" }];
  site.answers["/api/hq/h9"] = [200, { ...NEW_HQ, cover: "c9" }];
  site.answers["/api/hq/h1/gigs"] = [200, []];
  revoked = [];
  let n = 0;
  URL.createObjectURL = () => `blob:${++n}`;
  URL.revokeObjectURL = (url) => void revoked.push(url);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The page at /hq/new, for someone with no HQ unless `me` says otherwise. */
async function openPage(me: Me = NOBODYS) {
  site.logInAs(me);
  if (!me.hqs.length) localStorage.removeItem("stereo-set:hq");
  return site.open("/hq/new");
}
const preview = () => document.querySelector(".hq-banner img")?.getAttribute("src");
const created = () => site.requests.filter((r) => r === "POST /api/hq").length;
const problem = () => screen.getByRole("alert").textContent;
const keptHqs = () => (JSON.parse(localStorage.getItem("stereo-set:me")!) as Me).hqs.map((hq) => hq.id);

it("creates the HQ with its photo and opens it", async () => {
  const { loads } = await openPage();
  expectScreen("Name your HQ", "first");
  type("HQ name", "Night Shift");
  await pick();
  expect(preview()).toBe("blob:1");
  await send();
  expect(site.requests).toEqual(["POST /api/hq", "POST /api/hq/h9/covers", "PUT /api/hq/h9"]);
  expect(site.sent.map((s) => s.body)).toEqual([{ name: "Night Shift" }, PHOTO, { cover: "c9" }]);
  expect(loads).toEqual(["/"]);
  expect(rememberedHq()).toBe("h9");
  // The next page knows the HQ, also when the site can't be asked then.
  expect(keptHqs()).toEqual(["h9"]);
});

it("asks nothing about a photo when there is none", async () => {
  const { loads } = await openPage(ALEX);
  type("HQ name", "Night Shift");
  await send();
  expect(site.requests).toEqual(["POST /api/hq"]);
  expect(keptHqs()).toEqual(["h1", "h9"]);
  expect(loads).toEqual(["/"]);
});

it("no answer already on its way takes the new HQ off this phone", async () => {
  let answer = (_: [number, unknown]) => {};
  site.logInAs(ALEX);
  site.answers["/api/me"] = new Promise((r) => (answer = r));
  await site.open("/hq/new");
  type("HQ name", "Night Shift");
  await send();
  await act(async () => answer([200, ALEX]));
  await settle();
  expect(keptHqs()).toEqual(["h1", "h9"]);
});

it("refuses an empty name, and one longer than allowed can't be typed", async () => {
  await openPage();
  expect(box("HQ name").maxLength).toBe(LIMITS.hqName);
  type("HQ name", "   ");
  await send();
  expect(problem()).toBe("Enter a name for your HQ.");
  expect(box("HQ name").getAttribute("aria-invalid")).toBe("true");
  expect(site.requests).toEqual([]);
  type("HQ name", "N");
  expect(box("HQ name").getAttribute("aria-invalid")).toBeNull();
  type("HQ name", " ");
  expect(box("HQ name").getAttribute("aria-invalid")).toBe("true");
});

it("the photo can be changed and removed, and none is kept in memory", async () => {
  const { router } = await openPage();
  await pick();
  await pick("Change photo");
  expect(preview()).toBe("blob:2");
  expect(revoked).toEqual(["blob:1"]);
  await press("Remove photo");
  expect(preview()).toBeUndefined();
  expect(revoked).toEqual(["blob:1", "blob:2"]);
  await pick();
  await act(async () => void (await router.navigate("/tools")));
  expect(revoked).toEqual(["blob:1", "blob:2", "blob:3"]);
});

it("Remove photo takes away what was said about a file that is no picture", async () => {
  await openPage();
  await pick();
  await pick("Change photo", undefined, 0);
  expect(problem()).toBe(COULD_NOT_READ_PHOTO);
  await press("Remove photo");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("waits for a photo that is still being read", async () => {
  await openPage();
  type("HQ name", "Night Shift");
  await pick();
  await press("Remove photo");
  let read = (_: unknown) => {};
  vi.stubGlobal("createImageBitmap", () => new Promise((r) => (read = r)));
  fireEvent.change(screen.getByLabelText("Add photo"), { target: { files: [new File(["x"], "big.png", { type: "image/png" })] } });
  await settle();
  expect(sendButton()).toBeDisabled();
  fireEvent.submit(document.querySelector("form")!);
  await settle();
  expect(site.requests).toEqual([]);
  await act(async () => read({ width: 10, height: 10, close: () => {} }));
  await settle();
  await send();
  expect(site.requests).toEqual(["POST /api/hq", "POST /api/hq/h9/covers", "PUT /api/hq/h9"]);
});

it("two presses create one HQ", async () => {
  await openPage();
  type("HQ name", "Night Shift");
  fireEvent.submit(document.querySelector("form")!);
  fireEvent.submit(document.querySelector("form")!);
  await settle();
  expect(created()).toBe(1);
});

describe("when the photo fails", () => {
  const withPhoto = async (me?: Me) => {
    const opened = await openPage(me);
    type("HQ name", "Night Shift");
    await pick();
    await send();
    return opened;
  };

  it("a second try that couldn't reach the site says it needs a connection", async () => {
    site.answers["/api/hq/h9/covers"] = NO_SIGNAL;
    await withPhoto();
    expect(problem()).toBe("Your HQ was created, but its photo couldn't be added.");
    await press("Try the photo again");
    expect(problem()).toBe("You need a connection to add the photo.");
    site.answers["/api/hq/h9/covers"] = SERVER_FAILED;
    await press("Try the photo again");
    expect(problem()).toBe("Your HQ was created, but its photo couldn't be added.");
  });

  it("when that is because the internet went, it says so too", async () => {
    site.answers["/api/hq/h9/covers"] = NO_SIGNAL;
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await withPhoto();
    expectScreen("Night Shift is ready", "changed");
    expect(screen.getByText("No internet")).toBeInTheDocument();
  });

  it("a photo that fails to upload still leaves the new HQ, and says so", async () => {
    site.answers["/api/hq/h9/covers"] = SERVER_FAILED;
    const { loads } = await withPhoto();
    expect(loads).toEqual([]);
    expectScreen("Night Shift is ready", "changed");
    expect(document.body).toHaveTextContent(/photo/);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(preview()).toBe("blob:1");
    site.answers["/api/hq/h9/covers"] = [201, { id: "c9" }];
    await press("Try the photo again");
    expect(created()).toBe(1);
    expect(site.requests.at(-1)).toBe("PUT /api/hq/h9");
    expect(loads).toEqual(["/"]);
  });

  it.each([["uploading", "/api/hq/h9/covers"], ["setting", "/api/hq/h9"]])("opens the HQ without it (%s)", async (_what, path) => {
    site.answers[path] = NO_SIGNAL;
    const { loads } = await withPhoto(ALEX);
    await press("Open Night Shift");
    expect(created()).toBe(1);
    expect(loads).toEqual(["/"]);
    expect(rememberedHq()).toBe("h9");
  });
});

describe("when creating fails", () => {
  it("keeps everything entered, and can be sent again", async () => {
    site.answers["/api/hq"] = [400, { message: "That name can't be used." }];
    const { loads } = await openPage();
    type("HQ name", "Night Shift");
    await pick();
    await send();
    expect(problem()).toBe("That name can't be used.");
    expect(box("HQ name").value).toBe("Night Shift");
    expect(preview()).toBe("blob:1");
    site.answers["/api/hq"] = [201, NEW_HQ];
    await send();
    expect(loads).toEqual(["/"]);
  });

  it("without a connection nothing was sent, and it says so", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    site.answers["/api/hq"] = NO_SIGNAL;
    await openPage();
    type("HQ name", "Night Shift");
    await send();
    expect(problem()).toBe("You need a connection to create an HQ.");
  });
});

describe.each<[string, Answer]>([["no answer came", NO_SIGNAL], ["the site failed", SERVER_FAILED]])("when it can't tell whether the HQ was made: %s", (_what, lost) => {
  const MADE: Me = { ...ALEX, hqs: [...ALEX.hqs, { id: "h9", name: "Night Shift", cover: "", role: "owner" }] };
  const sendAndLose = async (thenMe: Answer) => {
    const opened = await openPage(ALEX);
    type("HQ name", " Night Shift ");
    site.answers["/api/hq"] = lost;
    site.answers["/api/me"] = thenMe;
    await send();
    return opened;
  };

  it("goes on with it when it was", async () => {
    const { loads } = await sendAndLose([200, MADE]);
    expect(created()).toBe(1);
    expect(loads).toEqual(["/"]);
    expect(rememberedHq()).toBe("h9");
  });

  it("offers to send again when it wasn't", async () => {
    await sendAndLose([200, ALEX]);
    expect(problem()).toMatch(/wasn't created/);
    expect(sendButton()).toHaveTextContent("Create HQ");
    expect(box("HQ name").value).toBe(" Night Shift ");
    site.answers["/api/hq"] = [201, NEW_HQ];
    await send();
    expect(created()).toBe(2);
  });

  it("says it can't tell when that can't be found out, and looks before it sends again", async () => {
    const { loads } = await sendAndLose(NO_SIGNAL);
    expect(problem()).toMatch(/can't tell/i);
    expect(sendButton()).toHaveTextContent("Check again");
    await send();
    expect(created()).toBe(1);
    site.answers["/api/me"] = [200, MADE];
    await send();
    expect(created()).toBe(1);
    expect(loads).toEqual(["/"]);
  });

  it("isn't misled by an HQ of the same name from before", async () => {
    const before: Me = { ...ALEX, hqs: [...ALEX.hqs, { id: "h5", name: "Night Shift", cover: "", role: "owner" }] };
    await openPage(before);
    type("HQ name", "Night Shift");
    site.answers["/api/hq"] = lost;
    await send();
    expect(problem()).toMatch(/wasn't created/);
  });
});

describe("someone else logged in on this phone in another tab", () => {
  it("creates nothing with their login", async () => {
    const { loads } = await openPage();
    type("HQ name", "Night Shift");
    beaLogsIn(site);
    await send();
    expect(site.requests).toEqual([]);
    expect(loggedOutShown()).toBe(true);
    expect(loads).toEqual([]);
    expect(keptPerson()).toBe("Bea");
  });

  it("theirs says nothing about a try whose answer was lost", async () => {
    const { loads } = await openPage();
    type("HQ name", "Night Shift");
    site.answers["/api/hq"] = NO_SIGNAL;
    beaLogsIn(site, { stored: false });
    await send();
    expect(document.querySelector("form [role=alert]")?.textContent).toBe("You've been logged out.");
    expect(loggedOutShown()).toBe(true);
    await send();
    expect(created()).toBe(1);
    expect(loads).toEqual([]);
  });

  it("while it was being created: its photo isn't sent with their login", async () => {
    const answer = later();
    site.answers["/api/hq"] = answer.waits;
    await openPage();
    type("HQ name", "Night Shift");
    await pick();
    await send();
    beaLogsIn(site);
    await answer.answer(201, NEW_HQ);
    expect(site.requests).toEqual(["POST /api/hq"]);
    expect(loggedOutShown()).toBe(true);
  });
});

describe("a phone that can't keep which HQ to open", () => {
  it("opens the site, which opens the only HQ by itself", async () => {
    const { loads } = await openPage();
    fillStorage();
    type("HQ name", "Night Shift");
    await send();
    expect(loads).toEqual(["/"]);
  });

  it("says so when there is another HQ", async () => {
    const { loads } = await openPage(ALEX);
    fillStorage();
    type("HQ name", "Night Shift");
    await send();
    expect(loads).toEqual([]);
    expect(title()).toBe("Night Shift is ready");
    expect(problem()).toMatch(/couldn't switch/);
    await press("Open Night Shift");
    expect(created()).toBe(1);
    expect(loads).toEqual([]);
  });
});

it("an answer that comes after leaving the page takes nobody anywhere, and the HQ is in the list", async () => {
  let answer = (_: [number, unknown]) => {};
  site.answers["/api/hq"] = new Promise((r) => (answer = r));
  const { loads, router } = await openPage(ALEX);
  type("HQ name", "Night Shift");
  await send();
  await act(async () => void (await router.navigate("/tools")));
  await act(async () => answer([201, NEW_HQ]));
  await settle();
  expect(loads).toEqual([]);
  expect(keptHqs()).toEqual(["h1", "h9"]);
  expect(rememberedHq()).toBe("h1");
});

it.each([["without a photo", false], ["with a photo", true]])("an answer that comes on another page, after an HQ was lost, leaves that page as it is (%s)", async (_what, withPhoto) => {
  let answer = (_: [number, unknown]) => {};
  const { loads, router } = await openPage(ALEX);
  type("HQ name", "Night Shift");
  if (withPhoto) await pick();
  site.answers["/api/hq"] = new Promise((r) => (answer = r));
  await send();
  await act(async () => void (await router.navigate("/songs/new")));
  await settle();
  await loseHq(site);
  type("Title", "New song");
  await act(async () => answer([201, NEW_HQ]));
  await settle();
  expect(lossShown()).toBe(true);
  expect(box("Title").value).toBe("New song");
  expect(loads).toEqual([]);
  await press("Continue");
  await answerQuestion("Leave without saving");
  expect(loads).toEqual(["/"]);
  expect(keptHqs()).toEqual(["h9"]);
});

it("on this page after an HQ was lost: opens the new one", async () => {
  const { loads } = await openPage(ALEX);
  await loseHq(site);
  type("HQ name", "Night Shift");
  await pick();
  await send();
  expect(loads).toEqual(["/"]);
  expect(rememberedHq()).toBe("h9");
  expect(keptHqs()).toEqual(["h9"]);
});

it("the same on a phone that can't keep the choice: the site opens the only HQ left", async () => {
  const { loads } = await openPage(ALEX);
  await loseHq(site);
  fillStorage();
  type("HQ name", "Night Shift");
  await send();
  expect(loads).toEqual(["/"]);
});

it("Cancel goes back to the site", async () => {
  await openPage();
  expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/");
});
