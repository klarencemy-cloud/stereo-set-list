import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HqDetails, InviteView, Me } from "../../src/shared/hq";
import { ALEX, INVITE_ENDED, LOGGED_OUT, NO_SIGNAL, SERVER_FAILED, beaLogsIn, box, expectScreen, fillStorage, keptPerson, loggedOutShown, loginSite, loseHq, lossShown, press, rememberedHq, send, settle, title, type, type Answer } from "./loginSite";
import { answer as answerQuestion } from "./question";

const CODE = "K7QM-42XP";
const LOOK = `/api/invites/${CODE}`;
const JOIN = `${LOOK}/join`;
const INVITE: InviteView = { hqId: "h9", hqName: "Night Shift", invitedBy: "Marco", members: 4, hasCover: true };
const JOINED: HqDetails = { id: "h9", name: "Night Shift", cover: "", role: "member", members: [], invite: null };
const NOBODYS: Me = { ...ALEX, hqs: [] };

let site: ReturnType<typeof loginSite>;
beforeEach(() => {
  site = loginSite();
  site.answers[LOOK] = [200, INVITE];
  site.answers[JOIN] = [200, JOINED];
  site.answers["/api/hq/h1/gigs"] = [200, []];
});
afterEach(() => vi.unstubAllGlobals());

const openInvite = (me: Me | null = ALEX) => {
  if (me) site.logInAs(me);
  if (!me?.hqs.length) localStorage.removeItem("stereo-set:hq");
  return site.open(`/join/${CODE}`);
};
const joins = () => site.requests.filter((r) => r === `POST ${JOIN}`).length;
const welcome = () => sessionStorage.getItem("stereo-set:welcome");
const keptHqs = () => (JSON.parse(localStorage.getItem("stereo-set:me")!) as Me).hqs.map((hq) => hq.id);
const press2 = (name: string) => {
  const button = screen.getByRole("button", { name });
  fireEvent.click(button);
  fireEvent.click(button);
};

describe("typing a code", () => {
  it("a typed code in small letters without the dash opens the invite page", async () => {
    site.logInAs(ALEX);
    const { router } = await site.open("/join");
    expectScreen("Enter your invite code", "first");
    type("Invite code", " k7qm42xp ");
    await send();
    expect(router.state.location.pathname).toBe(`/join/${CODE}`);
    expectScreen("Join Night Shift?", "changed");
  });

  it.each([" ", "k7qm", "K7QM-42X0"])("one that can't be a code (%j) is refused in place", async (typed) => {
    site.logInAs(ALEX);
    const { router } = await site.open("/join");
    type("Invite code", typed);
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("8 letters and numbers");
    expect(box("Invite code").value).toBe(typed);
    expect(router.state.location.pathname).toBe("/join");
    expect(site.sent).toEqual([]);
  });

  it("works logged out too", async () => {
    await site.open("/join");
    type("Invite code", CODE);
    await send();
    expect(title()).toBe("Join Night Shift?");
  });
});

describe("logged in", () => {
  it("joining opens that HQ", async () => {
    const { loads } = await openInvite();
    expectScreen("Join Night Shift?", "changed");
    expect(document.body).toHaveTextContent("Marco invited you");
    expect(document.body).toHaveTextContent("4 members");
    expect(document.querySelector(".hq-banner img")).toHaveAttribute("src", `${LOOK}/photo`);
    expect(screen.getByRole("link", { name: "Not now" })).toHaveAttribute("href", "/");
    expect(joins()).toBe(0);
    await press("Join Night Shift");
    expect(joins()).toBe(1);
    expect(loads).toEqual(["/"]);
    expect(rememberedHq()).toBe("h9");
    expect(keptHqs()).toEqual(["h1", "h9"]);
    expect(welcome()).toBe("h9");
  });

  it("two presses join and load once", async () => {
    const { loads } = await openInvite();
    press2("Join Night Shift");
    await settle();
    expect(joins()).toBe(1);
    expect(loads).toEqual(["/"]);
  });

  it("counts one member, and shows a letter for a band with no photo", async () => {
    site.answers[LOOK] = [200, { ...INVITE, members: 1, hasCover: false }];
    await openInvite();
    expect(screen.getByText("1 member")).toBeInTheDocument();
    expect(document.querySelector(".hq-banner img")).toBeNull();
  });

  it("someone already in the HQ is taken straight into it", async () => {
    site.answers[LOOK] = [200, { ...INVITE, hqId: "h2" }];
    const { loads } = await openInvite({ ...ALEX, hqs: [...ALEX.hqs, { id: "h2", name: "Night Shift", cover: "", role: "member" }] });
    expect(loads).toEqual(["/"]);
    expect(rememberedHq()).toBe("h2");
    expect(joins()).toBe(0);
    expect(welcome()).toBeNull();
  });

  it("just goes home when that HQ is open already", async () => {
    site.answers[LOOK] = [200, { ...INVITE, hqId: "h1" }];
    const { loads, router } = await openInvite();
    expect(router.state.location.pathname).toBe("/");
    expect(loads).toEqual([]);
  });

  it("asks to join when this phone's list still names an HQ they were taken out of", async () => {
    site.logInAs({ ...ALEX, hqs: [...ALEX.hqs, { id: "h9", name: "Night Shift", cover: "", role: "member" }] });
    site.answers["/api/me"] = [200, ALEX];
    const { loads } = await site.open(`/join/${CODE}`);
    expect(title()).toBe("Join Night Shift?");
    expect(loads).toEqual([]);
  });

  it("already in, on a phone that can't keep the choice: says so, once", async () => {
    site.answers[LOOK] = [200, { ...INVITE, hqId: "h2" }];
    site.logInAs({ ...ALEX, hqs: [...ALEX.hqs, { id: "h2", name: "Night Shift", cover: "", role: "member" }] });
    fillStorage();
    const { loads } = await site.open(`/join/${CODE}`);
    expect(title()).toBe("You're in Night Shift");
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't switch/);
    expect(loads).toEqual([]);
  });

  it.each<[string, Me, string[]]>([["with another HQ", ALEX, []], ["with none", NOBODYS, ["/"]]])("joined on a phone that can't keep the choice, %s", async (_what, me, expected) => {
    const { loads } = await openInvite(me);
    fillStorage();
    await press("Join Night Shift");
    expect(loads).toEqual(expected);
    if (expected.length) return;
    expect(title()).toBe("You're in Night Shift");
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't switch/);
    expect(welcome()).toBeNull();
  });

  it("the invite can end before the press", async () => {
    await openInvite();
    site.answers[JOIN] = INVITE_ENDED;
    await press("Join Night Shift");
    expectScreen("This invite has ended", "changed");
  });

  it("a lost answer can be tried again", async () => {
    const { loads } = await openInvite();
    site.answers[JOIN] = NO_SIGNAL;
    await press("Join Night Shift");
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to join.");
    site.answers[JOIN] = [200, JOINED];
    await press("Join Night Shift");
    expect(loads).toEqual(["/"]);
  });

  it("someone else logged in here in another tab: nothing is sent with their login, however often it is pressed", async () => {
    const { loads } = await openInvite();
    beaLogsIn(site);
    await press("Join Night Shift");
    await press("Join Night Shift");
    expect(joins()).toBe(0);
    expect(loggedOutShown()).toBe(true);
    expect(loads).toEqual([]);
  });

  it("the page load after that joins as them", async () => {
    beaLogsIn(site);
    const { loads } = await site.open(`/join/${CODE}`);
    await press("Join Night Shift");
    expect(joins()).toBe(1);
    expect(loads).toEqual(["/"]);
    expect(keptPerson()).toBe("Bea");
  });

  it("names nobody when the site doesn't know who invited them", async () => {
    site.answers[LOOK] = [200, { ...INVITE, invitedBy: "" }];
    await openInvite();
    expect(document.querySelector(".invited-by b")).toHaveTextContent(/^You're invited$/);
  });

  it("logged out meanwhile: shows how to log in and join", async () => {
    await openInvite();
    site.answers[JOIN] = LOGGED_OUT;
    site.answers["/api/me"] = LOGGED_OUT;
    await press("Join Night Shift");
    expect(screen.getByRole("button", { name: "Log in to join" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join Night Shift" })).toBeNull();
  });

  it("an answer that comes after leaving the page takes nobody anywhere, and the HQ is in the list", async () => {
    let answer = (_: [number, unknown]) => {};
    const { loads, router } = await openInvite();
    site.answers[JOIN] = new Promise((r) => (answer = r));
    await press("Join Night Shift");
    await act(async () => void (await router.navigate("/tools")));
    await act(async () => answer([200, JOINED]));
    await settle();
    expect(loads).toEqual([]);
    expect(keptHqs()).toEqual(["h1", "h9"]);
    expect(welcome()).toBeNull();
  });
});

it("an answer that comes on another page, after an HQ was lost, leaves that page as it is", async () => {
  let answer = (_: [number, unknown]) => {};
  const { loads, router } = await openInvite();
  site.answers[JOIN] = new Promise((r) => (answer = r));
  await press("Join Night Shift");
  await act(async () => void (await router.navigate("/songs/new")));
  await settle();
  await loseHq(site);
  type("Title", "New song");
  await act(async () => answer([200, JOINED]));
  await settle();
  expect(lossShown()).toBe(true);
  expect(box("Title").value).toBe("New song");
  expect(loads).toEqual([]);
  await press("Continue");
  await answerQuestion("Leave without saving");
  expect(loads).toEqual(["/"]);
  expect(keptHqs()).toEqual(["h9"]);
});

describe("logged out", () => {
  it("shows the invite first, then the form", async () => {
    await openInvite(null);
    expect(title()).toBe("Join Night Shift?");
    expect(document.body).toHaveTextContent("Marco invited you");
    await press("Sign up to join");
    expect(title()).toBe("Sign up");
    expect(document.body).toHaveTextContent("You're joining Night Shift.");
    expect(document.querySelector(".note img")).toHaveAttribute("src", `${LOOK}/photo`);
  });

  it("shows a letter over the form for a band with no photo", async () => {
    site.answers[LOOK] = [200, { ...INVITE, hasCover: false }];
    await openInvite(null);
    await press("Log in to join");
    expect(document.querySelector(".note img")).toBeNull();
    expect(document.querySelector(".note .hq-photo")).toHaveTextContent(/^N$/);
  });

  it("logs in at this same address, and takes the press then", async () => {
    const { loads } = await openInvite(null);
    await press("Log in to join");
    expect(title()).toBe("Log in");
    type("Email", "alex@example.com");
    type("Password", "correct horse");
    site.answers["/api/me"] = [200, NOBODYS];
    await send();
    expect(loads).toEqual([`/join/${CODE}`]);
    expect(joins()).toBe(0);
  });

  it("the invite page tells people inside Messenger or Facebook to open Chrome or Safari", async () => {
    const { router } = await openInvite(null);
    expect(document.body).toHaveTextContent("Opened this inside Messenger or Facebook? Open it in Chrome or Safari first, or Google login may not work.");
    router.dispose();
  });

  it("isn't told so once logged in", async () => {
    await openInvite();
    expect(document.body).not.toHaveTextContent("Messenger");
  });

  it("an email passed along goes straight to the login form, once", async () => {
    const { router } = await site.open("/tools");
    await act(async () => void (await router.navigate(`/join/${CODE}`, { state: { email: "alex@example.com" } })));
    await settle();
    expect(title()).toBe("Log in");
    expect(box("Email").value).toBe("alex@example.com");
    expect(router.state.location.state).toBeNull();
  });

  it.each<[string, Answer]>([["ended", INVITE_ENDED], ["can't be looked up", NO_SIGNAL]])("the email isn't kept when the invite %s", async (_what, answer) => {
    site.answers[LOOK] = answer;
    const { router } = await site.open("/tools");
    await act(async () => void (await router.navigate(`/join/${CODE}`, { state: { email: "alex@example.com" } })));
    await settle();
    expect(router.state.location.state).toBeNull();
  });
});

describe("an invite that can't be shown", () => {
  it.each<[string, Me | null]>([["logged in", ALEX], ["logged out", null]])("an ended invite says This invite has ended (%s)", async (_what, me) => {
    site.answers[LOOK] = INVITE_ENDED;
    await openInvite(me);
    expectScreen("This invite has ended", "changed");
    expect(screen.getByRole("link", { name: "Enter another code" })).toHaveAttribute("href", "/join");
    expect(screen.getByRole("link", { name: me ? "Back" : "Log in or sign up" })).toHaveAttribute("href", "/");
  });

  it("one that can't be a code isn't asked about", async () => {
    site.logInAs(ALEX);
    await site.open("/join/nonsense");
    expect(title()).toBe("This invite has ended");
    expect(site.sent).toEqual([]);
  });

  it.each<[string, Answer]>([["no signal", NO_SIGNAL], ["a server failure", SERVER_FAILED]])("%s is not an ended invite, and can be tried again", async (_what, answer) => {
    site.answers[LOOK] = answer;
    await openInvite();
    expect(title()).not.toMatch(/ended/);
    expect(document.querySelector("main")).not.toHaveTextContent(/ended/);
    site.answers[LOOK] = [200, INVITE];
    await press("Try again");
    expect(title()).toBe("Join Night Shift?");
  });

  it("an answer about one code never shows for another", async () => {
    let answer = (_: [number, unknown]) => {};
    site.answers[LOOK] = new Promise((r) => (answer = r));
    site.answers["/api/invites/ABCD-EFGH"] = [200, { ...INVITE, hqName: "Garage" }];
    const { router } = await openInvite();
    await act(async () => void (await router.navigate("/join/ABCD-EFGH")));
    await settle();
    await act(async () => answer([200, INVITE]));
    await settle();
    expect(title()).toBe("Join Garage?");
  });
});
