import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";

vi.mock("../../src/app/api", async () => ({
  ...(await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api")),
  api: { listEvents: vi.fn(), listCategories: vi.fn(), createEvents: vi.fn(), updateEvent: vi.fn(), createCategory: vi.fn() },
}));

import { api, ApiError } from "../../src/app/api";
import EventFormPage from "../../src/app/pages/EventFormPage";
import { anEvent, startCalendar } from "./calendarBand";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => startCalendar(mocked, { events: [anEvent()] }));
afterEach(() => vi.useRealTimers());

/** Stands in for the calendar: shows what it was asked to show and say. */
const Calendar = () => <p data-testid="calendar">{JSON.stringify(useLocation().state)}</p>;

async function open(path = "/calendar/new", show?: string) {
  const router = createMemoryRouter(
    [
      { path: "/calendar", element: <Calendar /> },
      { path: "/calendar/new", element: <EventFormPage /> },
      { path: "/calendar/events/:id", element: <EventFormPage /> },
    ],
    { initialEntries: [{ pathname: path, state: show ? { show } : null }] },
  );
  render(<RouterProvider router={router} />);
  await screen.findByRole("heading", { level: 1 });
}
const title = () => screen.findByRole("textbox", { name: "Title" });
const type = async (text: string) => fireEvent.change(await title(), { target: { value: text } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save event" }));
const calendar = async () => JSON.parse((await screen.findByTestId("calendar")).textContent!);
const rollHour = (label: string, key: string) => {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}:`) }));
  fireEvent.keyDown(screen.getByRole("spinbutton", { name: `${label}, hour` }), { key });
};

describe("a new event", () => {
  it("is made on the asked day with only a title, and the calendar opens there and says so", async () => {
    mocked.createEvents.mockResolvedValue([anEvent({ id: "e2", date: "2026-12-30" })]);
    await open("/calendar/new", "2026-12-30");
    await type("Vocals");
    save();
    expect(await calendar()).toEqual({ show: "2026-12-30", status: "Added on Wed 30 Dec." });
    expect(mocked.createEvents).toHaveBeenCalledWith({
      title: "Vocals", categoryId: "c1", date: "2026-12-30", start: "19:00", end: "", location: "", notes: "", weeks: 0,
    });
  });

  it("starts on today when the asked day is over", async () => {
    await open("/calendar/new", "2026-12-24");
    await title();
    expect(screen.getByLabelText("Date")).toHaveValue("2026-12-25");
  });

  it("needs a title, and goes to it", async () => {
    await open();
    await title();
    save();
    expect(await screen.findByText("Enter a title.")).toBeVisible();
    expect(await title()).toHaveFocus();
    expect(await title()).toHaveAccessibleDescription("Enter a title.");
    expect(mocked.createEvents).not.toHaveBeenCalled();
  });

  it("can't be in the past", async () => {
    await open();
    await type("Vocals");
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-24" } });
    save();
    expect(screen.getByText("The date can't be in the past.")).toBeVisible();
    expect(screen.getByLabelText("Date")).toHaveFocus();
    expect(mocked.createEvents).not.toHaveBeenCalled();
  });

  it("can't end when it starts", async () => {
    await open();
    await type("Vocals");
    // An empty end opens an hour after the start; one hour back is the start itself.
    rollHour("Ends", "ArrowUp");
    expect(screen.getByText("The end is the same as the start.")).toBeVisible();
    save();
    expect(mocked.createEvents).not.toHaveBeenCalled();
  });

  it("is added for more weeks as separate events", async () => {
    mocked.createEvents.mockResolvedValue([anEvent(), anEvent({ id: "e2" }), anEvent({ id: "e3" })]);
    await open();
    await type("Vocals");
    expect(screen.getByText("Makes 1 event.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Also add for the next"), { target: { value: "2" } });
    expect(screen.getByText("Makes 3 separate events, up to 8 January.")).toBeVisible();
    save();
    expect(await calendar()).toMatchObject({ status: "Added 3 events, up to 8 January." });
    expect(mocked.createEvents.mock.calls[0][0]).toMatchObject({ weeks: 2 });
  });

  it("sends no times when it is all day", async () => {
    mocked.createEvents.mockResolvedValue([anEvent()]);
    await open();
    await type("Festival");
    fireEvent.click(screen.getByRole("switch", { name: "All day" }));
    expect(screen.queryByRole("button", { name: /^Starts/ })).toBeNull();
    save();
    await calendar();
    expect(mocked.createEvents.mock.calls[0][0]).toMatchObject({ start: "", end: "" });
  });

  it("keeps everything typed when saving fails", async () => {
    mocked.createEvents.mockRejectedValue(new ApiError(500, "The server had a problem."));
    await open();
    await type("Vocals");
    save();
    expect(await screen.findByText("The server had a problem.")).toBeVisible();
    expect(await title()).toHaveValue("Vocals");
    expect(screen.getByRole("button", { name: "Save event" })).toBeEnabled();
  });

  it("asks before what was typed is left", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await open();
    await type("Vocals");
    fireEvent.click(screen.getByRole("button", { name: "Close without saving" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(await title()).toHaveValue("Vocals");
  });
});

describe("its category", () => {
  const button = () => screen.findByRole("button", { name: /^Category/ });
  const openMenu = async () => {
    fireEvent.click(await button());
    return within(screen.getByRole("menu"));
  };

  it("is chosen from the band's categories", async () => {
    mocked.createEvents.mockResolvedValue([anEvent()]);
    await open();
    await type("Demo");
    const menu = await openMenu();
    expect(menu.getByRole("menuitemradio", { name: "Rehearsal" })).toHaveFocus();
    fireEvent.click(menu.getByRole("menuitemradio", { name: "Recording" }));
    expect(await button()).toHaveFocus();
    save();
    await calendar();
    expect(mocked.createEvents.mock.calls[0][0]).toMatchObject({ categoryId: "c2" });
  });

  it("can be added there, and is then chosen", async () => {
    mocked.createCategory.mockResolvedValue({ id: "c3", name: "Photos", colour: "purple", updatedAt: "x" });
    await open();
    fireEvent.click((await openMenu()).getByRole("menuitem", { name: "Add a category" }));
    const name = screen.getByLabelText("Name of the new category");
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: "Photos" } });
    fireEvent.click(screen.getByRole("button", { name: "Add category" }));
    await waitFor(async () => expect(await button()).toHaveTextContent("Photos"));
    expect(mocked.createCategory).toHaveBeenCalledWith({ name: "Photos", colour: "purple" });
  });

  it("must be added or cancelled before saving", async () => {
    await open();
    await type("Demo");
    fireEvent.click((await openMenu()).getByRole("menuitem", { name: "Add a category" }));
    fireEvent.change(screen.getByLabelText("Name of the new category"), { target: { value: "Photos" } });
    save();
    expect(screen.getByText("Add this category or cancel it first.")).toBeVisible();
    expect(mocked.createEvents).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Name of the new category")).toBeNull();
  });
});

describe("editing an event", () => {
  const edit = () => open("/calendar/events/e1");

  it("sends only what changed, with the version it was loaded at", async () => {
    mocked.updateEvent.mockResolvedValue(anEvent({ title: "Old set" }));
    await edit();
    await type("Old set");
    expect(screen.queryByLabelText("Also add for the next")).toBeNull();
    save();
    expect(await calendar()).toEqual({ show: "2026-12-25", status: "Saved." });
    expect(mocked.updateEvent).toHaveBeenCalledWith("e1", { title: "Old set" }, "e1-v1");
  });

  it("sends nothing when nothing changed", async () => {
    await edit();
    await title();
    save();
    expect(await calendar()).toEqual({ show: "2026-12-25" });
    expect(mocked.updateEvent).not.toHaveBeenCalled();
  });

  it("lets a past event be corrected", async () => {
    mocked.listEvents.mockResolvedValue([anEvent({ date: "2026-12-01" })]);
    mocked.updateEvent.mockResolvedValue(anEvent({ date: "2026-12-01" }));
    await edit();
    await type("Old set");
    save();
    expect(await calendar()).toMatchObject({ show: "2026-12-01", status: "Saved." });
  });

  it("offers someone else's version instead of writing over it", async () => {
    const theirs = anEvent({ title: "Their set", updatedAt: "e1-v2" });
    mocked.updateEvent.mockRejectedValueOnce(new ApiError(409, "Someone else changed this event. Reload to see their changes.", theirs));
    await edit();
    await type("My set");
    save();
    expect(await screen.findByText("Someone else changed this event. Reload to see their changes.")).toBeVisible();
    expect(await title()).toHaveValue("My set");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await title()).toHaveValue("Their set");
    mocked.updateEvent.mockResolvedValue(theirs);
    await type("My set");
    save();
    await calendar();
    expect(mocked.updateEvent).toHaveBeenLastCalledWith("e1", { title: "My set" }, "e1-v2");
  });

  it("says so when it was deleted", async () => {
    mocked.listEvents.mockResolvedValue([]);
    await edit();
    expect(await screen.findByText("This event was deleted.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save event" })).toBeNull();
  });
});
