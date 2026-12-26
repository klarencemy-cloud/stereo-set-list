import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { HqSummary, Me } from "../../src/shared/hq";
import { fakeLocation } from "./fakeLocation";
import { useQuestion } from "../../src/app/components/useQuestion";
import { useUnsavedChanges } from "../../src/app/components/useUnsavedChanges";
import { answer as answerQuestion, asked } from "./question";

const ME = "stereo-set:me";
const HQ = "stereo-set:hq";
const LOST = "stereo-set:hq-lost";
const NOTES = "stereo-set:stage-notes:s1";
const OUT = "You've been logged out.";
const UNREACHABLE = "Can't reach the site. Check your signal and try again.";

const hq = (id: string, name: string, more: Partial<HqSummary> = {}): HqSummary => ({ id, name, cover: "", role: "member", ...more });
const h1 = hq("h1", "Stereobloc HQ");
const h2 = hq("h2", "Other HQ");
const deleted = { deleted: { until: "2027-01-01T00:00:00.000Z", canRestore: false } };
const person = (id: string, ...hqs: HqSummary[]): Me => ({ id, displayName: `Person ${id}`, suggestedName: "", email: `${id}@example.com`, hqs });
const A = person("A", h1, h2);
const B = person("B", h2);
const note = (text: string) => JSON.stringify([{ id: text, part: "Verse 1", sourceIndex: 1, line: "Hello", text }]);
const song = { id: "s1", title: "Test Song", artist: "", sourceUrl: null, originalKey: "G", bandKey: "G", capo: 0, content: "[Verse 1]\nHello there", bpm: null, beatsPerBar: null, updatedAt: "v1" };

type Answer = [status: number, body?: unknown] | "no signal";
const LOGGED_OUT: Answer = [401, { message: "Log in first.", code: "login" }];
const NOT_MEMBER: Answer = [403, { message: "You're not in this HQ.", code: "not-member" }];

/** What the site answers from now on, by address; any band address not named here answers with an empty list. */
let answers: Record<string, Answer>;
let fetched: string[];
/** The page load that starts over: a real one can't happen here. */
let load: ReturnType<typeof vi.fn>;
let loadAgain: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(HQ, "h1");
  answers = { "/api/me": [200, A] };
  fetched = [];
  load = vi.fn();
  loadAgain = vi.fn();
  vi.stubGlobal("location", { origin: "http://localhost", href: "http://localhost/", replace: load, reload: loadAgain });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (path: string) => {
    fetched.push(path);
    const answer = answers[path] ?? [200, path.endsWith("/songs/s1") ? song : []];
    if (answer === "no signal") throw new TypeError("Failed to fetch");
    return new Response(answer[1] === undefined ? null : JSON.stringify(answer[1]), { status: answer[0] });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const keep = (me: Me) => localStorage.setItem(ME, JSON.stringify(me));
const keptId = () => (JSON.parse(localStorage.getItem(ME) ?? "null") as Me | null)?.id ?? null;
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

/** A page load: the app's own files start anew, with what this phone has kept. */
async function openPage() {
  vi.resetModules();
  return { me: await import("../../src/app/me"), ...(await import("../../src/app/api")), ...(await import("../../src/app/App")) };
}

/** Opens the app at `path`, as main.tsx does. `Form`, when given, is drawn beside it: a page with something unsaved. */
async function openApp(path = "/", Form?: () => JSX.Element) {
  const app = await openPage();
  const router = createMemoryRouter([{ path: "*", element: <><app.AppRoutes />{Form && <Form />}</> }], { initialEntries: [path] });
  render(<StrictMode><RouterProvider router={router} /></StrictMode>);
  await settle();
  return { ...app, router };
}

type MeModule = typeof import("../../src/app/me");
/** What a component gets from useMe now. */
function used(me: MeModule) {
  let got!: ReturnType<MeModule["useMe"]>;
  const Probe = () => ((got = me.useMe()), null);
  render(<Probe />);
  return got;
}
const reload = (me: MeModule) => act(used(me).reload);

/** From now on /api/me is answered by hand, in any order: one entry for each time it is asked. */
function answerByHand() {
  const real = globalThis.fetch;
  const asked: ((answer: Answer) => Promise<void>)[] = [];
  vi.stubGlobal("fetch", (path: string) => {
    if (path !== "/api/me") return real(path);
    return new Promise((done, fail) => {
      asked.push(async (answer) => {
        if (answer === "no signal") fail(new TypeError("Failed to fetch"));
        else done(new Response(JSON.stringify(answer[1]), { status: answer[0] }));
        await settle();
      });
    });
  });
  return asked;
}

const bar = () => document.querySelector(".access-bar");
const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const heading = (name: string) => screen.queryByRole("heading", { name });

describe("opening the app", () => {
  it("no signal with a kept person opens the app as them", async () => {
    keep(A);
    answers["/api/me"] = "no signal";
    await openApp();
    expect(heading("Gigs")).toBeInTheDocument();
    expect(bar()).toBeNull();
    expect(keptId()).toBe("A");
  });

  it.each<[string, Answer]>([
    ["a 500", [500, { message: "Broken" }]],
    ["a 401 that isn't about the login", [401]],
    ["an answer that isn't a person", [200, { hello: 1 }]],
  ])("%s from /api/me keeps the person logged in", async (_what, answer) => {
    keep(A);
    answers["/api/me"] = answer;
    await openApp();
    expect(heading("Gigs")).toBeInTheDocument();
    expect(bar()).toBeNull();
    expect(keptId()).toBe("A");
  });

  it("asks once, however many parts of the app want to know", async () => {
    keep(A);
    await openApp();
    expect(fetched.filter((path) => path === "/api/me")).toHaveLength(1);
  });

  it("draws no page until it knows who this is, when nobody is kept", async () => {
    const app = await openPage();
    const router = createMemoryRouter([{ path: "*", element: <app.AppRoutes /> }]);
    render(<RouterProvider router={router} />);
    expect(heading("Gigs")).toBeNull();
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
    await settle();
    expect(heading("Gigs")).toBeInTheDocument();
    expect(keptId()).toBe("A");
  });

  it("a 401 with nobody kept is logged out straight away, with no bar", async () => {
    answers["/api/me"] = LOGGED_OUT;
    const { me } = await openApp("/tools");
    expect(used(me).state).toEqual({ is: "out" });
    expect(bar()).toBeNull();
  });

  it.each<[string, Answer]>([["no signal", "no signal"], ["a failing site", [500]]])("%s with nobody kept says so, until Try again works", async (_what, answer) => {
    answers["/api/me"] = answer;
    await openApp();
    expect(screen.getByText(UNREACHABLE)).toBeInTheDocument();
    expect(heading("Gigs")).toBeNull();
    await press("Try again");
    expect(screen.getByText(UNREACHABLE)).toBeInTheDocument();
    answers["/api/me"] = [200, A];
    await press("Try again");
    expect(heading("Gigs")).toBeInTheDocument();
  });

  it("Tools opens even when the site can't be reached and nobody is kept", async () => {
    answers["/api/me"] = "no signal";
    await openApp("/tools");
    expect(heading("Tools")).toBeInTheDocument();
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
  });

  it("opens when this phone's storage is blocked", async () => {
    const refuse = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse, key: refuse, get length() { return refuse(); } });
    await openApp("/tools");
    expect(heading("Tools")).toBeInTheDocument();
  });

  it("a kept person that is damaged counts as nobody", async () => {
    localStorage.setItem(ME, '{"id":"A"}');
    answers["/api/me"] = "no signal";
    await openApp();
    expect(screen.getByText(UNREACHABLE)).toBeInTheDocument();
  });
});

describe("losing access while a page is open", () => {
  it("a 401 logs out and hides their notes", async () => {
    keep(A);
    localStorage.setItem(NOTES, note("mine"));
    answers["/api/me"] = LOGGED_OUT;
    await openApp("/songs");
    // Only announced so far.
    expect(bar()).toHaveTextContent(OUT);
    expect(heading("Songs")).toBeInTheDocument();
    expect(keptId()).toBe("A");
    expect(localStorage.getItem(NOTES)).toBe(note("mine"));

    await press("Continue");
    expect(keptId()).toBeNull();
    expect(localStorage.getItem(NOTES)).toBeNull();
    expect(localStorage.getItem("stereo-set:kept:A:s1")).toBe(note("mine"));
    // An HQ belongs to a login: the next person must not be told they left it.
    expect(localStorage.getItem(HQ)).toBeNull();
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("Continue works on the first page too", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    await openApp("/");
    await press("Continue");
    expect(keptId()).toBeNull();
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("moving to another page does the same, without drawing it first", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    const { router } = await openApp("/");
    fetched = [];
    await act(() => router.navigate("/songs?from=x"));
    expect(heading("Songs")).toBeNull();
    expect(heading("Gigs")).toBeNull();
    expect(fetched).toEqual([]);
    expect(keptId()).toBeNull();
    expect(load.mock.calls).toEqual([["/songs?from=x"]]);
  });

  it("a change of the same page's address isn't a move", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    const { router } = await openApp("/songs");
    await act(() => router.navigate("/songs?q=x"));
    expect(bar()).toHaveTextContent(OUT);
    expect(keptId()).toBe("A");
    expect(load).not.toHaveBeenCalled();
  });

  it("unsaved text still warns on Continue, and staying changes nothing", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    function Form() {
      const [text, setText] = useState("");
      const question = useQuestion();
      useUnsavedChanges(text !== "", question.ask);
      return (
        <>
          <input aria-label="Words" value={text} onChange={(e) => setText(e.target.value)} />
          {question.sheet}
        </>
      );
    }
    await openApp("/tools", Form);
    fireEvent.change(screen.getByLabelText("Words"), { target: { value: "typed" } });
    await press("Continue");
    await answerQuestion("Keep editing");
    expect(asked()).toBeNull();
    expect(screen.getByLabelText("Words")).toHaveValue("typed");
    expect(bar()).toHaveTextContent(OUT);
    expect(keptId()).toBe("A");
    expect(load).not.toHaveBeenCalled();

    await press("Continue");
    await answerQuestion("Leave without saving");
    expect(keptId()).toBeNull();
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("losing access on stage changes nothing there, the next song included, until stage closes", async () => {
    keep(A);
    localStorage.setItem(NOTES, note("mine"));
    answers["/api/hq/h1/songs/s2"] = [200, { ...song, id: "s2", title: "Next Song", content: "[Verse 1]\nThe next words" }];
    const { api, router } = await openApp("/songs/s1");
    await press("Stage");
    answers["/api/hq/h1/songs"] = LOGGED_OUT;
    await act(() => api.listSongs().then(() => {}, () => {}));
    expect(screen.getByTestId("stage-slide")).toHaveTextContent("Hello there");
    await act(() => router.navigate("/songs/s2"));
    await settle();
    expect(screen.getByTestId("stage-slide")).toHaveTextContent("The next words");
    expect(localStorage.getItem(NOTES)).toBe(note("mine"));
    expect(keptId()).toBe("A");
    expect(load).not.toHaveBeenCalled();

    await press("Exit stage");
    expect(bar()).toHaveTextContent(OUT);
    expect(heading("Next Song")).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    await act(() => router.navigate("/songs"));
    expect(keptId()).toBeNull();
    expect(localStorage.getItem(NOTES)).toBeNull();
    expect(load.mock.calls).toEqual([["/songs"]]);
  });

  it("going back from stage to the gig isn't a move either: the bar shows there", async () => {
    keep(A);
    const { api, router } = await openApp("/songs/s1");
    await press("Stage");
    answers["/api/hq/h1/songs"] = LOGGED_OUT;
    await act(() => api.listSongs().then(() => {}, () => {}));
    await act(() => router.navigate("/"));
    expect(document.body).not.toHaveClass("stage");
    expect(bar()).toHaveTextContent(OUT);
    expect(load).not.toHaveBeenCalled();
    await press("Continue");
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("Continue leaves no mark on the page's address that the next page load would find", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    const { router } = await openApp("/");
    await press("Continue");
    expect(router.state.location.state).toBeNull();
  });

  it("a Continue that was stayed on doesn't turn a later change of the address into a move", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    function Form() {
      const question = useQuestion();
      useUnsavedChanges(true, question.ask);
      return <>{question.sheet}</>;
    }
    const { router } = await openApp("/", Form);
    await press("Continue");
    await answerQuestion("Keep editing");
    await act(() => router.navigate("/?q=x"));
    await answerQuestion("Leave without saving");
    await settle();
    expect(router.state.location.search).toBe("?q=x");
    expect(bar()).toHaveTextContent(OUT);
    expect(load).not.toHaveBeenCalled();
  });

  it("a refused band request says who is no longer in, and Continue keeps the HQ's name for the next screen", async () => {
    keep(A);
    const { api } = await openApp("/tools");
    answers["/api/hq/h1/songs"] = NOT_MEMBER;
    answers["/api/me"] = "no signal";
    await act(() => api.listSongs().then(() => {}, () => {}));
    await settle();
    expect(bar()).toHaveTextContent("You're no longer in Stereobloc HQ.");
    expect(JSON.parse(localStorage.getItem(ME)!)).toEqual(A);
    await press("Continue");
    expect(JSON.parse(localStorage.getItem(ME)!)).toEqual(person("A", h2));
    expect(JSON.parse(localStorage.getItem(LOST)!)).toEqual({ id: "h1", name: "Stereobloc HQ" });
    expect(load.mock.calls).toEqual([["/"]]);

    const { me } = await openPage();
    expect(me.lostHq()).toEqual({ id: "h1", name: "Stereobloc HQ" });
    act(() => me.setPerson(B));
    expect(me.lostHq()).toBeNull();
  });

  it("a good answer without the open HQ, or with it deleted, shows the same bars", async () => {
    keep(A);
    answers["/api/me"] = [200, person("A", h2)];
    const { me } = await openApp("/tools");
    expect(bar()).toHaveTextContent("You're no longer in Stereobloc HQ.");
    answers["/api/me"] = [200, person("A", { ...h1, ...deleted }, h2)];
    await reload(me);
    expect(bar()).toHaveTextContent("Stereobloc HQ was deleted.");
    // Back in it after all: nothing was lost.
    answers["/api/me"] = [200, A];
    await reload(me);
    expect(bar()).toBeNull();
  });

  it("a deleted HQ stays deleted in the bar when the new list doesn't have it", async () => {
    keep(A);
    const { api } = await openApp("/tools");
    answers["/api/hq/h1/songs"] = [410, { message: "Deleted.", code: "deleted", ...deleted.deleted }];
    answers["/api/me"] = [200, person("A", h2)];
    await act(() => api.listSongs().then(() => {}, () => {}));
    await settle();
    expect(bar()).toHaveTextContent("Stereobloc HQ was deleted.");
  });

  it("once applied, the page that opens shows no bar about it again", async () => {
    keep(person("A", h2));
    answers["/api/me"] = [200, person("A", h2)];
    await openApp("/tools");
    expect(bar()).toBeNull();
  });

  it("losing an HQ that isn't open only brings the list up to date", async () => {
    keep(A);
    const { api } = await openApp("/tools");
    answers["/api/hq/h2"] = NOT_MEMBER;
    answers["/api/me"] = [200, person("A", h1)];
    await act(() => api.hq.get("h2").then(() => {}, () => {}));
    await settle();
    expect(bar()).toBeNull();
    expect(JSON.parse(localStorage.getItem(ME)!)).toEqual(person("A", h1));
  });

  it("an answer asked for before the refusal doesn't undo it", async () => {
    keep(A);
    const { me, api } = await openApp("/tools");
    const real = globalThis.fetch;
    let answerMe!: () => void;
    vi.stubGlobal("fetch", (path: string) => (path === "/api/me" ? new Promise((done) => (answerMe = () => done(new Response(JSON.stringify(A))))) : real(path)));
    const asking = used(me).reload();
    answers["/api/hq/h1/songs"] = LOGGED_OUT;
    await act(() => api.listSongs().then(() => {}, () => {}));
    await act(async () => {
      answerMe();
      await asking;
    });
    expect(bar()).toHaveTextContent(OUT);
  });
});

describe("two tabs", () => {
  it("someone else logged in in another tab: this one says so, and Continue leaves them logged in", async () => {
    keep(A);
    const { me } = await openApp("/tools");
    keep(B);
    localStorage.setItem(HQ, "h2");
    answers["/api/me"] = [200, B];
    await reload(me);
    expect(bar()).toHaveTextContent(OUT);
    await press("Continue");
    expect(keptId()).toBe("B");
    expect(localStorage.getItem(HQ)).toBe("h2");
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("a late answer about the person before doesn't bring them back", async () => {
    keep(A);
    const { me } = await openApp("/tools");
    keep(B);
    await reload(me);
    expect(keptId()).toBe("B");
  });

  /** What another tab does, with this phone's storage and its own memory. */
  const otherTab = async () => (await openPage()).me;

  it("logged out in the other tab: Continue here doesn't log them back in", async () => {
    keep(A);
    answers["/api/me"] = [200, person("A", h2)];
    await openApp("/tools");
    expect(bar()).toHaveTextContent("You're no longer in Stereobloc HQ.");
    (await otherTab()).setPerson(null);
    await press("Continue");
    expect(keptId()).toBeNull();
    expect(localStorage.getItem(LOST)).toBeNull();
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("logged out in the other tab: a late answer here doesn't log them back in", async () => {
    keep(A);
    const asked = answerByHand();
    await openApp("/tools");
    (await otherTab()).setPerson(null);
    await asked[0]([200, A]);
    expect(keptId()).toBeNull();
    expect(bar()).toHaveTextContent(OUT);
    await press("Continue");
    expect(keptId()).toBeNull();
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("the same person logged in again in the other tab: Continue here leaves their login, notes and HQ alone", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    await openApp("/tools");
    expect(bar()).toHaveTextContent(OUT);
    const other = await otherTab();
    other.setPerson(null);
    other.setPerson(A);
    localStorage.setItem(HQ, "h2");
    localStorage.setItem(NOTES, note("mine"));
    await press("Continue");
    expect(keptId()).toBe("A");
    expect(localStorage.getItem(NOTES)).toBe(note("mine"));
    expect(localStorage.getItem(HQ)).toBe("h2");
    expect(load.mock.calls).toEqual([["/"]]);
  });

  it("the same person logged in again in the other tab: a check here takes the bar away, and a late 401 changes nothing", async () => {
    keep(A);
    answers["/api/me"] = LOGGED_OUT;
    const { me } = await openApp("/tools");
    const other = await otherTab();
    other.setPerson(null);
    other.setPerson(A);
    const asked = answerByHand();
    void used(me).reload();
    // Asked before that login; asked again, the site knows them.
    await asked[0](LOGGED_OUT);
    await asked[1]([200, A]);
    expect(bar()).toBeNull();
    expect(keptId()).toBe("A");
    expect(load).not.toHaveBeenCalled();
    expect(loadAgain).not.toHaveBeenCalled();
  });

  it("someone logged in in the other tab while this one waited: a late 401 leaves them, and the page loads anew", async () => {
    const asked = answerByHand();
    await openApp("/songs");
    (await otherTab()).setPerson(B);
    localStorage.setItem(HQ, "h2");
    await asked[0](LOGGED_OUT);
    expect(keptId()).toBe("B");
    expect(localStorage.getItem(HQ)).toBe("h2");
    expect(loadAgain).toHaveBeenCalledTimes(1);
  });

  it("a newer list from the other tab, same login, is no reason to load anything", async () => {
    keep(A);
    const { me } = await openApp("/tools");
    (await otherTab()).setPerson(person("A", h1));
    await reload(me);
    expect(bar()).toBeNull();
    expect(JSON.parse(localStorage.getItem(ME)!)).toEqual(A);
    expect(load).not.toHaveBeenCalled();
    expect(loadAgain).not.toHaveBeenCalled();
  });

  it.each<[string, Me | null]>([["someone else has logged in", B], ["nobody has logged in yet", null]])(
    "a tab still open for A keeps A's stage notes A's when %s",
    async (_when, now) => {
      keep(A);
      localStorage.setItem(NOTES, note("a"));
      localStorage.setItem("stereo-set:kept:B:s1", note("b"));
      await openPage();
      const { useStageNotes, readSongStageSettings } = await import("../../src/app/components/stageSettings");
      const { result } = renderHook(() => useStageNotes("s1"));
      (await otherTab()).setPerson(now);
      act(() => result.current[1](JSON.parse(note("a, changed"))));
      expect(localStorage.getItem(NOTES)).toBe(now && note("b"));
      expect(localStorage.getItem("stereo-set:kept:A:s1")).toBe(note("a, changed"));
      // This tab goes on showing A's.
      expect(readSongStageSettings("s1", null).notes).toEqual(JSON.parse(note("a, changed")));

      (await otherTab()).setPerson(A);
      expect(localStorage.getItem(NOTES)).toBe(note("a, changed"));
    },
  );
});

it("notes stay where they show when storage was too full to note whose they are", async () => {
  localStorage.setItem(NOTES, note("old"));
  const { me } = await openPage();
  const { useStageNotes } = await import("../../src/app/components/stageSettings");
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  me.setPerson(A);
  full.mockRestore();
  const { result } = renderHook(() => useStageNotes("s1"));
  expect(result.current[0]).toEqual(JSON.parse(note("old")));
  act(() => result.current[1](JSON.parse(note("new"))));
  expect(localStorage.getItem(NOTES)).toBe(note("new"));
});

describe("checks that overlap", () => {
  it("a good first answer counts while a second check is still out, which then finds no signal", async () => {
    const asked = answerByHand();
    const { me } = await openApp();
    void used(me).reload();
    await asked[0]([200, A]);
    expect(heading("Gigs")).toBeInTheDocument();
    await asked[1]("no signal");
    expect(heading("Gigs")).toBeInTheDocument();
    expect(keptId()).toBe("A");
  });

  it("a check that finds no signal waits for the one still out before it says anything", async () => {
    const asked = answerByHand();
    const { me } = await openApp();
    let done = false;
    void used(me).reload().then(() => (done = true));
    await asked[1]("no signal");
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
    expect(done).toBe(false);
    await asked[0]("no signal");
    expect(screen.getByText(UNREACHABLE)).toBeInTheDocument();
    expect(done).toBe(true);
  });

  it("a check made after a change is answered by the site as it is after it, not by an older answer", async () => {
    keep(person("A", h1));
    const asked = answerByHand();
    const { me } = await openApp("/tools");
    let done = false;
    void used(me).reload().then(() => (done = true));
    await asked[0]([200, person("A", h1)]);
    expect(done).toBe(false);
    await asked[1]([200, A]);
    expect(done).toBe(true);
    expect(JSON.parse(localStorage.getItem(ME)!)).toEqual(A);
  });

  it("an older answer that comes last is not listened to", async () => {
    keep(person("A", h1));
    const asked = answerByHand();
    const { me } = await openApp("/tools");
    void used(me).reload();
    await asked[1]([200, A]);
    await asked[0]([200, person("A", h1)]);
    expect(JSON.parse(localStorage.getItem(ME)!)).toEqual(A);
  });
});

describe("logIn", () => {
  it("keeps who it is, then loads the address they were at anew", async () => {
    answers["/api/me"] = LOGGED_OUT;
    const { me } = await openApp("/gigs/g1");
    loadAgain.mockImplementation(() => expect(keptId()).toBe("A"));
    act(() => me.logIn(A));
    expect(loadAgain).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

  it("or loads the address asked for", async () => {
    answers["/api/me"] = LOGGED_OUT;
    const { me } = await openApp("/gigs/g1");
    act(() => me.logIn(A, "/join/K7QM-42XP"));
    expect(keptId()).toBe("A");
    expect(load.mock.calls).toEqual([["/join/K7QM-42XP"]]);
    expect(loadAgain).not.toHaveBeenCalled();
  });

  it("loads the page also when only a hash tells it from the one that is open", async () => {
    answers["/api/me"] = LOGGED_OUT;
    const { me } = await openApp("/songs/s1");
    const { loads } = fakeLocation("/songs/s1");
    act(() => me.logIn(A, "/songs/s1#chorus"));
    expect(loads).toEqual(["/songs/s1#chorus"]);
  });

  it("draws and asks for nothing of theirs before that page load", async () => {
    answers["/api/me"] = LOGGED_OUT;
    const { me } = await openApp("/");
    fetched = [];
    act(() => me.logIn(A));
    await settle();
    expect(heading("Gigs")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(fetched).toEqual([]);
  });
});

describe("setPerson", () => {
  it("shows each person only their own stage notes", async () => {
    localStorage.setItem(NOTES, note("from before logins"));
    const { me } = await openPage();
    me.setPerson(A);
    expect(localStorage.getItem(NOTES)).toBe(note("from before logins"));
    me.setPerson(B);
    expect(localStorage.getItem(NOTES)).toBeNull();
    expect(keptId()).toBe("B");
    me.setPerson(A);
    expect(localStorage.getItem(NOTES)).toBe(note("from before logins"));
  });

  it("a new list for the same person leaves their notes and HQ alone", async () => {
    keep(A);
    const { me } = await openPage();
    localStorage.setItem(NOTES, note("mine"));
    me.setPerson(person("A", h1));
    expect(localStorage.getItem(NOTES)).toBe(note("mine"));
    expect(localStorage.getItem(HQ)).toBe("h1");
  });

  it("full storage never leaves the person before as the one kept", async () => {
    keep(A);
    const { me } = await openPage();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    me.setPerson(B);
    expect(keptId()).toBeNull();
  });
});

describe("whether the login is still this tab's", () => {
  const openAs = async () => {
    keep(A);
    answers["/api/me"] = [200, A];
    return openApp("/tools");
  };
  const otherTab = async () => (await openPage()).me;

  it("it is, until someone else logs in in another tab: that is announced, also without signal", async () => {
    const { me } = await openAs();
    expect(me.loginIsOurs()).toBe(true);
    (await otherTab()).setPerson(B);
    answers["/api/me"] = "no signal";
    act(() => expect(me.loginIsOurs()).toBe(false));
    expect(bar()).toHaveTextContent(OUT);
    expect(keptId()).toBe("B");
  });

  it("the same person logged in again: it still is", async () => {
    const { me } = await openAs();
    const other = await otherTab();
    other.setPerson(null);
    other.setPerson(A);
    await act(async () => expect(me.loginIsOurs()).toBe(true));
    await settle();
    expect(bar()).toBeNull();
  });

  it("the site answers about someone else: announced, and not theirs from then on", async () => {
    const { me } = await openAs();
    expect(me.isThisPerson(A)).toBe(true);
    act(() => expect(me.isThisPerson(B)).toBe(false));
    expect(bar()).toHaveTextContent(OUT);
    expect(me.loginIsOurs()).toBe(false);
  });
});

describe("logging out", () => {
  it.each<[string, Answer]>([["without signal", "no signal"], ["while the site fails", [500]]])("%s changes nothing and says so", async (_when, answer) => {
    keep(A);
    localStorage.setItem(NOTES, note("mine"));
    const { me } = await openPage();
    answers["/api/auth/logout"] = answer;
    expect(await me.logOut()).toBe(false);
    expect(me.LOG_OUT_FAILED).toBe("You need a connection to log out.");
    expect(keptId()).toBe("A");
    expect(localStorage.getItem(NOTES)).toBe(note("mine"));
    expect(localStorage.getItem(HQ)).toBe("h1");
  });

  it("clears the person, hides their notes and forgets the open HQ, with no bar", async () => {
    keep(A);
    localStorage.setItem(NOTES, note("mine"));
    const { me } = await openApp("/tools");
    answers["/api/auth/logout"] = [204];
    await act(async () => expect(await me.logOut()).toBe(true));
    expect(keptId()).toBeNull();
    expect(localStorage.getItem(NOTES)).toBeNull();
    expect(localStorage.getItem(HQ)).toBeNull();
    expect(bar()).toBeNull();
    expect(heading("Tools")).toBeInTheDocument();
  });
});
