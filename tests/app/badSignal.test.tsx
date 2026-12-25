import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router-dom";
import { NowPlayingProvider } from "../../src/app/components/NowPlaying";
import { useUnsavedChanges } from "../../src/app/components/useUnsavedChanges";
import { clearLists } from "../../src/app/listCache";
import GigPage from "../../src/app/pages/GigPage";
import GigsPage from "../../src/app/pages/GigsPage";
import TracksPage from "../../src/app/pages/TracksPage";
import { clearSongCache } from "../../src/app/songCache";

// Only the network is made up here: what api.ts makes of a bad answer is part of what is tested.
type Answer = () => Promise<Response>;
const ok = (body: unknown): Answer => async () => new Response(JSON.stringify(body), { status: 200 });
let answers: Record<string, Answer>;

const recording = { id: "t1", title: "Demo", size: 3, parts: 1, uploadedParts: 1, createdAt: "x" };
const gig = { id: "g1", name: "Pub", date: "2099-12-31", setlist: [], songIds: [], updatedAt: "v1" };

/** The answer to `request` comes only when what this returns is called. */
function slowly(request: string, answer: Answer): () => Promise<void> {
  let arrive!: () => void;
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  answers[request] = () => arrived.then(answer);
  return () =>
    act(async () => {
      arrive();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
}

function HalfFilledForm() {
  useUnsavedChanges(true);
  return <p>a half-filled form</p>;
}

function open(at: string) {
  const layout = <NowPlayingProvider hqOpen><Outlet /></NowPlayingProvider>;
  const children = [
    { path: "/", element: <GigsPage /> },
    { path: "/gigs/:id", element: <GigPage /> },
    { path: "/tracks", element: <TracksPage /> },
    { path: "/songs/:id", element: <p>a song page</p> },
    { path: "/form", element: <HalfFilledForm /> },
  ];
  const router = createMemoryRouter([{ element: layout, children }], { initialEntries: [at] });
  render(<RouterProvider router={router} />);
  return router;
}

const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  clearLists();
  clearSongCache();
  answers = {
    "GET /api/hq/h1/tracks": ok([recording]),
    "GET /api/hq/h1/gigs": ok([]),
    "GET /api/hq/h1/songs": ok([]),
    "GET /api/hq/h1/gigs/g1": ok(gig),
  };
  vi.stubGlobal("fetch", vi.fn((path: string, init?: RequestInit) => answers[`${init?.method ?? "GET"} ${path}`]()));
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function createGig() {
  await press("New gig");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pub" } });
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2099-12-31" } });
  await press("Create gig");
}

describe("an answer that comes after leaving the page", () => {
  it.each([
    { what: "opening a recording", at: "/tracks", request: "POST /api/hq/h1/tracks/t1/song", answer: { id: "s1" }, start: () => press("Open Demo") },
    { what: "creating a gig", at: "/", request: "POST /api/hq/h1/gigs", answer: gig, start: createGig },
    { what: "deleting a gig", at: "/gigs/g1", request: "DELETE /api/hq/h1/gigs/g1", answer: {}, start: () => press("Delete gig") },
  ])("leaves you where you are, and asks nothing: $what", async ({ at, request, answer, start }) => {
    const arrive = slowly(request, ok(answer));
    const router = open(at);
    await start();
    await act(() => router.navigate("/form"));
    vi.mocked(window.confirm).mockClear();
    await arrive();
    expect(router.state.location.pathname).toBe("/form");
    expect(window.confirm).not.toHaveBeenCalled();
  });
});

describe("Cancel on the New gig form", () => {
  it("is off while the gig is being created, and works again after a failure, with what was typed", async () => {
    const arrive = slowly("POST /api/hq/h1/gigs", async () => new Response(JSON.stringify({ message: "Server is down" }), { status: 500 }));
    open("/");
    await createGig();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();
    await arrive();
    await waitFor(() => expect(cancel).toBeEnabled());
    expect(screen.getByRole("alert")).toHaveTextContent("Server is down");
    expect(screen.getByLabelText("Name")).toHaveValue("Pub");
  });
});
