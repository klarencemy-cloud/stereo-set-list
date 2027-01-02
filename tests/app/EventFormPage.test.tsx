import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";

vi.mock("../../src/app/api", async () => ({
  ...(await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api")),
  api: { listEvents: vi.fn(), listCategories: vi.fn(), createEvents: vi.fn(), updateEvent: vi.fn(), createCategory: vi.fn() },
}));

import { api, ApiError } from "../../src/app/api";
import { changeList, loadList, useList } from "../../src/app/listCache";
import EventFormPage from "../../src/app/pages/EventFormPage";
import { anEvent, RECORDING, REHEARSAL, startCalendar } from "./calendarBand";
import { later } from "./later";
import { answer, asked } from "./question";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => startCalendar(mocked, { events: [anEvent()] }));
afterEach(() => vi.useRealTimers());

/** Stands in for the calendar: shows what it was asked to show and say. */
const Calendar = () => <p data-testid="calendar">{JSON.stringify(useLocation().state)}</p>;

async function open(path = "/calendar/new", show?: string) {
  const router = createMemoryRouter(
    [
      { path: "/calendar", element: <Calendar /> },
      { path: "/songs", element: <p>songs</p> },
      { path: "/calendar/new", element: <EventFormPage /> },
      { path: "/calendar/events/:id", element: <EventFormPage /> },
    ],
    { initialEntries: [{ pathname: path, state: show ? { show } : null }] },
  );
  render(<RouterProvider router={router} />);
  await screen.findByRole("heading", { level: 1 });
  return router;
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

  it("can't be in the past after a midnight that came while it was typed", async () => {
    await open();
    await type("Vocals");
    vi.setSystemTime(new Date(2026, 11, 26, 0, 5));
    save();
    expect(await screen.findByText("The date can't be in the past.")).toBeVisible();
    expect(mocked.createEvents).not.toHaveBeenCalled();
  });

  it("has one wheel open at a time, and says when the end is the next day", async () => {
    await open();
    await title();
    fireEvent.click(screen.getByRole("button", { name: /^Starts:/ }));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Starts" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /^Ends:/ }));
    expect(screen.getAllByRole("spinbutton").map((el) => el.getAttribute("aria-label"))).toEqual(["Ends, hour", "Ends, minutes"]);
    for (const key of "01") fireEvent.keyDown(screen.getByRole("spinbutton", { name: "Ends, hour" }), { key });
    const ends = screen.getByRole("dialog", { name: "Ends" });
    expect(within(ends).getByText("the next day")).toBeVisible();
    fireEvent.click(within(ends).getByRole("button", { name: "No end" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Ends: No end" })).toBeVisible();
  });

  it("leaves the page the band member went to alone when the save is done late", async () => {
    const made = later<unknown>();
    mocked.createEvents.mockReturnValue(made.promise);
    await open();
    await type("Vocals");
    save();
    fireEvent.click(screen.getByRole("button", { name: "Cancel without saving" }));
    await answer("Leave without saving");
    const left = await calendar();
    await made.answer([anEvent()]);
    expect(await calendar()).toEqual(left);
  });

  it.each([
    ["the page the band member pressed", "/songs", null],
    ["the calendar, which says so", "/calendar", { show: "2026-12-25", status: "Added on Fri 25 Dec." }],
  ])("goes on to %s when the save is done while it asks", async (_where, path, state) => {
    const made = later<unknown>();
    mocked.createEvents.mockReturnValue(made.promise);
    const router = await open();
    await type("Vocals");
    save();
    await act(() => router.navigate(path));
    expect(asked()).not.toBeNull();
    await made.answer([anEvent({ id: "e2", date: "2026-12-25" })]);
    expect(asked()).toBeNull();
    expect(router.state.location).toMatchObject({ pathname: path, state });
  });

  it.each([
    ["before", [anEvent()]],
    ["after", [anEvent(), anEvent({ id: "e2" })]],
  ])("is once on a calendar that loaded %s it was stored, when the save is done late", async (_when, loaded) => {
    const made = later<unknown>();
    mocked.createEvents.mockReturnValue(made.promise);
    await open();
    await type("Vocals");
    save();
    fireEvent.click(screen.getByRole("button", { name: "Cancel without saving" }));
    await answer("Leave without saving");
    mocked.listEvents.mockResolvedValue(loaded);
    const calendarList = renderHook(() => useList("events"));
    await waitFor(() => expect(calendarList.result.current.list).toHaveLength(loaded.length));
    await made.answer([anEvent({ id: "e2" })]);
    expect(calendarList.result.current.list!.map((e) => e.id)).toEqual(["e1", "e2"]);
  });

  it("leaves the calendar where it was when it is closed", async () => {
    await open("/calendar/new", "2026-12-30");
    await title();
    fireEvent.click(screen.getByRole("button", { name: "Cancel without saving" }));
    expect(await calendar()).toEqual({});
  });

  it("can't end when it starts", async () => {
    await open();
    await type("Vocals");
    // An empty end opens an hour after the start; one hour back is the start itself.
    rollHour("Ends", "ArrowUp");
    const ends = screen.getByRole("dialog", { name: "Ends" });
    expect(within(ends).getByText("The end is the same as the start.")).toBeVisible();
    fireEvent.keyDown(ends, { key: "Escape" });
    expect(screen.getByText("The end is the same as the start.")).toBeVisible();
    save();
    expect(mocked.createEvents).not.toHaveBeenCalled();
  });

  it("explains when the last week is beyond the calendar", async () => {
    await open("/calendar/new", "9999-12-31");
    await type("Practice");
    fireEvent.change(screen.getByLabelText("Also add for the next"), { target: { value: "1" } });
    save();
    expect(screen.getByText("The last of these dates is too far away.")).toBeVisible();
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
    expect(screen.getByRole("button", { name: "Save event" })).not.toHaveAttribute("aria-disabled");
  });

  it("asks before what was typed is left", async () => {
    await open();
    await type("Vocals");
    fireEvent.click(screen.getByRole("button", { name: "Cancel without saving" }));
    await answer("Keep editing");
    expect(asked()).toBeNull();
    expect(await title()).toHaveValue("Vocals");
  });
});

describe("its category", () => {
  const button = () => screen.findByRole("button", { name: /^Category/ });
  const openMenu = async () => {
    fireEvent.click(await button());
    return within(screen.getByRole("dialog", { name: "Category" }));
  };

  it("is chosen from the band's categories", async () => {
    mocked.createEvents.mockResolvedValue([anEvent()]);
    await open();
    await type("Demo");
    const menu = await openMenu();
    expect(menu.getByRole("radio", { name: "Rehearsal" })).toHaveFocus();
    fireEvent.click(menu.getByRole("radio", { name: "Recording" }));
    expect(await button()).toHaveFocus();
    save();
    await calendar();
    expect(mocked.createEvents.mock.calls[0][0]).toMatchObject({ categoryId: "c2" });
  });

  it("can be added there, and is then chosen", async () => {
    mocked.createCategory.mockResolvedValue({ id: "c3", name: "Photos", colour: "purple", updatedAt: "x" });
    await open();
    fireEvent.click((await openMenu()).getByRole("button", { name: "Add a category" }));
    const name = screen.getByLabelText("Name of the new category");
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: "Photos" } });
    fireEvent.click(screen.getByRole("button", { name: "Add category" }));
    await waitFor(async () => expect(await button()).toHaveTextContent("Photos"));
    expect(mocked.createCategory).toHaveBeenCalledWith({ name: "Photos", colour: "purple" });
  });

  const PHOTOS = { id: "c3", name: "Photos", colour: "purple" as const, updatedAt: "x" };
  async function addPhotos() {
    fireEvent.click((await openMenu()).getByRole("button", { name: "Add a category" }));
    fireEvent.change(screen.getByLabelText("Name of the new category"), { target: { value: "Photos" } });
    fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  }

  it("isn't changed by a new one that was cancelled on its way", async () => {
    const made = later<unknown>();
    mocked.createCategory.mockReturnValue(made.promise);
    await open();
    await addPhotos();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await made.answer(PHOTOS);
    expect(await button()).toHaveTextContent("Rehearsal");
    expect((await openMenu()).getByRole("radio", { name: "Photos" })).toBeVisible();
  });

  it("stays the new one when an older list of categories arrives late", async () => {
    await loadList("categories");
    vi.setSystemTime(new Date(2026, 11, 25, 12, 5));
    const old = later<unknown>();
    mocked.listCategories.mockReturnValue(old.promise);
    mocked.createCategory.mockResolvedValue(PHOTOS);
    await open();
    await addPhotos();
    await waitFor(async () => expect(await button()).toHaveTextContent("Photos"));
    await old.answer([REHEARSAL, RECORDING]);
    expect(await button()).toHaveTextContent("Photos");
  });

  it("must be added or cancelled before saving", async () => {
    await open();
    await type("Demo");
    fireEvent.click((await openMenu()).getByRole("button", { name: "Add a category" }));
    fireEvent.change(screen.getByLabelText("Name of the new category"), { target: { value: "Photos" } });
    save();
    expect(screen.getByText("Add this category or cancel it first.")).toBeVisible();
    expect(mocked.createEvents).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Name of the new category")).toBeNull();
  });

  it("doesn't start the next new category with what was wrong with the last", async () => {
    await open();
    await type("Demo");
    fireEvent.click((await openMenu()).getByRole("button", { name: "Add a category" }));
    save();
    expect(screen.getByText("Add this category or cancel it first.")).toBeVisible();
    fireEvent.click((await openMenu()).getByRole("radio", { name: "Recording" }));
    fireEvent.click((await openMenu()).getByRole("button", { name: "Add a category" }));
    expect(screen.queryByText("Add this category or cancel it first.")).toBeNull();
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

  it("keeps a category this phone doesn't know yet", async () => {
    const photos = { id: "c3", name: "Photos", colour: "purple" as const, updatedAt: "x" };
    await loadList("categories");
    changeList("categories", () => [REHEARSAL, RECORDING]);
    mocked.listCategories.mockResolvedValue([REHEARSAL, RECORDING, photos]);
    mocked.listEvents.mockResolvedValue([anEvent({ categoryId: "c3" })]);
    mocked.updateEvent.mockResolvedValue(anEvent({ categoryId: "c3" }));
    await edit();
    expect(await screen.findByRole("button", { name: /^Category/ })).toHaveTextContent("Photos");
    await type("Old set");
    save();
    await calendar();
    expect(mocked.updateEvent).toHaveBeenCalledWith("e1", { title: "Old set" }, "e1-v1");
  });

  it("never sends a category nobody chose", async () => {
    mocked.listEvents.mockResolvedValue([anEvent({ categoryId: "made a moment ago" })]);
    mocked.updateEvent.mockResolvedValue(anEvent());
    await edit();
    await type("Old set");
    save();
    await calendar();
    expect(mocked.updateEvent).toHaveBeenCalledWith("e1", { title: "Old set" }, "e1-v1");
  });

  it("sends the category it shows once the chosen one turned out to be deleted", async () => {
    const photos = { id: "c3", name: "Photos", colour: "purple" as const, updatedAt: "x" };
    mocked.listEvents.mockResolvedValue([anEvent({ categoryId: "c2" })]);
    mocked.listCategories.mockResolvedValue([REHEARSAL, RECORDING, photos]);
    mocked.updateEvent.mockRejectedValueOnce(new ApiError(400, "That category was deleted. Choose another one."));
    await edit();
    const button = () => screen.findByRole("button", { name: /^Category/ });
    fireEvent.click(await button());
    fireEvent.click(screen.getByRole("radio", { name: "Photos" }));
    mocked.listCategories.mockResolvedValue([REHEARSAL, RECORDING]);
    save();
    await waitFor(async () => expect(await button()).toHaveTextContent("Rehearsal"));
    mocked.updateEvent.mockResolvedValue(anEvent());
    save();
    await calendar();
    expect(mocked.updateEvent).toHaveBeenLastCalledWith("e1", { categoryId: "c1" }, "e1-v1");
  });

  it("asks the server itself for the event and the categories", async () => {
    await edit();
    await title();
    expect(mocked.listEvents).toHaveBeenCalledWith({ fresh: true });
    expect(mocked.listCategories).toHaveBeenCalledWith({ fresh: true });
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

  it("leaves why where it is until the answer, so Save doesn't move, and says it anew", async () => {
    mocked.updateEvent.mockRejectedValueOnce(new ApiError(500, "The server is down."));
    await edit();
    await type("My set");
    save();
    const first = await screen.findByRole("alert");
    const { promise, fail } = later();
    mocked.updateEvent.mockReturnValue(promise as never);
    save();
    expect(screen.getByRole("alert")).toBe(first);
    await fail(new ApiError(500, "The server is down."));
    expect(screen.getByRole("alert")).toHaveTextContent("The server is down.");
    expect(screen.getByRole("alert")).not.toBe(first);
  });

  it("keeps one event's answers off another event's form", async () => {
    mocked.listEvents.mockResolvedValue([anEvent(), anEvent({ id: "e2", title: "Second", updatedAt: "e2-v1" })]);
    const saved = later();
    mocked.updateEvent.mockReturnValue(saved.promise);
    const router = await edit();
    await type("My set");
    save();
    await act(() => router.navigate("/calendar/events/e2"));
    await answer("Leave without saving");
    await waitFor(async () => expect(await title()).toHaveValue("Second"));
    expect(screen.getByRole("button", { name: "Save event" })).not.toHaveAttribute("aria-disabled");
    await saved.fail(new ApiError(409, "Someone else changed this event.", anEvent({ title: "Their set", updatedAt: "e1-v2" })));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await title()).toHaveValue("Second");
  });

  it("says so when it was deleted meanwhile, and keeps what was typed", async () => {
    mocked.updateEvent.mockRejectedValueOnce(new ApiError(404, "event not found"));
    await edit();
    await type("My set");
    save();
    expect(await screen.findByText("This event was deleted.")).toBeVisible();
    expect(await title()).toHaveValue("My set");
  });

  it("says so when it was deleted", async () => {
    mocked.listEvents.mockResolvedValue([]);
    await edit();
    expect(await screen.findByText("This event was deleted.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save event" })).toBeNull();
    // The way out while there is no form to save.
    expect(screen.queryByRole("button", { name: "Cancel without saving" })).toBeNull();
    const close = screen.getByRole("button", { name: "Close without saving" });
    // Before the heading, so it is also the first thing the Tab key comes to.
    expect(close.compareDocumentPosition(screen.getByRole("heading", { level: 1 }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(close);
    await calendar();
  });

  it("keeps the focus on what the page is once the event is here", async () => {
    const events = later<unknown>();
    mocked.listEvents.mockReturnValue(events.promise);
    await edit();
    const heading = () => screen.getByRole("heading", { name: "Edit event" });
    await waitFor(() => expect(heading()).toHaveFocus());
    await events.answer([anEvent()]);
    await title();
    expect(heading()).toHaveFocus();
  });
});
