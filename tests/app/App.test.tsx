import { StrictMode } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, RouterProvider, createMemoryRouter } from "react-router-dom";
import type { HqSummary, Me } from "../../src/shared/hq";
import { fakeLocation } from "./fakeLocation";
import { fillStorage, loggedOutShown } from "./loginSite";

vi.mock("../../src/app/pages/SongsPage", () => ({
  default: () => {
    throw new Error("boom");
  },
}));
vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { listGigs: vi.fn(() => new Promise(() => {})), listTracks: vi.fn(() => new Promise(() => {})) } };
});

import App, { AppRoutes } from "../../src/app/App";
import ErrorBoundary from "../../src/app/components/ErrorBoundary";
import { memoryMe, setPerson } from "../../src/app/me";

const person = memoryMe();

afterEach(() => vi.restoreAllMocks());

describe("top bar", () => {
  it("shows the Stereobloc logo next to the site name when no HQ is open", () => {
    act(() => setPerson(null));
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const banner = screen.getByRole("banner");
    expect(banner).toHaveTextContent("Stereo Set");
    expect(screen.getByRole("img", { name: "Stereobloc" }).querySelector("svg")).toBeInTheDocument();
    act(() => setPerson(person));
  });
});

describe("the menu", () => {
  function renderAt(path: string) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    return screen.getByRole("navigation", { name: "Main" });
  }

  it("has one Main menu, inside the top bar so wide screens show it there", () => {
    const nav = renderAt("/");
    expect(screen.getAllByRole("navigation", { name: "Main" })).toHaveLength(1);
    expect(screen.getByRole("banner")).toContainElement(nav);
  });

  it("gives every page in the menu a decorative icon and marks the current one", () => {
    const nav = renderAt("/tools");
    const links = nav.querySelectorAll("a");
    expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual(["/", "/calendar", "/songs", "/tracks", "/tools"]);
    links.forEach((a) => expect(a.querySelector("svg")).toHaveAttribute("aria-hidden", "true"));
    expect(nav.querySelector('a[href="/tools"]')).toHaveAttribute("aria-current", "page");
    expect(nav.querySelector('a[href="/"]')).not.toHaveAttribute("aria-current");
  });

  it.each([
    ["/", "Gigs"],
    ["/gigs/g1", "Gigs"],
    ["/calendar/new", "Calendar"],
    ["/songs/s1", "Songs"],
    ["/Songs", "Songs"],
    ["/hq", undefined],
    // No page is there.
    ["/gigs", undefined],
  ])("marks at %s: %s", (path, name) => {
    const marked = [...renderAt(path).querySelectorAll('[aria-current="page"]')];
    expect(marked.map((link) => link.textContent)).toEqual(name ? [name] : []);
  });

  it("labels Original Songs 'Originals' on phones and in full on wide screens", () => {
    const nav = renderAt("/");
    const tracks = nav.querySelector('a[href="/tracks"]')!;
    expect(tracks.querySelector(".nav-short")).toHaveTextContent(/^Originals$/);
    expect(tracks.querySelector(".nav-long")).toHaveTextContent(/^Original Songs$/);
  });
});

describe("ErrorBoundary", () => {
  it("shows a message and Reload button instead of a blank page, keeping the menu", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter initialEntries={["/songs"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("Songs");
    expect(nav).toHaveTextContent("Gigs");
  });

  it("recovers when navigating to another page", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter initialEntries={["/songs"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(document.title).toBe("Something went wrong · Stereo Set");
    fireEvent.click(screen.getByRole("link", { name: "Gigs" }));
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
    expect(document.title).toBe("Gigs · Stereo Set");
  });

  it("Reload calls the reload handler", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onReload = vi.fn();
    const Bad = () => {
      throw new Error("bad");
    };
    render(
      <ErrorBoundary onReload={onReload}>
        <Bad />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });
});

describe("moving between pages", () => {
  it("opens a new page at the top, and goes Back to where the last one was left", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    Object.defineProperty(window, "scrollY", { configurable: true, value: 400 });
    try {
      window.history.replaceState(null, "", "/");
      render(<App />);
      fireEvent.click(screen.getByRole("link", { name: "Tools" }));
      await screen.findByRole("heading", { name: "Tools" });
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
      act(() => window.history.back());
      await screen.findByRole("heading", { name: "Gigs" });
      await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(0, 400));
    } finally {
      delete (window as { scrollY?: number }).scrollY;
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["/", "Gigs · Stereo Set"],
    ["/songs/new", "Add song · Stereo Set"],
    ["/tracks", "Original Songs · Stereo Set"],
    ["/tools", "Tools · Stereo Set"],
    ["/nowhere", "Not found · Stereo Set"],
  ])("names %s in the browser's tab and history", (path, title) => {
    const router = createMemoryRouter([{ path: "*", element: <AppRoutes /> }], { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    expect(document.title).toBe(title);
  });
});

describe("which page opens", () => {
  const hq = (id: string, name: string, more: Partial<HqSummary> = {}): HqSummary => ({ id, name, cover: "", role: "member", ...more });
  const h1 = hq("h1", "Stereobloc HQ");
  const h2 = hq("h2", "Other HQ");
  // Midday, so it is the same day wherever the test runs.
  const deleted = (h: HqSummary, canRestore = true) => ({ ...h, deleted: { until: "2027-01-23T12:00:00.000Z", canRestore } });
  const alex = (...hqs: HqSummary[]): Me => ({ id: "A", displayName: "Alex", suggestedName: "", email: "alex@example.com", hqs });
  const gig = { id: "g1", name: "Friday Night", date: "2027-01-05", songIds: [] };
  const song = { id: "s1", title: "Test Song", artist: "", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0, content: "[Verse 1]\nHello", bpm: null, beatsPerBar: null };

  type Answer = [status: number, body?: unknown] | "no signal" | Promise<[number, unknown]>;
  const NOT_FOUND: Answer = [404, { message: "Not found" }];
  const LOGGED_OUT: Answer = [401, { message: "Log in first.", code: "login" }];
  /** The site's answers by address. One gig or song not named here isn't found; any list is empty. */
  let answers: Record<string, Answer>;
  let asked: string[];
  /** Page loads after the first, which can't happen here. */
  let loads: string[];

  beforeEach(() => {
    vi.doUnmock("../../src/app/pages/SongsPage");
    vi.doUnmock("../../src/app/api");
    localStorage.clear();
    answers = {
      "/api/invites/K7QM-42XP": [200, { hqId: "h9", hqName: "Night Shift", invitedBy: "Marco", members: 4, hasCover: false }],
      "/api/hq/h1": [200, { ...h1, members: [{ id: "A", name: "Alex", role: "member", isYou: true }], invite: null }],
    };
    asked = [];
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", async (path: string) => {
      asked.push(path);
      const answer = await (answers[path] ?? (/\/(gigs|songs)\/[^/]+$/.test(path) ? NOT_FOUND : [200, []]));
      if (answer === "no signal") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(answer[1] ?? null), { status: answer[0] });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
  /** A page load at `path` by `me` (null: nobody) on a phone that remembers `opens`. */
  async function visit(path: string, me: Me | null, opens: string | null = null) {
    if (me) localStorage.setItem("stereo-set:me", JSON.stringify(me));
    if (opens) localStorage.setItem("stereo-set:hq", opens);
    answers["/api/me"] ??= me ? [200, me] : LOGGED_OUT;
    ({ loads } = fakeLocation(path));
    vi.resetModules();
    const app = await import("../../src/app/App");
    const router = createMemoryRouter([{ path: "*", element: <app.AppRoutes /> }], { initialEntries: [path] });
    const view = render(<StrictMode><RouterProvider router={router} /></StrictMode>);
    await settle();
    return { router, ...view, person: await import("../../src/app/me") };
  }
  const title = () => screen.getByRole("heading", { level: 1 }).textContent;
  const menu = () => screen.queryByRole("navigation", { name: "Main" });
  const bandRequests = () => asked.filter((path) => path.startsWith("/api/hq/"));
  const remembered = () => localStorage.getItem("stereo-set:hq");
  const goTo = () => screen.queryByRole("button", { name: "Go to another HQ" });
  const press = async (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  };

  const SHARED: [string, string][] = [
    ["/hq/new", "Name your HQ"],
    ["/join", "Enter your invite code"],
    ["/join/K7QM-42XP", "Join Night Shift?"],
    ["/account", "Account"],
    ["/tools", "Tools"],
  ];
  const EMAIL_LINKS: [string, string][] = [["/confirm?token_hash=x", "Finish signing up"], ["/new-password?token_hash=x", "Choose a new password"]];

  it.each([
    ["/", "Log in"],
    ["/forgot", "Forgot your password?"],
    ["/tools", "Tools"],
    ["/join", "Enter your invite code"],
    ["/join/K7QM-42XP", "Join Night Shift?"],
    ...EMAIL_LINKS,
    ["/gigs/g1?from=x", "Log in"],
    ["/songs", "Log in"],
    ["/hq", "Log in"],
    ["/account", "Log in"],
    ["/nowhere", "Log in"],
  ])("logged out, %s shows %s and asks for nothing of a band", async (path, heading) => {
    const { router } = await visit(path, null);
    expect(title()).toBe(heading);
    expect(menu()).toBeNull();
    expect(bandRequests()).toEqual([]);
    // Loading it anew after logging in lands there.
    expect(router.createHref(router.state.location)).toBe(path);
  });

  it.each([
    ...["/", "/gigs/g1", "/hq/new", "/join/K7QM-42XP", "/account", "/nowhere"].map((path) => [path, "What should your band call you?"]),
    ["/tools", "Tools"],
    ...EMAIL_LINKS,
  ])("someone with no name yet sees at %s: %s", async (path, heading) => {
    await visit(path, { ...alex(h1), displayName: "" }, "h1");
    expect(title()).toBe(heading);
    expect(menu()).toBeNull();
    expect(bandRequests()).toEqual([]);
  });

  describe.each<[string, Me]>([["no HQ", alex()], ["only a deleted HQ, and none remembered", alex(deleted(h1))]])("logged in with %s", (_what, me) => {
    it.each([...SHARED, ...EMAIL_LINKS, ["/", "Hi Alex. Where's your band?"], ["/songs", "Hi Alex. Where's your band?"], ["/hq", "Hi Alex. Where's your band?"]])("%s shows %s", async (path, heading) => {
      await visit(path, me);
      expect(title()).toBe(heading);
      expect(menu()).toBeNull();
      expect(bandRequests()).toEqual([]);
    });
  });

  it.each([...SHARED, ...EMAIL_LINKS, ["/", "Gigs"], ["/songs", "Songs"], ["/tracks", "Original Songs"], ["/hq", "Stereobloc HQ"], ["/nowhere", "Not found"]])(
    "with an HQ open, %s shows %s and the Main menu",
    async (path, heading) => {
      await visit(path, alex(h1), "h1");
      expect(title()).toBe(heading);
      expect(menu()).toBeInTheDocument();
    },
  );

  it("an address with no page says so, and leads back to all gigs", async () => {
    await visit("/nowhere", alex(h1), "h1");
    expect(screen.getByText("This page doesn't exist. The address may be wrong.")).toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
    const back = screen.getByRole("link", { name: "All gigs" });
    expect(back).toHaveAttribute("href", "/");
    fireEvent.click(back);
    await settle();
    expect(title()).toBe("Gigs");
  });

  // A new phone.
  it("with one HQ and nothing remembered, that HQ opens", async () => {
    await visit("/", alex(h1));
    expect(title()).toBe("Gigs");
    expect(bandRequests()).toContain("/api/hq/h1/gigs");
    expect(remembered()).toBe("h1");
    expect(loads).toEqual([]);
  });

  it("with several and nothing remembered, the first that isn't deleted opens", async () => {
    await visit("/", alex(deleted(h1), h2, hq("h3", "Third HQ")));
    expect(title()).toBe("Gigs");
    expect(remembered()).toBe("h2");
  });

  it("opens one when this phone's storage is blocked, with no page load", async () => {
    const refuse = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse, key: refuse, get length() { return refuse(); } });
    answers["/api/me"] = [200, alex(h1)];
    await visit("/", null);
    expect(title()).toBe("Gigs");
    expect(loads).toEqual([]);
  });

  it("what is typed on a page stays when a first HQ turns up", async () => {
    let answer!: (a: [number, unknown]) => void;
    answers["/api/me"] = new Promise((done) => (answer = done));
    const { container } = await visit("/hq/new", alex());
    const page = container.querySelector("main");
    await act(async () => answer([200, alex(h1)]));
    await settle();
    expect(menu()).toBeInTheDocument();
    expect(container.querySelector("main")).toBe(page);
  });

  const joinLink = () => screen.getByRole("link", { name: "Join with a code" });

  describe("the remembered HQ is gone", () => {
    const lost = () => localStorage.setItem("stereo-set:hq-lost", JSON.stringify({ id: "h1", name: "Stereobloc HQ" }));

    it("says so by name, and leads to another HQ or a code", async () => {
      lost();
      await visit("/songs", alex(deleted(hq("h0", "Old HQ")), h2), "h1");
      expect(title()).toBe("You're no longer in Stereobloc HQ");
      expect(menu()).toBeNull();
      expect(bandRequests()).toEqual([]);
      expect(remembered()).toBe("h1");
      expect(joinLink()).toHaveAttribute("href", "/join");
      expect(joinLink()).not.toHaveClass("primary");
      await press("Go to another HQ");
      expect(remembered()).toBe("h2");
      expect(loads).toEqual(["/"]);
    });

    it.each<[string, Me]>([["no other", alex()], ["only a deleted one", alex(deleted(h2))]])("offers no other HQ when there is %s", async (_what, me) => {
      lost();
      await visit("/", me, "h1");
      expect(title()).toBe("You're no longer in Stereobloc HQ");
      expect(goTo()).toBeNull();
      expect(joinLink()).toHaveClass("primary");
    });

    it("doesn't give it another HQ's name", async () => {
      lost();
      await visit("/", alex(h2), "h9");
      expect(title()).toBe("You're no longer in that HQ");
    });

    it.each([...SHARED, ...EMAIL_LINKS])("%s still shows %s", async (path, heading) => {
      await visit(path, alex(h2), "h1");
      expect(title()).toBe(heading);
      expect(menu()).toBeNull();
    });
  });

  describe("the remembered HQ was deleted", () => {
    it("says until when it can be brought back, and brings it back", async () => {
      await visit("/songs", alex(deleted(h1), h2), "h1");
      expect(title()).toBe("Stereobloc HQ was deleted");
      expect(screen.getByRole("main")).toHaveTextContent("You can bring it back until 23 January. After that, its gigs, songs and recordings are gone for good.");
      expect(menu()).toBeNull();
      expect(bandRequests()).toEqual([]);
      answers["/api/hq/h1/restore"] = [200, h1];
      answers["/api/me"] = [200, alex(h1, h2)];
      await press("Bring it back");
      expect(loads).toEqual(["/"]);
      expect(remembered()).toBe("h1");
      // So the page that loads doesn't say it is still deleted.
      expect(JSON.parse(localStorage.getItem("stereo-set:me")!).hqs).toEqual([h1, h2]);
    });

    it.each<[string, Answer, string]>([
      ["no signal", "no signal", "You need a connection to bring it back."],
      ["a refusal", [403, { message: "Only the owner or an admin can do that." }], "Only the owner or an admin can do that."],
    ])("%s says so, and it can be tried again", async (_what, answer, message) => {
      await visit("/", alex(deleted(h1)), "h1");
      answers["/api/hq/h1/restore"] = answer;
      await press("Bring it back");
      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("button", { name: "Bring it back" })).toBeEnabled();
      expect(loads).toEqual([]);
      expect(goTo()).toBeNull();
    });

    it("isn't brought back with the login of someone who logged in here in another tab", async () => {
      await visit("/", alex(deleted(h1)), "h1");
      asked.length = 0;
      localStorage.setItem("stereo-set:me", JSON.stringify({ ...alex(h1), id: "B", displayName: "Bea" }));
      localStorage.setItem("stereo-set:login", JSON.stringify("another"));
      await press("Bring it back");
      expect(asked).toEqual([]);
      expect(loggedOutShown()).toBe(true);
      expect(loads).toEqual([]);
    });

    it("doesn't tell someone who can't that they can", async () => {
      await visit("/", alex(deleted(h1, false), h2), "h1");
      expect(title()).toBe("Stereobloc HQ was deleted");
      expect(screen.getByRole("main")).not.toHaveTextContent("You can");
      expect(screen.getByRole("main")).toHaveTextContent("23 January");
      expect(screen.queryByRole("button", { name: "Bring it back" })).toBeNull();
      await press("Go to another HQ");
      expect(remembered()).toBe("h2");
    });

    it.each([[true], [false]])("leads to a code when there is no other HQ (can be brought back: %s)", async (canRestore) => {
      await visit("/", alex(deleted(h1, canRestore), deleted(h2)), "h1");
      expect(goTo()).toBeNull();
      expect(joinLink()).toHaveAttribute("href", "/join");
      // The main button only when there is no Bring it back to be it.
      expect(joinLink().classList.contains("primary")).toBe(!canRestore);
    });

    it("offers no code beside another HQ", async () => {
      await visit("/", alex(deleted(h1), h2), "h1");
      expect(goTo()).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Join with a code" })).toBeNull();
    });

    it("is told apart from an HQ lost before it", async () => {
      localStorage.setItem("stereo-set:hq-lost", JSON.stringify({ id: "h1", name: "Stereobloc HQ" }));
      await visit("/", alex(deleted(h1)), "h1");
      expect(title()).toBe("Stereobloc HQ was deleted");
    });

    it("makes no date up when it isn't known", async () => {
      await visit("/", alex({ ...h1, deleted: { until: "", canRestore: true } }), "h1");
      expect(screen.getByRole("main")).not.toHaveTextContent(/invalid|until/i);
      expect(document.querySelector(".ring-in")).toHaveTextContent(/^S$/);
    });

    it("draws the last day in the ring", async () => {
      await visit("/", alex(deleted(h1)), "h1");
      expect(document.querySelector(".ring-in")).toHaveTextContent(/^until23January$/);
    });

    it.each([...SHARED, ...EMAIL_LINKS])("%s still shows %s", async (path, heading) => {
      await visit(path, alex(deleted(h1), h2), "h1");
      expect(title()).toBe(heading);
    });
  });

  it("losing the HQ while a page is open leaves the page there, under the bar", async () => {
    localStorage.setItem("stereo-set:me", JSON.stringify(alex(h1, h2)));
    answers["/api/me"] = [200, alex(h2)];
    await visit("/songs", null, "h1");
    expect(title()).toBe("Songs");
    expect(menu()).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("You're no longer in Stereobloc HQ.");
  });

  it("logging out takes the playing song's card away", async () => {
    answers["/api/hq/h1/tracks"] = [200, [{ id: "t1", title: "Our Song", size: 1, parts: 1, uploadedParts: [0], createdAt: "2026-01-01", songId: null }]];
    const { person } = await visit("/tracks", alex(h1), "h1");
    fireEvent.click(screen.getByRole("button", { name: /^Play/ }));
    expect(document.querySelector("audio")).not.toBeNull();
    act(() => person.setPerson(null));
    expect(title()).toBe("Log in");
    expect(document.querySelector("audio")).toBeNull();
    expect(document.body).not.toHaveClass("has-player");
  });

  describe("a link from another HQ", () => {
    it("a gig link from my other HQ switches there", async () => {
      answers["/api/hq/h2/gigs/g1"] = [200, gig];
      await visit("/gigs/g1", alex(h1, h2), "h1");
      expect(remembered()).toBe("h2");
      expect(loads).toEqual(["/gigs/g1"]);
      expect(screen.queryByText("Not found")).toBeNull();
      expect(screen.queryByText(/no longer in/)).toBeNull();
    });

    it("a song link does too, with the rest of its address", async () => {
      answers["/api/hq/h2/songs/s1"] = [200, song];
      await visit("/songs/s1?gig=g1#chorus", alex(h1, h2), "h1");
      expect(loads).toEqual(["/songs/s1?gig=g1#chorus"]);
    });

    it("so does a link to edit a song", async () => {
      answers["/api/hq/h2/songs/s1"] = [200, song];
      await visit("/songs/s1/edit?gig=g1", alex(h1, h2), "h1");
      expect(remembered()).toBe("h2");
      expect(loads).toEqual(["/songs/s1/edit?gig=g1"]);
      expect(screen.queryByText("Not found")).toBeNull();
    });

    it("a song to edit in none of my HQs says it wasn't found", async () => {
      await visit("/songs/s1/edit", alex(h1, h2), "h1");
      expect(asked).toContain("/api/hq/h2/songs/s1");
      expect(document.body).toHaveTextContent("This song wasn't found. It may have been deleted, or be in another HQ.");
      expect(loads).toEqual([]);
    });

    it("a gig in none of my HQs says it wasn't found, as today", async () => {
      await visit("/gigs/g1", alex(h1, h2), "h1");
      expect(asked).toContain("/api/hq/h2/gigs/g1");
      expect(screen.getByRole("alert")).toHaveTextContent("Not found");
      expect(loads).toEqual([]);
    });

    it("an HQ that refuses the search is not taken for the open one", async () => {
      answers["/api/hq/h2/gigs/g1"] = [403, { message: "You're not in this HQ.", code: "not-member" }];
      await visit("/gigs/g1", alex(h1, h2), "h1");
      expect(screen.getByRole("alert")).toHaveTextContent("Not found");
      expect(document.querySelector(".access-bar")).toBeNull();
    });

    it("a gig page opened with no signal doesn't search other HQs", async () => {
      answers["/api/hq/h1/gigs/g1"] = "no signal";
      answers["/api/hq/h2/gigs/g1"] = [200, gig];
      await visit("/gigs/g1", alex(h1, h2), "h1");
      expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server");
      expect(asked).not.toContain("/api/hq/h2/gigs/g1");
      expect(loads).toEqual([]);
    });

    it("leaving the page during the search doesn't switch", async () => {
      let answer!: (a: [number, unknown]) => void;
      answers["/api/hq/h2/gigs/g1"] = new Promise((done) => (answer = done));
      const { router } = await visit("/gigs/g1", alex(h1, h2), "h1");
      expect(screen.queryByText("Not found")).toBeNull();
      await act(() => router.navigate("/songs"));
      await act(async () => answer([200, gig]));
      await settle();
      expect(loads).toEqual([]);
      expect(remembered()).toBe("h1");
    });

    describe("from an HQ joined on another device", () => {
      /** Opens the gig on a phone that kept only h1. Its /api/me is answered by hand, after the gig wasn't found. */
      async function visitBeforeNews(kept = alex(h1)) {
        let answer!: (a: [number, unknown]) => void;
        answers["/api/me"] = new Promise((done) => (answer = done));
        answers["/api/hq/h2/gigs/g1"] = [200, gig];
        const opened = await visit("/gigs/g1", kept, "h1");
        expect(asked).toContain("/api/hq/h1/gigs/g1");
        return {
          ...opened,
          news: async (a: [number, unknown]) => {
            await act(async () => answer(a));
            await settle();
          },
        };
      }

      it("waits for the site's list, and switches there", async () => {
        const { news } = await visitBeforeNews();
        expect(screen.queryByText("Not found")).toBeNull();
        await news([200, alex(h1, h2)]);
        expect(loads).toEqual(["/gigs/g1"]);
        expect(remembered()).toBe("h2");
        expect(asked.filter((path) => path === "/api/me")).toHaveLength(1);
      });

      it("asks only the HQs it hasn't asked", async () => {
        const h3 = hq("h3", "Third HQ");
        let answer!: (a: [number, unknown]) => void;
        answers["/api/me"] = new Promise((done) => (answer = done));
        await visit("/gigs/g1", alex(h1, h2), "h1");
        await act(async () => answer([200, alex(h1, h2, h3)]));
        await settle();
        const times = (id: string) => asked.filter((path) => path === `/api/hq/${id}/gigs/g1`).length;
        expect(times("h3")).toBe(1);
        expect(times("h2")).toBe(1);
        expect(screen.getByRole("alert")).toHaveTextContent("Not found");
      });

      it("asks one that this phone still had as deleted", async () => {
        const { news } = await visitBeforeNews(alex(h1, deleted(h2)));
        await news([200, alex(h1, h2)]);
        expect(loads).toEqual(["/gigs/g1"]);
      });

      it("says it wasn't found when the site can't tell", async () => {
        const { news } = await visitBeforeNews();
        await news([500, { message: "Broken" }]);
        expect(screen.getByRole("alert")).toHaveTextContent("Not found");
        expect(loads).toEqual([]);
      });

      it("leaving the page while it waits doesn't switch", async () => {
        const { news, router } = await visitBeforeNews();
        await act(() => router.navigate("/songs"));
        await news([200, alex(h1, h2)]);
        expect(loads).toEqual([]);
        expect(remembered()).toBe("h1");
      });

      it("the open HQ turning out lost is announced once, by the check, and nothing switches", async () => {
        const { news } = await visitBeforeNews();
        await news([200, alex(h2)]);
        expect(document.querySelectorAll(".access-bar")).toHaveLength(1);
        expect(document.querySelector(".access-bar")).toHaveTextContent("You're no longer in Stereobloc HQ.");
        expect(loads).toEqual([]);
        expect(remembered()).toBe("h1");
      });

      it("asks the site anew when the list it gave is from before", async () => {
        const { router } = await visit("/songs", alex(h1), "h1");
        answers["/api/me"] = [200, alex(h1, h2)];
        answers["/api/hq/h2/gigs/g1"] = [200, gig];
        await act(() => router.navigate("/gigs/g1"));
        await settle();
        expect(remembered()).toBe("h2");
        expect(loads).toHaveLength(1);
      });
    });

    it("a gig in another HQ isn't opened on a phone whose storage is full", async () => {
      answers["/api/hq/h2/gigs/g1"] = [200, gig];
      localStorage.setItem("stereo-set:hq", "h1");
      localStorage.setItem("stereo-set:me", JSON.stringify(alex(h1, h2)));
      fillStorage();
      answers["/api/me"] = [200, alex(h1, h2)];
      await visit("/gigs/g1", null);
      expect(screen.getByRole("alert")).toHaveTextContent("Not found");
      expect(loads).toEqual([]);
      expect(remembered()).toBe("h1");
    });

    // The next page load would open the first HQ again, search again, and so on for ever.
    it("doesn't switch when this phone can't remember the HQ", async () => {
      const refuse = () => {
        throw new DOMException("blocked", "SecurityError");
      };
      vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse, key: refuse, get length() { return refuse(); } });
      answers["/api/me"] = [200, alex(h1, h2)];
      answers["/api/hq/h2/gigs/g1"] = [200, gig];
      await visit("/gigs/g1", null);
      expect(screen.getByRole("alert")).toHaveTextContent("Not found");
      expect(loads).toEqual([]);
    });
  });
});
