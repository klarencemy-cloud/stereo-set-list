import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../src/shared/types";
import { ALEX, NO_SIGNAL, SERVER_FAILED, box, expectScreen, fillSilently, keptPerson, loginSite, press, send, sendButton, settle, title, type } from "./loginSite";

let site: ReturnType<typeof loginSite>;
beforeEach(() => void (site = loginSite()));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WRONG = "That email and password don't match. Try again.";
const INVITE = { code: "K7QM-42XP", hqName: "Stereobloc HQ", hasCover: false };
const openInvited = (start?: "login" | "signup") =>
  site.open("/join/K7QM-42XP", async () => {
    const { default: WelcomePage } = await import("../../src/app/pages/WelcomePage");
    return <WelcomePage invite={INVITE} start={start} />;
  });
const google = () => screen.getByRole("link", { name: "Continue with Google" });

function typeLogin(password = "secret-words") {
  type("Email", "alex@example.com");
  type("Password", password);
}
function typeSignup(password = "secret-words") {
  type("Display name", "Alex");
  typeLogin(password);
}

describe("logging in", () => {
  it("a wrong password keeps the email and password typed and shows the message", async () => {
    site.answers["/api/auth/login"] = [400, { message: WRONG, code: "wrong" }];
    await site.open("/");
    typeLogin();
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(WRONG);
    expect(document.querySelector("form")).toHaveAccessibleDescription(WRONG);
    expect(box("Email")).toHaveValue("alex@example.com");
    expect(box("Password")).toHaveValue("secret-words");
    expect(sendButton()).toBeEnabled();
  });

  describe("brings the message and its button into sight", () => {
    let scrolled: unknown[];
    beforeEach(() => {
      scrolled = [];
      Element.prototype.scrollIntoView = function (how) {
        scrolled.push([this, how]);
      };
    });
    afterEach(() => void Reflect.deleteProperty(Element.prototype, "scrollIntoView"));
    const once = () => [sendButton(), screen.getByRole("alert")].map((part) => [part, { block: "nearest" }]);

    it("each time, also when the same comes twice", async () => {
      site.answers["/api/auth/login"] = [400, { message: WRONG, code: "wrong" }];
      await site.open("/");
      typeLogin();
      expect(scrolled).toEqual([]);
      await send();
      expect(scrolled).toEqual(once());
      await send();
      expect(scrolled).toEqual([...once(), ...once()]);
    });

    it("also when the same is refused twice, with nothing sent", async () => {
      await site.open("/?login=signup");
      typeSignup("short");
      await send();
      await send();
      expect(site.sent).toEqual([]);
      expect(scrolled).toEqual([...once(), ...once()]);
    });

    it("also for an error the page opens with", async () => {
      await site.open("/?login=google-failed");
      expect(scrolled.slice(0, 2)).toEqual(once());
    });
  });

  it("reads what the site is for and then the title, and no drawing", async () => {
    await site.open("/");
    const main = screen.getByRole("main");
    const line = within(main).getByText("Your band's gigs, songs and recordings in one place.");
    expect(line.closest("[aria-hidden]")).toBeNull();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(line.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(main.querySelectorAll(".scene :is(svg, .ring-in):not([aria-hidden] *, [aria-hidden])")).toHaveLength(0);
    expect(within(main).queryByRole("img")).toBeNull();
  });

  it.each([
    ["/", "/"],
    ["/gigs/g1?from=x#notes", "/gigs/g1?from=x#notes"],
    ["/?login=google-failed", "/"],
    ["/songs?a=1&login=signup", "/songs?a=1"],
    ["/forgot", "/"],
    // Not another site's address.
    ["//example.com/songs", "//example.com/songs"],
  ])("from %s leads to %s, as whoever the site says it is", async (from, to) => {
    const { loads } = await site.open(from);
    if (from === "/forgot") await press("Back to log in");
    if (from.includes("signup")) await press("Log in");
    typeLogin();
    site.answers["/api/me"] = [200, ALEX];
    await send();
    expect(site.sent).toEqual([{ path: "/api/auth/login", body: { email: "alex@example.com", password: "secret-words" } }]);
    expect(loads).toEqual([to]);
    expect(location.href).toBe(`http://localhost${to}`);
    expect(keptPerson()).toBe("Alex");
  });

  it("still opens the page anew when the site can't say who that is", async () => {
    const { loads } = await site.open("/songs");
    typeLogin();
    site.answers["/api/me"] = NO_SIGNAL;
    await send();
    expect(loads).toEqual(["/songs"]);
    expect(keptPerson()).toBeNull();
    // The page is on its way out: nothing more is sent from it.
    expect(sendButton()).toBeDisabled();
  });

  it("leads to Tools for someone who went there meanwhile", async () => {
    let answer!: (a: [number, unknown]) => void;
    site.answers["/api/auth/login"] = new Promise((done) => (answer = done));
    const { loads, router } = await site.open("/songs");
    typeLogin();
    await send();
    fireEvent.click(screen.getByRole("link", { name: "Tools" }));
    await settle();
    expect(router.state.location.pathname).toBe("/tools");
    // The made-up address doesn't follow the router.
    history.replaceState(null, "", "/tools");
    site.answers["/api/me"] = [200, ALEX];
    answer([204, undefined]);
    await settle();
    expect(loads).toEqual(["/tools"]);
    expect(keptPerson()).toBe("Alex");
  });

  it("sends once, however often it is pressed", async () => {
    let answer!: (a: [number, unknown]) => void;
    site.answers["/api/auth/login"] = new Promise((done) => (answer = done));
    await site.open("/");
    typeLogin();
    fireEvent.submit(document.querySelector("form")!);
    fireEvent.submit(document.querySelector("form")!);
    await settle();
    expect(sendButton()).toBeDisabled();
    // Nor can the other form be opened, and sent, meanwhile.
    expect(screen.getByRole("button", { name: "Sign up" })).toBeDisabled();
    answer([400, { message: WRONG, code: "wrong" }]);
    await settle();
    expect(site.sent).toHaveLength(1);
  });

  it("logging in before confirming shows Check your email with Send it again", async () => {
    site.answers["/api/auth/login"] = [400, { message: "Check your email first. We sent you a link.", code: "unconfirmed" }];
    await site.open("/");
    typeLogin();
    await send();
    expect(title()).toBe("Check your email");
    expect(screen.getByRole("main")).toHaveTextContent("We sent a link to alex@example.com. Open it to finish signing up.");
    await press("Send it again");
    expect(site.sent.at(-1)).toEqual({ path: "/api/auth/resend", body: { email: "alex@example.com" } });
    expect(screen.getByRole("status")).toHaveTextContent("Sent again");
  });

  it.each([
    ["no signal", NO_SIGNAL, "You need a connection to send it again."],
    ["too many", [429, { message: "Too many tries. Wait a few minutes and try again.", code: "too-many" }] as [number, unknown], "Too many tries. Wait a few minutes and try again."],
  ])("Send it again says when it failed: %s", async (_what, answer, message) => {
    site.answers["/api/auth/login"] = [400, { message: "", code: "unconfirmed" }];
    site.answers["/api/auth/resend"] = answer;
    await site.open("/");
    typeLogin();
    await send();
    await press("Send it again");
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByText("Sent again")).toBeNull();
    expect(screen.getByRole("button", { name: "Send it again" })).toBeEnabled();
  });

  it("without signal: You need a connection to log in.", async () => {
    site.answers["/api/auth/login"] = NO_SIGNAL;
    await site.open("/");
    typeLogin();
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to log in.");
    expect(box("Password")).toHaveValue("secret-words");
  });
});

describe("Google", () => {
  it("is a link to our own address", async () => {
    await site.open("/");
    expect(google()).toHaveAttribute("href", "/api/auth/google");
    let left = false;
    const leave = (e: Event) => {
      left = !e.defaultPrevented;
      // This browser can't load pages.
      e.preventDefault();
    };
    window.addEventListener("click", leave, { once: true });
    fireEvent.click(google());
    expect(left).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes nowhere without signal, and says why", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await site.open("/");
    expect(fireEvent.click(google())).toBe(false);
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to log in.");
  });

  it("is off while a log in is being sent", async () => {
    site.answers["/api/auth/login"] = new Promise<never>(() => {});
    await site.open("/");
    expect(google()).not.toHaveAttribute("aria-disabled");
    typeLogin();
    await send();
    expect(google()).toHaveAttribute("aria-disabled", "true");
    expect(fireEvent.click(google())).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("/?login=google-failed says Google login didn't work. Try again, or use your email.", async () => {
    await site.open("/?login=google-failed");
    expect(screen.getByRole("alert")).toHaveTextContent("Google login didn't work. Try again, or use your email.");
    await press("Sign up");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("signing up", () => {
  it("sends what was typed and shows Check your email", async () => {
    await site.open("/?login=signup");
    typeSignup();
    await send();
    expect(site.sent).toEqual([{ path: "/api/auth/signup", body: { email: "alex@example.com", password: "secret-words", displayName: "Alex" } }]);
    expect(title()).toBe("Check your email");
    // An address that has an account gets no email.
    expect(screen.getByRole("main")).toHaveTextContent("Already have an account? Log in");
    await press("Log in");
    expect(box("Email")).toHaveValue("alex@example.com");
  });

  it("a different email goes back to the form, with the rest still typed", async () => {
    await site.open("/?login=signup");
    typeSignup();
    await send();
    await press("Use a different email");
    expect(box("Display name")).toHaveValue("Alex");
    expect(box("Email")).toHaveValue("alex@example.com");
  });

  it("signing up from an invite says You're joining Stereobloc HQ and sends its code", async () => {
    await openInvited("signup");
    expect(screen.getByRole("main")).toHaveTextContent("You're joining Stereobloc HQ. Log in or sign up and you're in.");
    expect(google()).toHaveAttribute("href", "/api/auth/google?join=K7QM-42XP");
    typeSignup();
    await send();
    expect(site.sent.at(-1)).toMatchObject({ path: "/api/auth/signup", body: { join: "K7QM-42XP" } });
    await press("Send it again");
    expect(site.sent.at(-1)).toEqual({ path: "/api/auth/resend", body: { email: "alex@example.com", join: "K7QM-42XP" } });
  });

  it("logging in from an invite stays on it", async () => {
    const { loads } = await openInvited();
    expect(screen.getByRole("main")).toHaveTextContent("You're joining Stereobloc HQ");
    typeLogin();
    site.answers["/api/me"] = [200, ALEX];
    await send();
    expect(loads).toEqual(["/join/K7QM-42XP"]);
  });

  it.each([["x".repeat(7)], ["é".repeat(37)]])("a password the site refuses isn't sent: %s", async (password) => {
    await site.open("/?login=signup");
    typeSignup(password);
    await send();
    expect(site.sent).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("Use 8 to 72 characters.");
    expect(box("Password")).toHaveValue(password);
  });

  it.each([
    ["no signal", NO_SIGNAL, "You need a connection to sign up."],
    ["a server failure", SERVER_FAILED, "Something went wrong"],
  ])("%s keeps everything typed", async (_what, answer, message) => {
    site.answers["/api/auth/signup"] = answer;
    await site.open("/?login=signup");
    typeSignup();
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect([box("Display name").value, box("Email").value, box("Password").value]).toEqual(["Alex", "alex@example.com", "secret-words"]);
  });

  it("the email stays when switching to Log in and back", async () => {
    await site.open("/");
    type("Email", "alex@example.com");
    await press("Sign up");
    expect(box("Email")).toHaveValue("alex@example.com");
    await press("Log in");
    expect(box("Email")).toHaveValue("alex@example.com");
  });

  it("password boxes have the right autocomplete", async () => {
    await site.open("/");
    expect(box("Email")).toHaveAttribute("autocomplete", "username");
    expect(box("Password")).toHaveAttribute("autocomplete", "current-password");
    expect(box("Email")).toHaveAttribute("maxlength", String(LIMITS.email));
    await press("Sign up");
    expect(box("Email")).toHaveAttribute("autocomplete", "username");
    expect(box("Password")).toHaveAttribute("autocomplete", "new-password");
    expect(box("Display name")).toHaveAttribute("maxlength", String(LIMITS.displayName));
  });
});

describe("a forgotten password", () => {
  it("says the same whether or not the email has an account", async () => {
    await site.open("/");
    type("Email", "alex@example.com");
    await press("Forgot password?");
    expect(title()).toBe("Forgot your password?");
    expect(box("Email")).toHaveValue("alex@example.com");
    await send();
    expect(site.sent).toEqual([{ path: "/api/auth/forgot", body: { email: "alex@example.com" } }]);
    expect(screen.getByRole("status")).toHaveTextContent("If that email has an account, a link is on its way");
  });

  it("without signal says so, and nothing about a link", async () => {
    site.answers["/api/auth/forgot"] = NO_SIGNAL;
    await site.open("/forgot");
    type("Email", "alex@example.com");
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to send the link.");
    expect(screen.queryByText(/on its way/)).toBeNull();
  });
});

it("each screen has its name in the tab, and takes the focus when it comes in place of another", async () => {
  site.answers["/api/auth/login"] = [400, { message: "", code: "unconfirmed" }];
  await site.open("/");
  expectScreen("Log in", "first");
  await press("Sign up");
  expectScreen("Sign up", "changed");
  await press("Log in");
  expectScreen("Log in", "changed");
  await press("Forgot password?");
  expectScreen("Forgot your password?", "changed");
  await press("Back to log in");
  expectScreen("Log in", "changed");
  typeLogin();
  await send();
  expectScreen("Check your email", "changed");
  await press("Use a different email");
  expectScreen("Sign up", "changed");
});

it.each([["/?login=signup", "Sign up"], ["/forgot", "Forgot your password?"]])("%s opens as %s, with the focus left alone", async (path, name) => {
  await site.open(path);
  expectScreen(name, "first");
});

describe("boxes filled without telling the page are sent as they are, and stay", () => {
  const EMAIL = "alex@example.com";
  const FILLED = { Email: EMAIL, Password: "secret-words", "Display name": "Alex" };
  it.each<[string, string, (keyof typeof FILLED)[], string, unknown]>([
    ["log in", "/", ["Email", "Password"], "/api/auth/login", { email: EMAIL, password: "secret-words" }],
    ["sign up", "/?login=signup", ["Display name", "Email", "Password"], "/api/auth/signup", { email: EMAIL, password: "secret-words", displayName: "Alex" }],
    ["forgot password", "/forgot", ["Email"], "/api/auth/forgot", { email: EMAIL }],
    ["an ended link", "/confirm", ["Email"], "/api/auth/resend", { email: EMAIL }],
  ])("%s", async (_what, address, labels, path, body) => {
    site.answers[path] = SERVER_FAILED;
    await site.open(address);
    for (const label of labels) fillSilently(label, FILLED[label]);
    await send();
    expect(site.sent).toEqual([{ path, body }]);
    for (const label of labels) expect(box(label)).toHaveValue(FILLED[label]);
  });

  it("the display name", async () => {
    site.answers["/api/me"] = [200, { ...ALEX, displayName: "" }];
    await site.open("/");
    fillSilently("Display name", "Alex");
    site.answers["/api/me"] = SERVER_FAILED;
    await send();
    expect(site.sent).toEqual([{ path: "/api/me", body: { displayName: "Alex" } }]);
    expect(box("Display name")).toHaveValue("Alex");
  });
});

describe("Tools", () => {
  const door = () => ["Log in", "Sign up", "Tools"].map((name) => screen.queryByRole("link", { name })?.getAttribute("href") ?? null);

  it("Tools logged out shows Log in and Sign up", async () => {
    const { router } = await site.open("/tools");
    expect(door()).toEqual(["/", "/?login=signup", null]);
    fireEvent.click(screen.getByRole("link", { name: "Sign up" }));
    await settle();
    expect(router.state.location.search).toBe("?login=signup");
    expect(box("Display name")).toBeInTheDocument();
    // And back.
    expect(door()).toEqual([null, null, "/tools"]);
  });

  it.each([["loading", new Promise<never>(() => {})], ["unreachable", NO_SIGNAL]] as const)("shows neither while %s", async (_what, answer) => {
    site.answers["/api/me"] = answer;
    await site.open("/tools");
    expect(door()).toEqual([null, null, null]);
  });

  it("shows neither to someone logged in", async () => {
    site.answers["/api/me"] = [200, { ...ALEX, hqs: [] }];
    await site.open("/tools");
    expect(door()).toEqual([null, null, null]);
  });
});

describe("the display name", () => {
  const NEW = { ...ALEX, displayName: "", suggestedName: "Alex Google" };
  const TITLE = "What should your band call you?";

  it("starts with Google's, is saved, and leaves the address", async () => {
    site.answers["/api/me"] = [200, NEW];
    const { loads, address } = await site.open("/join/K7QM-42XP");
    expectScreen(TITLE, "first");
    expect(box("Display name")).toHaveValue("Alex Google");
    expect(box("Display name")).toHaveAttribute("maxlength", String(LIMITS.displayName));
    expect(screen.getByRole("main")).toHaveTextContent("Taken from Google. Change it if you like.");
    type("Display name", "Alex");
    site.answers["/api/me"] = [200, ALEX];
    await send();
    expect(site.sent.filter((s) => s.path === "/api/me")).toEqual([{ path: "/api/me", body: { displayName: "Alex" } }]);
    expect(title()).not.toBe(TITLE);
    expect([loads, address()]).toEqual([[], "/join/K7QM-42XP"]);
    expect(keptPerson()).toBe("Alex");
  });

  it("doesn't say Google when there was no name from it", async () => {
    site.answers["/api/me"] = [200, { ...NEW, suggestedName: "" }];
    await site.open("/");
    expect(box("Display name")).toHaveValue("");
    expect(screen.getByRole("main")).not.toHaveTextContent("Google");
  });

  it("without signal keeps what was typed", async () => {
    site.answers["/api/me"] = [200, NEW];
    await site.open("/");
    type("Display name", "Alex");
    site.answers["/api/me"] = NO_SIGNAL;
    await send();
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to save your name.");
    expect(box("Display name")).toHaveValue("Alex");
  });

  it("can be left by logging out", async () => {
    site.answers["/api/me"] = [200, NEW];
    site.answers["/api/auth/logout"] = NO_SIGNAL;
    const { loads } = await site.open("/songs");
    await press("Log out");
    expect(screen.getByRole("alert")).toHaveTextContent("You need a connection to log out.");
    expect(loads).toEqual([]);
    site.answers["/api/auth/logout"] = [204];
    await press("Log out");
    expect(loads).toEqual(["/"]);
    expect(localStorage.getItem("stereo-set:me")).toBeNull();
  });
});
