import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_CACHE, AUDIO_CACHE, SHELL_CACHE } from "../../src/sw/strategy";
import { fakeLocation } from "./fakeLocation";

const NEW_ADDRESS = "https://new.example";
const stay = (e: Event) => e.preventDefault(); // jsdom can't follow a link
const fetched = vi.fn(() => Promise.reject(new Error("asked for data")));
const unregister = vi.fn(async () => true);
const register = vi.fn(async () => ({}));
let saved: Set<string>;
let root: HTMLElement;

beforeEach(() => {
  vi.stubEnv("VITE_NEW_ADDRESS", NEW_ADDRESS);
  vi.stubEnv("PROD", true);
  fetched.mockClear();
  unregister.mockClear();
  register.mockClear();
  localStorage.clear();
  saved = new Set([SHELL_CACHE, API_CACHE, AUDIO_CACHE, "stereo-set-api-v1", "another-app"]);
  root = document.body.appendChild(document.createElement("div"));
  root.id = "root";
  document.addEventListener("click", stay);
});
afterEach(() => {
  document.removeEventListener("click", stay);
  root.remove();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});

function setWorkers(sw: object) {
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: sw });
}

/** Opens the site at `path`, as a fresh page load. */
async function open(path = "/") {
  const at = fakeLocation(path);
  await load();
  return at;
}
async function load() {
  vi.stubGlobal("fetch", fetched);
  if (!("caches" in globalThis)) vi.stubGlobal("caches", { keys: async () => [...saved], delete: async (name: string) => saved.delete(name) });
  if (!("serviceWorker" in navigator)) setWorkers({ register, getRegistrations: async () => [{ unregister }] });
  vi.resetModules();
  await act(async () => void (await import("../../src/app/main")));
}
const button = () => screen.getByRole("link", { name: "Go to the new address" });

describe("the moved page", () => {
  it.each(["/", "/songs/x", "/gigs/x/edit", "/welcome", "/join/K7QM42XP", "/tools", "/no/such/page"])(
    "the moved page shows only the message and the button, whatever the address (%s)",
    async (path) => {
      await open(path);
      expect(screen.getByRole("heading")).toHaveTextContent("Stereo Set has a new address");
      expect(root).toHaveTextContent(
        /^Stereo Set has a new addressYour stage notes and settings on this phone come with you\. Save your gigs for offline again there\.Go to the new address$/,
      );
      expect(screen.getAllByRole("link")).toEqual([button()]);
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByRole("navigation")).toBeNull();
      // Ids live in an HQ now, so an old page's address means nothing at the new one.
      expect(button()).toHaveAttribute("href", `${NEW_ADDRESS}/#move=%7B%7D`);
      expect(fetched).not.toHaveBeenCalled();
    },
  );

  it("the moved page's button carries this phone's notes and settings", async () => {
    localStorage.setItem("stereo-set:show-chords", "on");
    localStorage.setItem("another-app", "x");
    await open("/songs/x");
    const carried = () => JSON.parse(decodeURIComponent(button().getAttribute("href")!.slice(`${NEW_ADDRESS}/#move=`.length)));
    expect(carried()).toEqual({ "stereo-set:show-chords": "on" });

    // As they are at the press: another tab of the old version may have changed them.
    localStorage.setItem("stereo-set:show-chords", "off");
    fireEvent.click(button());
    expect(carried()).toEqual({ "stereo-set:show-chords": "off" });
  });

  it("the moved page takes the old saved copies and service worker off the phone", async () => {
    localStorage.setItem("stereo-set:show-chords", "off");
    const { loads } = await open();
    await waitFor(() => expect([...saved]).toEqual(["another-app"]));
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(register).not.toHaveBeenCalled();
    expect(localStorage.getItem("stereo-set:show-chords")).toBe("off");
    expect(loads).toEqual([]);
  });

  it("takes off what it can when the browser refuses a part", async () => {
    setWorkers({ register, getRegistrations: () => Promise.reject(new DOMException("blocked", "SecurityError")) });
    vi.stubGlobal("caches", {
      keys: async () => [...saved],
      delete: async (name: string) => (name === SHELL_CACHE ? Promise.reject(new Error("stuck")) : saved.delete(name)),
    });
    await open();
    await waitFor(() => expect([...saved]).toEqual([SHELL_CACHE, "another-app"]));
    expect(button()).toBeInTheDocument();
  });

  it("shows, and still leads to the new address, when the browser blocks storage", async () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(globalThis, "localStorage", "get").mockImplementation(blocked);
    setWorkers({ register, getRegistrations: blocked });
    vi.stubGlobal("caches", { keys: blocked });
    await open();
    fireEvent.click(button());
    expect(button()).toHaveAttribute("href", NEW_ADDRESS);
  });

  it("shows in a browser without service workers or saved copies", async () => {
    setWorkers({});
    delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    vi.stubGlobal("caches", undefined);
    fakeLocation("/");
    vi.resetModules();
    await act(async () => void (await import("../../src/app/main")));
    expect(button()).toBeInTheDocument();
  });

  it("isn't shown at the new address itself, or where no new address is set", async () => {
    for (const address of [location.origin, ""]) {
      vi.stubEnv("VITE_NEW_ADDRESS", address);
      register.mockClear();
      await load();
      expect(screen.queryByText("Stereo Set has a new address")).toBeNull();
      expect(register).toHaveBeenCalledWith("/sw.js");
      root.remove();
      root = document.body.appendChild(document.createElement("div"));
      root.id = "root";
    }
    expect(saved.size).toBe(5);
  });
});
