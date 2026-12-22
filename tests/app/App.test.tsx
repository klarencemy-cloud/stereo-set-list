import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, RouterProvider, createMemoryRouter } from "react-router-dom";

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

afterEach(() => vi.restoreAllMocks());

describe("top bar", () => {
  it("shows the Stereobloc logo next to the site name", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const banner = screen.getByRole("banner");
    expect(banner).toHaveTextContent("Stereo Set");
    expect(screen.getByRole("img", { name: "Stereobloc" })).toHaveAttribute("src", "/logo-64.png");
  });
});

describe("tab bar", () => {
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

  it("gives every tab a decorative icon and marks the current one", () => {
    const nav = renderAt("/tools");
    const links = nav.querySelectorAll("a");
    expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual(["/", "/songs", "/tracks", "/tools"]);
    links.forEach((a) => expect(a.querySelector("svg")).toHaveAttribute("aria-hidden", "true"));
    expect(nav.querySelector('a[href="/tools"]')).toHaveAttribute("aria-current", "page");
    expect(nav.querySelector('a[href="/"]')).not.toHaveAttribute("aria-current");
  });

  it("labels Original Songs 'Originals' on phones and in full on wide screens", () => {
    const nav = renderAt("/");
    const tracks = nav.querySelector('a[href="/tracks"]')!;
    expect(tracks.querySelector(".nav-short")).toHaveTextContent(/^Originals$/);
    expect(tracks.querySelector(".nav-long")).toHaveTextContent(/^Original Songs$/);
  });
});

describe("ErrorBoundary", () => {
  it("shows a message and Reload button instead of a blank page, keeping the bottom nav", () => {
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
    fireEvent.click(screen.getByRole("link", { name: "Gigs" }));
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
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
