import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Outlet, RouterProvider, createMemoryRouter } from "react-router-dom";
import { NowPlayingProvider } from "../../src/app/components/NowPlaying";
import PlaylistImport from "../../src/app/components/PlaylistImport";
import TrackPlayer from "../../src/app/components/TrackPlayer";
import { useQuestion } from "../../src/app/components/useQuestion";
import { useUnsavedChanges } from "../../src/app/components/useUnsavedChanges";
import { clearLists } from "../../src/app/listCache";
import GigPage from "../../src/app/pages/GigPage";
import GigsPage from "../../src/app/pages/GigsPage";
import TracksPage from "../../src/app/pages/TracksPage";
import { clearSongCache } from "../../src/app/songCache";
import { MAX_AUDIO_BYTES } from "../../src/shared/types";
import { later } from "./later";
import { answer as answerQuestion, asked } from "./question";

// Only the network is made up here: what api.ts makes of a bad answer is part of what is tested.
type Answer = () => Promise<Response>;
const ok = (body: unknown): Answer => async () => new Response(JSON.stringify(body), { status: 200 });
const refuses: Answer = async () => new Response('{"message":"Server is down"}', { status: 500 });
let answers: Record<string, Answer>;

const recording = { id: "t1", title: "Demo", size: 3, parts: 1, uploadedParts: 1, createdAt: "x" };
const gig = { id: "g1", name: "Pub", date: "2099-12-31", setlist: [], songIds: [], updatedAt: "v1" };

/** The answer to `request` comes only when what this returns is called. */
function slowly(request: string, answer: Answer): () => Promise<void> {
  const { promise, answer: arrive } = later<void>();
  answers[request] = () => promise.then(answer);
  return async () => {
    await arrive();
    // Reading the answer, and what the page does with it, takes longer.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  };
}

function HalfFilledForm() {
  const question = useQuestion();
  useUnsavedChanges(true, question.ask);
  return <><p>a half-filled form</p>{question.sheet}</>;
}

function open(at: string) {
  const layout = <NowPlayingProvider hqOpen><Outlet /></NowPlayingProvider>;
  const children = [
    { path: "/", element: <GigsPage /> },
    { path: "/gigs/:id", element: <GigPage /> },
    { path: "/tracks", element: <TracksPage /> },
    { path: "/songs/:id", element: <p>a song page</p> },
    { path: "/form", element: <HalfFilledForm /> },
    { path: "/player", element: <TrackPlayer trackId="t1" /> },
    { path: "/import", element: <PlaylistImport onTicked={() => {}} songs={[]} setlist={[]} /> },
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
    "GET /api/hq/h1/gigs/g2": ok({ ...gig, id: "g2", name: "Club" }),
  };
  vi.stubGlobal("fetch", vi.fn((path: string, init?: RequestInit) => answers[`${init?.method ?? "GET"} ${path}`]()));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function deleteGig() {
  await press("Delete gig");
  await answerQuestion("Delete gig");
}

async function deleteRecording() {
  await press("Delete Demo");
  await answerQuestion("Delete");
}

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
    { what: "deleting a gig", at: "/gigs/g1", request: "DELETE /api/hq/h1/gigs/g1", answer: {}, start: deleteGig },
  ])("leaves you where you are, and asks nothing: $what", async ({ at, request, answer, start }) => {
    const arrive = slowly(request, ok(answer));
    const router = open(at);
    await start();
    await act(() => router.navigate("/form"));
    await arrive();
    expect(router.state.location.pathname).toBe("/form");
    expect(asked()).toBeNull();
  });
});

describe("deleting a gig, then going straight to another one", () => {
  it.each([
    { how: "worked", answer: ok({}) },
    { how: "failed", answer: refuses },
  ])("leaves the other gig and its unsaved changes alone when it $how", async ({ answer }) => {
    const arrive = slowly("DELETE /api/hq/h1/gigs/g1", answer);
    const router = open("/gigs/g1");
    await deleteGig();
    await act(() => router.navigate("/gigs/g2"));
    await screen.findByRole("heading", { name: "Club" });
    await press("Edit details");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Club night" } });
    await arrive();
    expect(router.state.location.pathname).toBe("/gigs/g2");
    expect(screen.getByLabelText("Name")).toHaveValue("Club night");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(() => router.navigate("/form"));
    await answerQuestion("Keep editing");
    expect(router.state.location.pathname).toBe("/gigs/g2");
  });
});

describe("Cancel on the New gig form", () => {
  it("is off while the gig is being created, and works again after a failure, with what was typed", async () => {
    const arrive = slowly("POST /api/hq/h1/gigs", refuses);
    open("/");
    await createGig();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeDisabled();
    await arrive();
    await waitFor(() => expect(cancel).toBeEnabled());
    expect(screen.getByRole("alert")).toHaveTextContent("Server is down");
    expect(screen.getByLabelText("Name")).toHaveValue("Pub");
    expect(screen.getByLabelText("Date")).toHaveValue("2099-12-31");
    fireEvent.click(cancel);
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });
});

const noSignal: Answer = async () => {
  throw new TypeError("Failed to fetch");
};
/** The answer starts to arrive, then the signal goes. */
const cutOff: Answer = async () =>
  new Response(new ReadableStream({ start: (body) => body.error(new TypeError("network error")) }), { status: 200 });
/** What a hotel's or venue's wifi login page answers with. */
const webPage: Answer = async () => new Response("<!doctype html><p>Log in to the wifi</p>", { status: 200 });

async function pick(file: File) {
  await press("Upload recording");
  fireEvent.change(screen.getByLabelText(/mp3/i), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New one" } });
  await press("Upload");
}

async function rename() {
  await press("Rename Demo");
  await press("Save");
}

async function loadPlaylist() {
  fireEvent.change(await screen.findByLabelText("Spotify playlist"), { target: { value: "https://open.spotify.com/playlist/x" } });
  await press("Load");
}

const audio = "GET /api/hq/h1/tracks/t1/parts/0";
const usual = "Something went wrong. Try again.";
const actions = [
  { toDo: "upload a recording", at: "/tracks", request: "POST /api/hq/h1/tracks", start: () => pick(new File(["abc"], "new.mp3", { type: "audio/mpeg" })) },
  { toDo: "download a recording", at: "/tracks", request: audio, start: () => press("Download Demo"), reads: "bytes" },
  { toDo: "rename a song", at: "/tracks", request: "PUT /api/hq/h1/tracks/t1", start: rename },
  { toDo: "open a song", at: "/tracks", request: "POST /api/hq/h1/tracks/t1/song", start: () => press("Open Demo") },
  { toDo: "delete a song", at: "/tracks", request: "DELETE /api/hq/h1/tracks/t1", start: deleteRecording, reads: "nothing" },
  { toDo: "download a recording", at: "/player", request: "GET /api/hq/h1/tracks/t1", start: () => press("Download") },
  { toDo: "load a playlist", at: "/import", request: "POST /api/playlist", start: loadPlaylist },
  { toDo: "create a gig", at: "/", request: "POST /api/hq/h1/gigs", start: createGig },
];

describe.each(actions)("$toDo, at $at", ({ toDo, at, request, start, reads = "json" }) => {
  it.each([
    { why: "there is no signal", answer: noSignal, says: `You need a connection to ${toDo}.` },
    { why: "the site refuses", answer: refuses, says: "Server is down" },
    // Only an answer that is read can be cut off, and only one read as JSON can turn out to be a web page.
    ...(reads === "nothing" ? [] : [{ why: "the signal goes halfway", answer: cutOff, says: usual }]),
    ...(reads === "json" ? [{ why: "a wifi login page answers", answer: webPage, says: usual }] : []),
  ])("says so in plain words when $why", async ({ answer, says }) => {
    answers[request] = answer;
    open(at);
    await start();
    expect(await screen.findByRole("alert")).toHaveTextContent(says);
  });
});

describe("an upload that failed", () => {
  it("keeps the title and the file, so Retry upload sends them again", async () => {
    const request = "POST /api/hq/h1/tracks";
    answers[request] = noSignal;
    open("/tracks");
    await pick(new File(["abc"], "new.mp3", { type: "audio/mpeg" }));
    const retry = await screen.findByRole("button", { name: "Retry upload" });
    expect(screen.getByLabelText("Title")).toHaveValue("New one");

    const made = { ...recording, id: "t2", title: "New one" };
    answers[request] = ok({ ...made, uploadedParts: 0 });
    answers["PUT /api/hq/h1/tracks/t2/parts/0"] = ok({});
    answers["GET /api/hq/h1/tracks"] = ok([recording, made]);
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: "Open New one" })).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("");
    const sent = vi.mocked(fetch).mock.calls.filter(([path, init]) => `${init?.method} ${path}` === request);
    expect(sent).toHaveLength(2);
    expect(sent[1][1]?.body).toBe(sent[0][1]?.body);
  });
});

describe("a recording the site won't take", () => {
  it.each([
    { file: new File(["abc"], "a.wav", { type: "audio/wav" }), says: "Only mp3 files" },
    { file: new File([new Uint8Array(MAX_AUDIO_BYTES + 1)], "long.mp3", { type: "audio/mpeg" }), says: "That file is over 25 MB" },
  ])("says why: $says", async ({ file, says }) => {
    open("/tracks");
    await pick(file);
    expect(await screen.findByRole("alert")).toHaveTextContent(says);
  });
});
