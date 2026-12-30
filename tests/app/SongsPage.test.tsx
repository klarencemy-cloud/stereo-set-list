import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => {
  const actual = await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api");
  return { ...actual, api: { listSongs: vi.fn() } };
});

import { api } from "../../src/app/api";
import SongsPage from "../../src/app/pages/SongsPage";
import { clearLists } from "../../src/app/listCache";
import { later } from "./later";

beforeEach(() => clearLists());

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const base = { artist: "", sourceUrl: null, originalKey: "C", bandKey: "C", capo: 0, updatedAt: "x" };
const regular = { ...base, id: "s1", title: "Wonderwall", artist: "Oasis" };
const original = { ...base, id: "s2", title: "My Demo", trackId: "t1" };

function renderPage() {
  return render(
    <MemoryRouter>
      <SongsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocked.listSongs.mockReset();
  mocked.listSongs.mockResolvedValue([regular, original]);
});

describe("SongsPage original songs", () => {
  it("labels original songs", async () => {
    renderPage();
    const row = (await screen.findByText("My Demo")).closest("a")!;
    expect(within(row).getByText("Original")).toBeInTheDocument();
    expect(screen.getAllByText("Original")).toHaveLength(1);
  });

  it("finds original songs with the search box", async () => {
    renderPage();
    await screen.findByText("My Demo");
    fireEvent.change(screen.getByLabelText("Search songs"), { target: { value: "demo" } });
    expect(screen.getByText("My Demo")).toBeInTheDocument();
    expect(screen.queryByText("Wonderwall")).not.toBeInTheDocument();
  });

  it("shows a ? for a song whose key is not known yet", async () => {
    mocked.listSongs.mockResolvedValue([regular, { ...original, originalKey: "", bandKey: "" }]);
    renderPage();
    const row = (await screen.findByText("My Demo")).closest("a")!;
    expect(within(row).getByText("?")).toHaveTextContent("Key: ?");
    const other = screen.getByText("Wonderwall").closest("a")!;
    expect(within(other).getByText("C")).toHaveClass("key-chip");
  });

  it("marks songs that have no chords yet", async () => {
    mocked.listSongs.mockResolvedValue([{ ...regular, hasChords: false }, { ...original, hasChords: true }]);
    renderPage();
    const row = (await screen.findByText("Wonderwall")).closest("a")!;
    expect(within(row).getByText("No chords yet")).toBeInTheDocument();
    expect(screen.getAllByText("No chords yet")).toHaveLength(1);
  });

  it("does not render an empty artist line", async () => {
    renderPage();
    const row = (await screen.findByText("My Demo")).closest("a")!;
    // Only its badge: nothing stands where an artist would.
    expect(row.querySelector(".song-who")!.children).toHaveLength(1);
  });
});

describe("SongsPage search and list (as on main)", () => {
  it("lists songs A–Z, each opening its song page", async () => {
    mocked.listSongs.mockResolvedValue([regular, original, { ...base, id: "s3", title: "Alpha" }]);
    renderPage();
    await screen.findByText("Wonderwall");
    const titles = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/songs/s")).map((a) => a.querySelector("strong")!.textContent);
    expect(titles).toEqual(["Alpha", "My Demo", "Wonderwall"]);
    expect(screen.getByText("Wonderwall").closest("a")).toHaveAttribute("href", "/songs/s1");
    expect(screen.getByRole("link", { name: /Add song/ })).toHaveAttribute("href", "/songs/new");
  });

  it("searches by artist too, ignoring case, and says No matches.", async () => {
    renderPage();
    await screen.findByText("Wonderwall");
    fireEvent.change(screen.getByLabelText("Search songs"), { target: { value: "OASIS" } });
    expect(screen.getByText("Wonderwall")).toBeInTheDocument();
    expect(screen.queryByText("My Demo")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search songs"), { target: { value: "zzz" } });
    expect(screen.getByText("No matches.")).toBeInTheDocument();
  });

  it('finds "Señorita" when "senorita" is typed', async () => {
    mocked.listSongs.mockResolvedValue([regular, { ...base, id: "s3", title: "Se\u00f1orita" }]);
    renderPage();
    await screen.findByText("Wonderwall");
    fireEvent.change(screen.getByLabelText("Search songs"), { target: { value: "senorita" } });
    expect(screen.getByText("Se\u00f1orita")).toBeInTheDocument();
    expect(screen.queryByText("Wonderwall")).not.toBeInTheDocument();
  });

  it("says when there are no songs yet", async () => {
    mocked.listSongs.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("No songs yet. Add the first one.")).toBeInTheDocument();
  });

  it("shows the load error", async () => {
    mocked.listSongs.mockRejectedValue(new Error("offline"));
    renderPage();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

describe("SongsPage filter chips", () => {
  const cover = { ...regular, hasChords: true };
  const noChords = { ...base, id: "s3", title: "Bare", hasChords: false };
  const chip = (name: string) => within(screen.getByRole("group", { name: "Filter songs" })).getByRole("button", { name });
  const shownTitles = () => Array.from(document.querySelectorAll(".list-row strong"), (e) => e.textContent);

  beforeEach(() => mocked.listSongs.mockResolvedValue([cover, original, noChords]));

  it("starts on All", async () => {
    renderPage();
    await screen.findByText("Wonderwall");
    expect(chip("All")).toHaveAttribute("aria-pressed", "true");
    expect(shownTitles()).toEqual(["Bare", "My Demo", "Wonderwall"]);
  });

  it("filters to covers (no mp3), originals (with an mp3) and songs with no chords yet", async () => {
    renderPage();
    await screen.findByText("Wonderwall");
    fireEvent.click(chip("Covers"));
    expect(chip("Covers")).toHaveAttribute("aria-pressed", "true");
    expect(chip("All")).toHaveAttribute("aria-pressed", "false");
    expect(shownTitles()).toEqual(["Bare", "Wonderwall"]);
    fireEvent.click(chip("Originals"));
    expect(shownTitles()).toEqual(["My Demo"]);
    fireEvent.click(chip("No chords"));
    expect(shownTitles()).toEqual(["Bare"]);
    fireEvent.click(chip("All"));
    expect(shownTitles()).toEqual(["Bare", "My Demo", "Wonderwall"]);
  });

  it("works together with the search, and asks nothing more of the server", async () => {
    renderPage();
    await screen.findByText("Wonderwall");
    fireEvent.click(chip("Covers"));
    fireEvent.change(screen.getByLabelText("Search songs"), { target: { value: "demo" } });
    expect(screen.getByText("No matches.")).toBeInTheDocument();
    expect(mocked.listSongs).toHaveBeenCalledTimes(1);
  });
});

describe("SongsPage with nothing to show", () => {
  it("has one Add song, in the box that says there are no songs yet", async () => {
    mocked.listSongs.mockResolvedValue([]);
    renderPage();
    const box = (await screen.findByText("No songs yet. Add the first one.")).parentElement!;
    expect(screen.getAllByRole("link", { name: "Add song" })).toEqual([within(box).getByRole("link")]);
  });

  it.each([true, false])("Add song keeps the focus, if it had that (%s), when it moves into that box", async (had) => {
    const list = later();
    mocked.listSongs.mockReturnValue(list.promise);
    renderPage();
    const addSong = () => screen.getByRole("link", { name: "Add song" });
    if (had) addSong().focus();
    await list.answer([]);
    expect(screen.getByText(/No songs yet/).parentElement).toContainElement(addSong());
    expect(document.activeElement).toBe(had ? addSong() : document.body);
  });

  it("keeps Add song at the top when the search finds nothing", async () => {
    renderPage();
    await screen.findByText("Wonderwall");
    fireEvent.change(screen.getByLabelText("Search songs"), { target: { value: "zzz" } });
    const none = screen.getByText("No matches.");
    expect(screen.getByRole("link", { name: "Add song" }).closest(".page-head")).not.toBeNull();
    expect(none).toHaveClass("empty");
  });
});
