import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { expect, vi } from "vitest";
import { SITE_NAME } from "../../src/app/config";
import type { Me } from "../../src/shared/hq";
import { fakeLocation } from "./fakeLocation";

export type Answer = [status: number, body?: unknown] | "no signal" | Promise<[number, unknown]>;
export const LOGGED_OUT: Answer = [401, { message: "Log in first.", code: "login" }];
export const NO_SIGNAL: Answer = "no signal";
export const SERVER_FAILED: Answer = [500, { message: "Something went wrong" }];
export const LINK_ENDED: Answer = [400, { message: "This link has ended. Ask for a new one.", code: "link-ended" }];
export const INVITE_ENDED: Answer = [410, { message: "This invite has ended.", code: "invite-ended" }];
export const ALEX: Me = {
  id: "A",
  displayName: "Alex",
  suggestedName: "",
  email: "alex@example.com",
  hqs: [{ id: "h1", name: "Stereobloc HQ", cover: "", role: "member" }],
};

/** The site as a phone that nobody is logged in on sees it. Undone by vi.unstubAllGlobals. */
export function loginSite() {
  localStorage.clear();
  sessionStorage.clear();
  /** What each address answers, by "/path", or by "PUT /path" for one method of it. One not named here says 204, with nothing in it. */
  const answers: Record<string, Answer> = { "/api/me": LOGGED_OUT };
  /** Every request but the ones asking who is logged in, with what it sent. */
  const sent: { path: string; body: unknown }[] = [];
  /** The same requests as "POST /path". */
  const requests: string[] = [];
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const request = `${init?.method ?? "GET"} ${path}`;
    if (request !== "GET /api/me") {
      const body = init?.body;
      sent.push({ path, body: typeof body === "string" ? JSON.parse(body) : (body ?? undefined) });
      requests.push(request);
    }
    const answer = await (answers[request] ?? answers[path] ?? [204]);
    if (answer === "no signal") throw new TypeError("Failed to fetch");
    return new Response(answer[1] === undefined ? null : JSON.stringify(answer[1]), { status: answer[0] });
  });

  /** A page load at `path`. `page`, when given, is drawn in place of the app, from its freshly loaded files. */
  async function open(path: string, page?: () => Promise<ReactNode>) {
    const place = fakeLocation(`http://localhost${path}`);
    vi.resetModules();
    const { AppRoutes } = await import("../../src/app/App");
    const router = createMemoryRouter([{ path: "*", element: page ? await page() : <AppRoutes /> }], { initialEntries: [path] });
    render(<StrictMode><RouterProvider router={router} /></StrictMode>);
    await settle();
    return { ...place, router, me: await import("../../src/app/me") };
  }

  /** This phone belongs to `me`, with `hqId` the HQ it opens. */
  function logInAs(me: Me, hqId: string | null = me.hqs[0]?.id ?? null) {
    localStorage.setItem("stereo-set:me", JSON.stringify(me));
    if (hqId) localStorage.setItem("stereo-set:hq", hqId);
    answers["/api/me"] = [200, me];
  }
  return { answers, sent, requests, open, logInAs };
}

/** Someone else, whose login takes the place of ALEX's when they log in on this phone. */
const BEA: Me = { ...ALEX, id: "B", displayName: "Bea", email: "bea@example.com" };
/** Bea logs in on this phone in another tab. Without `stored`, this phone's storage says nothing of it. */
export function beaLogsIn(site: ReturnType<typeof loginSite>, { stored = true } = {}) {
  site.answers["/api/me"] = [200, BEA];
  if (!stored) return;
  localStorage.setItem("stereo-set:me", JSON.stringify(BEA));
  localStorage.setItem("stereo-set:login", JSON.stringify("another"));
}
/** The bar that says another login took over, or this one ended. */
export const loggedOutShown = () => document.querySelector(".access-bar")?.textContent?.includes("You've been logged out.") ?? false;

/** An answer that comes when the test says so. */
export function later() {
  let answer = (_: [number, unknown]) => {};
  const waits = new Promise<[number, unknown]>((r) => (answer = r));
  return { waits, answer: async (status: number, body?: unknown) => { answer([status, body]); await settle(); } };
}

/** Storage that can be read but is full: nothing more is kept in it, and what is there can still be removed. */
export function fillStorage() {
  const real = localStorage;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => real.getItem(key),
    removeItem: (key: string) => real.removeItem(key),
    key: (i: number) => real.key(i),
    get length() { return real.length; },
    setItem: () => { throw new DOMException("full", "QuotaExceededError"); },
  });
}

/** The site takes ALEX out of their only HQ, and the open page hears of it. */
export async function loseHq(site: ReturnType<typeof loginSite>) {
  site.answers["/api/me"] = [200, { ...ALEX, hqs: [] }];
  site.answers["/api/hq/h1/songs"] = [403, { message: "You're no longer in this HQ.", code: "not-member" }];
  const { api } = await import("../../src/app/api");
  await act(async () => void (await api.listSongs().catch(() => {})));
  await settle();
  expect(lossShown()).toBe(true);
}
export const lossShown = () => document.querySelector(".access-bar")?.textContent?.includes("You're no longer in Stereobloc HQ.") ?? false;
export const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
export const title = () => screen.getByRole("heading", { level: 1 }).textContent;
export const box = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
export const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
/** Puts a value in a box as some password managers do: nothing tells the page. */
export const fillSilently = (label: string, value: string) =>
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(label), value);
/** The screen that is open: its heading, its name in the browser's tab, and whether it was announced (has the focus). */
export function expectScreen(name: string, how: "first" | "changed") {
  expect(title()).toBe(name);
  expect(document.title).toBe(`${name} · ${SITE_NAME}`);
  expect(document.activeElement).toBe(how === "first" ? document.body : screen.getByRole("heading", { level: 1 }));
}
/** The button that sends the form, which "Log in" of the Log in / Sign up pair isn't. */
export const sendButton = () => document.querySelector<HTMLButtonElement>("form button[type=submit]")!;
export const send = async () => {
  fireEvent.click(sendButton());
  await settle();
};
export const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
/** What the app makes of any photo that is picked. */
export const PHOTO = new Blob(["photo"], { type: "image/jpeg" });
/** Picks a photo with the button named `label`. It is read once `read` is there. */
export async function pick(label = "Add photo", read?: Promise<unknown>) {
  // Loaded anew with every page load, so it is found by what it is given.
  vi.stubGlobal("createImageBitmap", async () => (await read, { width: 10, height: 10, close: () => {} }));
  HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {}, drawImage() {} })) as never;
  HTMLCanvasElement.prototype.toBlob = (done) => done(PHOTO);
  fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(["x"], "band.png", { type: "image/png" })] } });
  await settle();
}
/** The HQ the next page load opens. */
export const rememberedHq = () => localStorage.getItem("stereo-set:hq");
/** What this phone keeps about who is logged in. */
export const keptPerson = () => (JSON.parse(localStorage.getItem("stereo-set:me") ?? "null") as Me | null)?.displayName ?? null;
