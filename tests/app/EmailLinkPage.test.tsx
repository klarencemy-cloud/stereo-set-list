import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALEX, type Answer, LINK_ENDED, NO_SIGNAL, SERVER_FAILED, box, expectScreen, fillSilently, keptPerson, loginSite, press, send, sendButton, settle, title, type } from "./loginSite";

let site: ReturnType<typeof loginSite>;
beforeEach(() => void (site = loginSite()));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CONFIRM = "/confirm?from=email&token_hash=secret-token";
const RESET = "/new-password?from=email&token_hash=secret-token";
const PAGES = [
  { path: CONFIRM, label: "Password", api: "/api/auth/confirm", heading: "Finish signing up", noSignal: "You need a connection to finish signing up." },
  { path: RESET, label: "New password", api: "/api/auth/reset", heading: "Choose a new password", noSignal: "You need a connection to save your new password." },
];

describe.each(PAGES)("$heading", ({ path, label, api, heading, noSignal }) => {
  it("opening an email link uses nothing until the button is pressed", async () => {
    await site.open(path);
    expect(title()).toBe(heading);
    expect(site.sent).toEqual([]);
    type(label, "secret-words");
    site.answers["/api/me"] = [200, ALEX];
    await send();
    expect(site.sent).toEqual([{ path: api, body: { tokenHash: "secret-token", password: "secret-words" } }]);
    expect(keptPerson()).toBe("Alex");
  });

  it("a password under 8 characters is refused before sending", async () => {
    await site.open(path);
    type(label, "x".repeat(7));
    await send();
    expect(site.sent).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("Use 8 to 72 characters.");
    expect(box(label)).toHaveValue("x".repeat(7));
  });

  it("password boxes have the right autocomplete", async () => {
    await site.open(path);
    expect(box(label)).toHaveAttribute("autocomplete", "new-password");
  });

  it("without signal keeps the password typed, and can be tried again", async () => {
    site.answers[api] = NO_SIGNAL;
    await site.open(path);
    type(label, "secret-words");
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(noSignal);
    expect(box(label)).toHaveValue("secret-words");
    expect(sendButton()).toBeEnabled();
  });

  it("a server failure points to Forgot password?, since the link may be used up", async () => {
    site.answers[api] = SERVER_FAILED;
    await site.open(path);
    type(label, "secret-words");
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("this link may be used up");
    expect(box(label)).toHaveValue("secret-words");
    await press("Forgot password?");
    type("Email", "alex@example.com");
    await send();
    expect(site.sent.at(-1)).toEqual({ path: "/api/auth/forgot", body: { email: "alex@example.com" } });
  });

  it("opens the page anew when the site can't say who that is", async () => {
    const { loads } = await site.open(path);
    type(label, "secret-words");
    site.answers["/api/me"] = NO_SIGNAL;
    await send();
    expect(loads).toEqual(["/"]);
    expect(sendButton()).toBeDisabled();
  });

  it("logs in whoever the link belongs to, also over someone else", async () => {
    localStorage.setItem("stereo-set:me", JSON.stringify({ ...ALEX, id: "B", displayName: "Bea" }));
    site.answers["/api/me"] = [200, { ...ALEX, id: "B", displayName: "Bea" }];
    const { loads } = await site.open(path);
    expect(title()).toBe(heading);
    type(label, "secret-words");
    site.answers["/api/me"] = [200, ALEX];
    await send();
    expect(keptPerson()).toBe("Alex");
    expect(loads).toEqual(["/"]);
  });

  it("sends a password the page wasn't told about, and keeps it", async () => {
    site.answers[api] = SERVER_FAILED;
    await site.open(path);
    fillSilently(label, "secret-words");
    await send();
    expect(site.sent).toEqual([{ path: api, body: { tokenHash: "secret-token", password: "secret-words" } }]);
    expect(box(label)).toHaveValue("secret-words");
  });

  it.each<[string, Answer]>([
    ["a server failure", SERVER_FAILED],
    ["an ended link", LINK_ENDED],
    ["a lost answer", NO_SIGNAL],
    ["success", [204]],
  ])("never keeps or logs what the link carries: %s", async (_what, answer) => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((how) => vi.spyOn(console, how).mockImplementation(() => {}));
    site.answers[api] = answer;
    await site.open(path);
    type(label, "secret-words");
    await send();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/secret/);
    // An Error is {} to JSON.stringify.
    const words = (logged: unknown) => [String(logged), JSON.stringify(logged), ...(logged instanceof Error ? [logged.message, logged.stack] : [])];
    expect(logs.flatMap((log) => log.mock.calls.flat().flatMap(words)).join("\n")).not.toMatch(/secret/);
  });
});

describe("where finishing signing up leads", () => {
  it.each([
    ["&join=K7QM-42XP", "/join/K7QM-42XP"],
    ["&join=k7qm42xp", "/join/K7QM-42XP"],
    ["&join=../account", "/"],
    ["", "/"],
  ])("with %s: %s", async (join, to) => {
    const { loads } = await site.open(CONFIRM + join);
    type("Password", "secret-words");
    site.answers["/api/me"] = [200, ALEX];
    await send();
    expect(loads).toEqual([to]);
  });
});

describe("an ended link offers a new one", () => {
  const ENDED = "This link has ended";

  it.each([
    ["used or too old", CONFIRM + "&join=K7QM-42XP"],
    ["with nothing in it", "/confirm?from=email&join=K7QM-42XP"],
  ])("to finish signing up: %s", async (what, path) => {
    site.answers["/api/auth/confirm"] = LINK_ENDED;
    const { router } = await site.open(path);
    if (what === "used or too old") {
      expect(screen.getByRole("main")).toHaveTextContent("Type the password you want to use.");
      type("Password", "secret-words");
      await send();
    }
    expect(title()).toBe(ENDED);
    type("Email", "alex@example.com");
    await send();
    expect(site.sent.at(-1)).toEqual({ path: "/api/auth/resend", body: { email: "alex@example.com", join: "K7QM-42XP" } });
    expect(title()).toBe("Check your email");
    await press("Use a different email");
    expect(title()).toBe(ENDED);
    // Someone who had finished gets no email: logging in is what is left, still on the invite.
    await press("Log in");
    expect(router.state.location.pathname).toBe("/join/K7QM-42XP");
  });

  it.each([["used or too old", RESET], ["with nothing in it", "/new-password"]])("to choose a password: %s", async (what, path) => {
    site.answers["/api/auth/reset"] = LINK_ENDED;
    await site.open(path);
    if (what === "used or too old") {
      type("New password", "secret-words");
      await send();
    }
    expect(title()).toBe(ENDED);
    type("Email", "alex@example.com");
    await send();
    expect(site.sent.at(-1)).toEqual({ path: "/api/auth/forgot", body: { email: "alex@example.com" } });
    expect(screen.getByRole("status")).toHaveTextContent("If that email has an account, a link is on its way");
  });

  it("asking for one without signal keeps the email", async () => {
    site.answers["/api/auth/resend"] = NO_SIGNAL;
    await site.open("/confirm");
    type("Email", "alex@example.com");
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to send the link.");
    expect(box("Email")).toHaveValue("alex@example.com");
  });
});

describe("a link that an earlier press may have used up", () => {
  const twice = async (first: Answer, path = CONFIRM) => {
    site.answers["/api/auth/confirm"] = site.answers["/api/auth/reset"] = first;
    await site.open(path);
    type(path === CONFIRM ? "Password" : "New password", "secret-words");
    await send();
    site.answers["/api/auth/confirm"] = site.answers["/api/auth/reset"] = LINK_ENDED;
    await send();
    expect(title()).toBe("This link has ended");
    type("Email", "alex@example.com");
    await send();
    return site.sent.at(-1)!.path;
  };

  // A new link to finish signing up never comes to someone who has.
  it.each([["a server failure", SERVER_FAILED], ["a lost answer", NO_SIGNAL]])("offers one to set a password: %s", async (_what, first) => {
    expect(await twice(first)).toBe("/api/auth/forgot");
    expect(screen.getByRole("main")).toHaveTextContent("You may already be signed up. Enter your email and we'll send a link to set your password.");
    expect(screen.getByRole("status")).toHaveTextContent("If that email has an account, a link is on its way");
  });

  it("not when there was no signal to send it with", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValueOnce(false);
    expect(await twice(NO_SIGNAL)).toBe("/api/auth/resend");
  });

  it("nor when the site refused it", async () => {
    expect(await twice([429, { message: "Too many tries.", code: "too-many" }])).toBe("/api/auth/resend");
  });

  it("says nothing of signing up when choosing a new password", async () => {
    expect(await twice(SERVER_FAILED, RESET)).toBe("/api/auth/forgot");
    expect(screen.getByRole("main")).not.toHaveTextContent("signed up");
  });
});

describe("someone already logged in", () => {
  it.each([["K7QM-42XP", "/join/K7QM-42XP"], ["nonsense", "/"]])("is led on to the invite the link came with (%s)", async (code, to) => {
    site.answers["/api/me"] = [200, ALEX];
    site.answers["/api/auth/confirm"] = LINK_ENDED;
    await site.open(`${CONFIRM}&join=${code}`);
    type("Password", "secret-words");
    await send();
    expect(screen.getByRole("link", { name: "Open the site" })).toHaveAttribute("href", to);
  });

  it("is told so by an ended link to finish signing up, with a way on", async () => {
    site.answers["/api/me"] = [200, ALEX];
    site.answers["/api/auth/confirm"] = LINK_ENDED;
    await site.open(CONFIRM);
    type("Password", "secret-words");
    await send();
    expect(title()).toBe("This link has ended");
    expect(screen.getByRole("main")).toHaveTextContent("You're already logged in.");
    expect(screen.getByRole("link", { name: "Open the site" })).toHaveAttribute("href", "/");
    // "We sent a link" could be untrue.
    expect(screen.queryByLabelText("Email")).toBeNull();
  });
});

describe("going to log in keeps the email typed, out of the address", () => {
  const arrived = (router: Awaited<ReturnType<typeof site.open>>["router"], path: string) => {
    expect(router.state.location).toMatchObject({ pathname: path, search: "", hash: "" });
    expect(box("Email")).toHaveValue("alex@example.com");
    // Nor in the browser's history, where whoever logs in next could meet it.
    expect(router.state.location.state).toBeNull();
  };

  it("from an ended link", async () => {
    const { router } = await site.open("/confirm");
    type("Email", "alex@example.com");
    await press("Log in");
    arrived(router, "/");
  });

  it("from Check your email", async () => {
    const { router } = await site.open("/confirm");
    type("Email", "alex@example.com");
    await send();
    await press("Log in");
    arrived(router, "/");
  });

  it("from asking for a new password", async () => {
    const { router } = await site.open("/new-password");
    type("Email", "alex@example.com");
    await press("Back to log in");
    arrived(router, "/");
  });
});

it("each screen has its name in the tab, and takes the focus when it comes in place of another", async () => {
  site.answers["/api/auth/confirm"] = SERVER_FAILED;
  await site.open(CONFIRM);
  expectScreen("Finish signing up", "first");
  type("Password", "secret-words");
  await send();
  await press("Forgot password?");
  expectScreen("Forgot your password?", "changed");
});

it("so do the ones after an ended link", async () => {
  site.answers["/api/auth/confirm"] = LINK_ENDED;
  await site.open(CONFIRM);
  type("Password", "secret-words");
  await send();
  expectScreen("This link has ended", "changed");
  type("Email", "alex@example.com");
  await send();
  expectScreen("Check your email", "changed");
});

it.each([[RESET, "Choose a new password"], ["/new-password", "This link has ended"], ["/confirm", "This link has ended"]])("%s opens as %s, with the focus left alone", async (path, name) => {
  await site.open(path);
  expectScreen(name, "first");
});

it("a second press while the first is on its way sends nothing more", async () => {
  site.answers["/api/auth/confirm"] = new Promise(() => {});
  await site.open(CONFIRM);
  type("Password", "secret-words");
  fireEvent.submit(document.querySelector("form")!);
  fireEvent.submit(document.querySelector("form")!);
  await settle();
  expect(site.sent).toHaveLength(1);
});
