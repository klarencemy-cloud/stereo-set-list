import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HqSummary, Me } from "../../src/shared/hq";
import { ALEX, LOGGED_OUT, fillStorage, loginSite, press, rememberedHq, settle } from "./loginSite";

const PHOTO = "11111111-1111-4111-8111-111111111111";
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const HQS: HqSummary[] = [
  { id: "h1", name: "Stereobloc HQ", cover: PHOTO, role: "owner" },
  { id: "h2", name: "Night Shift", cover: "", role: "admin" },
  { id: "h3", name: "Garage", cover: "", role: "member" },
];
const PERSON: Me = { ...ALEX, displayName: "marco", hqs: HQS };

let site: ReturnType<typeof loginSite>;
beforeEach(() => {
  site = loginSite();
  site.logInAs(PERSON);
  for (const list of ["gigs", "songs", "tracks"]) site.answers[`/api/hq/h1/${list}`] = [200, []];
});
afterEach(() => vi.unstubAllGlobals());

const switchButton = () => screen.getByRole("button", { name: "Stereobloc HQ. Switch HQ" });
const switcher = () => screen.queryByRole("dialog", { name: "Switch HQ" });
const openSwitcher = () => {
  switchButton().focus();
  fireEvent.click(switchButton());
};
const row = (name: string) => within(switcher()!).getByRole("button", { name: new RegExp(name) });
const choose = async (name: string) => {
  fireEvent.click(row(name));
  await settle();
};

describe("the top bar", () => {
  it("shows the open HQ and leads to the account", async () => {
    await site.open("/songs");
    expect(switchButton()).toHaveTextContent("Stereobloc HQ");
    expect(switchButton().querySelector("img")).toHaveAttribute("src", `/api/hq/h1/covers/${PHOTO}`);
    const account = screen.getByRole("link", { name: "Account" });
    expect(account).toHaveAttribute("href", "/account");
    expect(account).toHaveTextContent("M");
    expect(screen.queryByRole("img", { name: "Stereobloc" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });

  it("keeps the site's logo and name where no HQ is open", async () => {
    site.logInAs({ ...ALEX, hqs: [] });
    localStorage.removeItem("stereo-set:hq");
    await site.open("/");
    expect(screen.getByRole("img", { name: "Stereobloc" }).querySelector("svg")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Account" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Switch HQ/ })).toBeNull();
  });

  it("offers no account to someone without a name yet, or logged out", async () => {
    site.logInAs({ ...ALEX, displayName: "" });
    const { router } = await site.open("/");
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull();
    router.dispose();
    site = loginSite();
    site.answers["/api/me"] = LOGGED_OUT;
    await site.open("/tools");
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull();
    expect(screen.getByRole("link", { name: "Log in" })).toBeInTheDocument();
  });
});

describe("the switcher", () => {
  it("says what it is, and closes with its X", async () => {
    await site.open("/");
    openSwitcher();
    expect(within(switcher()!).getByRole("heading", { name: "Switch HQ" })).toBeInTheDocument();
    fireEvent.click(within(switcher()!).getByRole("button", { name: "Close" }));
    expect(switcher()).toBeNull();
    expect(switchButton()).toHaveFocus();
  });

  it("the switcher lists every HQ with its role and marks the open one", async () => {
    await site.open("/");
    expect(switcher()).toBeNull();
    openSwitcher();
    expect(row("Stereobloc HQ")).toHaveTextContent("Owner");
    expect(row("Night Shift")).toHaveTextContent("Admin");
    expect(row("Garage")).toHaveTextContent("Member");
    expect(switcher()!.querySelectorAll("[aria-current]")).toHaveLength(1);
    expect(row("Stereobloc HQ")).toHaveAttribute("aria-current", "true");
    const links = within(switcher()!).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/hq/new", "/join", "/hq"]);
  });

  it("closes on Escape and on a press outside, and gives the focus back", async () => {
    await site.open("/");
    openSwitcher();
    expect(switcher()).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(switcher()).toBeNull();
    expect(switchButton()).toHaveFocus();
    openSwitcher();
    fireEvent.click(document.querySelector(".sheet-backdrop")!);
    expect(switcher()).toBeNull();
  });

  it("closes when one of its links is followed", async () => {
    const { address, router } = await site.open("/");
    openSwitcher();
    fireEvent.click(within(switcher()!).getByRole("link", { name: "Create an HQ" }));
    await settle();
    expect(router.state.location.pathname).toBe("/hq/new");
    expect(address()).toBe("/");
    expect(switcher()).toBeNull();
  });

  it.each(["/", "/songs"])("opens another HQ as a new page load, from %s", async (from) => {
    const { loads } = await site.open(from);
    openSwitcher();
    await choose("Night Shift");
    expect(loads).toEqual(["/"]);
    expect(rememberedHq()).toBe("h2");
  });

  describe("after losing the open HQ", () => {
    const lose = async (left: HqSummary[]) => {
      site.answers["/api/hq/h1/songs"] = [403, { message: "You're no longer in this HQ.", code: "not-member" }];
      site.answers["/api/me"] = [200, { ...PERSON, hqs: HQS.slice(1) }];
      const opened = await site.open("/songs");
      expect(document.querySelector(".access-bar")).toHaveTextContent("You're no longer in Stereobloc HQ.");
      site.answers["/api/me"] = [200, { ...PERSON, hqs: left }];
      return opened;
    };

    it("opens the HQ chosen", async () => {
      const { loads } = await lose(HQS.slice(1));
      openSwitcher();
      await choose("Night Shift");
      expect(loads).toEqual(["/"]);
      expect(rememberedHq()).toBe("h2");
      expect((JSON.parse(localStorage.getItem("stereo-set:me")!) as Me).hqs.map((hq) => hq.id)).toEqual(["h2", "h3"]);
    });

    it("one they lost as well opens nothing", async () => {
      const { loads, me } = await lose([HQS[2]]);
      openSwitcher();
      await act(async () => void (await me.checkedMe()));
      await choose("Night Shift");
      expect(loads).toEqual(["/"]);
      expect(rememberedHq()).toBe("h1");
    });

    it("on a phone that can't keep the choice: a new page load all the same", async () => {
      const { loads } = await lose(HQS.slice(1));
      fillStorage();
      openSwitcher();
      await choose("Night Shift");
      expect(loads).toEqual(["/"]);
      expect(rememberedHq()).toBe("h1");
    });
  });

  it("only closes when the open HQ is chosen", async () => {
    const { loads, router } = await site.open("/songs");
    openSwitcher();
    await choose("Stereobloc HQ");
    expect(switcher()).toBeNull();
    expect(loads).toEqual([]);
    expect(router.state.location.pathname).toBe("/songs");
  });

  it("lists a deleted HQ only for who can bring it back, and opens it", async () => {
    const gone = (canRestore: boolean) => ({ until: inDays(9), canRestore });
    site.logInAs({
      ...PERSON,
      hqs: [...HQS, { id: "h4", name: "Old Band", cover: "", role: "owner", deleted: gone(true) }, { id: "h5", name: "Not Mine", cover: "", role: "member", deleted: gone(false) }],
    });
    const { loads } = await site.open("/");
    openSwitcher();
    expect(row("Old Band")).toHaveTextContent("Deleted");
    expect(switcher()).not.toHaveTextContent("Not Mine");
    await choose("Old Band");
    expect(rememberedHq()).toBe("h4");
    expect(loads).toEqual(["/"]);
  });

  it("says so when this phone can't keep the choice, and stays", async () => {
    const { loads } = await site.open("/");
    fillStorage();
    openSwitcher();
    await choose("Night Shift");
    expect(loads).toEqual([]);
    expect(within(switcher()!).getByRole("alert")).toHaveTextContent(/couldn't switch.*free some storage/i);
    expect(rememberedHq()).toBe("h1");
  });

  describe("with unsaved changes on the page", () => {
    const typeTitle = async () => {
      const opened = await site.open("/songs/new");
      fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "New song" } });
      return opened;
    };

    it("asks first, and stays when the answer is no", async () => {
      const confirm = vi.fn(() => false);
      vi.stubGlobal("confirm", confirm);
      const { loads, router } = await typeTitle();
      openSwitcher();
      await choose("Night Shift");
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(loads).toEqual([]);
      expect(rememberedHq()).toBe("h1");
      expect(screen.getByLabelText(/^Title/)).toHaveValue("New song");
      fireEvent.click(screen.getByRole("link", { name: "Account" }));
      await settle();
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(router.state.location.pathname).toBe("/songs/new");
    });

    it("switches once when the answer is yes, without asking a second time", async () => {
      const confirm = vi.fn(() => true);
      vi.stubGlobal("confirm", confirm);
      const { loads } = await typeTitle();
      openSwitcher();
      await choose("Night Shift");
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(loads).toEqual(["/"]);
      expect(rememberedHq()).toBe("h2");
      // The browser would ask again by itself if the page still guarded its text.
      const leaving = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leaving);
      expect(leaving.defaultPrevented).toBe(false);
    });

    it("a no followed by an ordinary move switches nothing", async () => {
      const confirm = vi.fn(() => false);
      vi.stubGlobal("confirm", confirm);
      const { loads, router } = await typeTitle();
      openSwitcher();
      await choose("Night Shift");
      confirm.mockReturnValue(true);
      fireEvent.click(screen.getByRole("link", { name: "Gigs" }));
      await settle();
      expect(router.state.location.pathname).toBe("/");
      expect(loads).toEqual([]);
    });
  });
});

describe("the note after joining", () => {
  const note = () => screen.queryByText("You're in. Welcome to Stereobloc HQ.");

  it("shows once, is read out, and goes when the person moves on", async () => {
    sessionStorage.setItem("stereo-set:welcome", "h1");
    const { router } = await site.open("/");
    expect(note()).toHaveAttribute("role", "status");
    expect(sessionStorage.getItem("stereo-set:welcome")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Songs" }));
    await settle();
    expect(note()).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Gigs" }));
    await settle();
    expect(note()).toBeNull();
    router.dispose();
  });

  it("isn't shown for another HQ, and doesn't wait for it", async () => {
    sessionStorage.setItem("stereo-set:welcome", "h2");
    await site.open("/");
    expect(document.body).not.toHaveTextContent("You're in.");
    expect(sessionStorage.getItem("stereo-set:welcome")).toBeNull();
  });
});

it("Where's your band? leads to a new HQ, a code and the tools", async () => {
  site.logInAs({ ...ALEX, hqs: [] });
  localStorage.removeItem("stereo-set:hq");
  await site.open("/");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Hi Alex. Where's your band?");
  const links = within(screen.getByRole("main")).getAllByRole("link");
  expect(links.map((a) => a.getAttribute("href"))).toEqual(["/hq/new", "/join", "/tools"]);
});

describe("on the page of an HQ that can't open", () => {
  const refused = "This phone couldn't switch HQ. Free some storage and try again.";

  it("a lost HQ: says that this phone couldn't switch", async () => {
    localStorage.setItem("stereo-set:hq", "gone");
    const { loads } = await site.open("/");
    fillStorage();
    await press("Go to another HQ");
    expect(screen.getByRole("alert")).toHaveTextContent(refused);
    expect(loads).toEqual([]);
  });

  it("a deleted HQ: the same", async () => {
    site.logInAs({ ...PERSON, hqs: [{ ...HQS[0], deleted: { until: inDays(5), canRestore: true } }, HQS[1]] });
    const { loads } = await site.open("/");
    fillStorage();
    await press("Go to another HQ");
    expect(screen.getByRole("alert")).toHaveTextContent(refused);
    expect(loads).toEqual([]);
  });
});
