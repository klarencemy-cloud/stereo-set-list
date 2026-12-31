import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

vi.mock("../../src/app/api", async () => ({
  ...(await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api")),
  api: { listGigs: vi.fn(), listEvents: vi.fn(), listCategories: vi.fn(), deleteEvent: vi.fn() },
}));

import { api, ApiError } from "../../src/app/api";
import type { CalendarState } from "../../src/app/calendarPlace";
import { changeList, withoutRow } from "../../src/app/listCache";
import CalendarPage from "../../src/app/pages/CalendarPage";
import { aGig, anEvent, loseInternet, setOnline, startCalendar } from "./calendarBand";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const EVENTS = [anEvent(), anEvent({ id: "e2", title: "Demo", categoryId: "c2", date: "2027-02-03", start: "", end: "" }), anEvent({ id: "e3", title: "Long ago", date: "2026-11-02" })];
beforeEach(() => startCalendar(mocked, { gigs: [aGig()], events: EVENTS }));
afterEach(() => vi.useRealTimers());

function Elsewhere() {
  const { pathname, state } = useLocation();
  return <p data-testid="elsewhere">{pathname} {JSON.stringify(state)}</p>;
}
const open = (state: CalendarState | null = null) =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[{ pathname: "/calendar", state }]}>
        <Routes>
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="*" element={<Elsewhere />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
  );
const day = (name: string | RegExp) => screen.findByRole("button", { name });
const TODAY = /^Friday 25 December \(today\)/;
const show = async (view: "Month" | "List") => fireEvent.click(await screen.findByRole("button", { name: view }));
const month = () => screen.getByRole("heading", { level: 2 });
const sheet = () => within(screen.getByRole("dialog"));

describe("the month", () => {
  it("shows today's month, with what is on said for every day", async () => {
    open();
    expect(await day("Friday 25 December (today). Rehearsal: New set, 19:00 to 22:00")).toHaveAttribute("aria-current", "date");
    expect(month()).toHaveTextContent("December 2026");
    expect(await day("Thursday 31 December. Gig: New Year party")).toBeInTheDocument();
    expect(await day("Saturday 26 December. nothing on")).toBeInTheDocument();
  });

  it("goes to other months and back to today's", async () => {
    open();
    await day(TODAY);
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(month()).toHaveTextContent("January 2027");
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(month()).toHaveTextContent("November 2026");
  });

  it("shows two of a full day and counts the rest", async () => {
    mocked.listEvents.mockResolvedValue(["a", "b", "c", "d"].map((id) => anEvent({ id })));
    open();
    expect(await day(TODAY)).toHaveTextContent("+2 more");
  });

  it("lets a long title break inside its narrow day", async () => {
    mocked.listEvents.mockResolvedValue([anEvent({ title: "Valentine" })]);
    open();
    expect(await day(/^Friday 25 December \(today\)\. Rehearsal: Valentine,/)).toHaveTextContent("Valen\u00adtine");
  });

  it("opens where it was left", async () => {
    const { unmount } = open();
    await day(TODAY);
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    unmount();
    open();
    await day(/^Friday 1 January/);
    expect(month()).toHaveTextContent("January 2027");
  });
});

const closesWithAnX = () => {
  expect(sheet().queryByRole("button", { name: "Cancel" })).toBeNull();
  fireEvent.click(sheet().getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
};

describe("a day", () => {
  it("only shows what is on, so it closes with an X", async () => {
    open();
    fireEvent.click(await day(TODAY));
    closesWithAnX();
  });

  it("opens with what is on, and a new event starts on it", async () => {
    open();
    fireEvent.click(await day(/^Thursday 31 December/));
    expect(sheet().getByRole("link", { name: /New Year party/ })).toHaveAttribute("href", "/gigs/g1");
    fireEvent.click(sheet().getByRole("link", { name: "New event on this day" }));
    expect(screen.getByTestId("elsewhere")).toHaveTextContent('/calendar/new {"show":"2026-12-31"}');
  });

  it("that is over takes no new event", async () => {
    open();
    fireEvent.click(await day(/^Tuesday 1 December/));
    expect(sheet().getByText("Nothing on this day.")).toBeInTheDocument();
    expect(sheet().queryByRole("link", { name: "New event on this day" })).toBeNull();
  });
});

describe("an event", () => {
  const openEvent = async () => {
    open();
    fireEvent.click(await day(TODAY));
    fireEvent.click(sheet().getByRole("button", { name: /New set/ }));
  };

  it("opens with all there is to know, and can be edited", async () => {
    await openEvent();
    for (const text of ["Rehearsal", "Friday 25 December 2026", "19:00 to 22:00", "Studio 5", "Bring cables"]) expect(sheet().getByText(text)).toBeInTheDocument();
    expect(sheet().getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/calendar/events/e1");
  });

  it("only shows it, so it closes with an X and has nothing to cancel", async () => {
    await openEvent();
    closesWithAnX();
  });

  it("is deleted after asking", async () => {
    mocked.deleteEvent.mockResolvedValue(undefined);
    await openEvent();
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    expect(mocked.deleteEvent).not.toHaveBeenCalled();
    expect(sheet().getByText(/25 December 2026\. This cannot be undone\./)).toBeInTheDocument();
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText('Deleted "New set".')).toBeInTheDocument();
    expect(await day("Friday 25 December (today). nothing on")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("counts as deleted when someone else was first", async () => {
    mocked.deleteEvent.mockRejectedValue(new ApiError(404, "Event not found"));
    await openEvent();
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText('Deleted "New set".')).toBeInTheDocument();
  });

  it("closes its sheet when someone else deleted it, and the focus goes back to the day", async () => {
    open();
    const opener = await day(TODAY);
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(sheet().getByRole("button", { name: /New set/ }));
    act(() => changeList("events", (rows) => withoutRow(rows, "e1")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await day("Friday 25 December (today). nothing on")).toHaveFocus();
  });

  it("stays, with the reason, when deleting fails", async () => {
    mocked.deleteEvent.mockRejectedValue(new ApiError(500, "The server had a problem."));
    await openEvent();
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    expect(await sheet().findByText("The server had a problem.")).toBeInTheDocument();
    expect(await day(/New set/)).toBeInTheDocument();
  });

  it("says which delete failed on the page, not in a sheet opened meanwhile", async () => {
    let refuse!: (e: unknown) => void;
    mocked.deleteEvent.mockReturnValue(new Promise<void>((_, reject) => (refuse = reject)));
    await openEvent();
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    fireEvent.click(sheet().getByRole("button", { name: "Cancel" }));
    fireEvent.click(await day(/^Thursday 31 December/));
    await act(async () => refuse(new ApiError(500, "The server had a problem.")));
    expect(sheet().queryByText(/The server had a problem/)).toBeNull();
    expect(screen.getByText('Could not delete "New set". The server had a problem.')).toBeInTheDocument();
  });

  it("leaves a sheet opened meanwhile alone when a slow delete arrives", async () => {
    let deleted!: () => void;
    mocked.deleteEvent.mockReturnValue(new Promise<void>((resolve) => (deleted = resolve)));
    await openEvent();
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    fireEvent.click(sheet().getByRole("button", { name: "Cancel" }));
    fireEvent.click(await day(/^Thursday 31 December/));
    await act(async () => deleted());
    expect(sheet().getByText(/New Year party/)).toBeInTheDocument();
    expect(await screen.findByText('Deleted "New set".')).toBeInTheDocument();
  });
});

describe("the list", () => {
  it("shows what is coming, and the past when asked", async () => {
    open();
    await show("List");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["December 2026", "February 2027"]);
    expect(screen.queryByText("Long ago")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show past" }));
    expect(screen.getByText("Long ago")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide past" }));
    expect(screen.queryByText("Long ago")).toBeNull();
  });

  const scrolledTo = (y: number) => Object.assign(window, { scrollY: y });
  /** jsdom lays nothing out: says that only this month of the list is on the screen. */
  const inSight = (month: string) =>
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const [top, bottom] = (this as HTMLElement).dataset.month === month ? [0, 600] : [5000, 5000];
      return { top, bottom } as DOMRect;
    });

  it("leaves the month it was scrolled to, also after coming back from a gig", async () => {
    const { unmount } = open();
    await show("List");
    scrolledTo(500);
    unmount();
    open();
    await screen.findByRole("heading", { level: 2, name: "February 2027" });
    inSight("2027-02-01");
    await show("Month");
    expect(month()).toHaveTextContent("February 2027");
    scrolledTo(0);
  });

  it("leaves the month Show past put at its top", async () => {
    open();
    await show("List");
    fireEvent.click(screen.getByRole("button", { name: "Show past" }));
    inSight("2026-11-01");
    await show("Month");
    expect(month()).toHaveTextContent("November 2026");
  });

  it("keeps showing the past when it is opened again", async () => {
    const { unmount } = open();
    await show("List");
    fireEvent.click(screen.getByRole("button", { name: "Show past" }));
    unmount();
    open();
    expect(await screen.findByText("Long ago")).toBeInTheDocument();
  });

  it("always has today", async () => {
    mocked.listEvents.mockResolvedValue([]);
    open();
    await show("List");
    expect(screen.getByRole("heading", { level: 3, name: "Friday 25 December (today)" })).toBeInTheDocument();
    expect(screen.getByText("Nothing on today")).toBeInTheDocument();
  });

  it("leads to a gig, which can lead back", async () => {
    open();
    await show("List");
    fireEvent.click(screen.getByRole("link", { name: /New Year party/ }));
    expect(screen.getByTestId("elsewhere")).toHaveTextContent('/gigs/g1 {"from":"calendar"}');
  });
});

describe("the page", () => {
  it("opens on the date it was asked for, and says what was done", async () => {
    open({ show: "2027-02-03", status: "Added on Wed 3 Feb." });
    await day(/^Wednesday 3 February/);
    expect(month()).toHaveTextContent("February 2027");
    expect(await screen.findByText("Added on Wed 3 Feb.")).toBeInTheDocument();
  });

  it("explains itself while there is nothing in it", async () => {
    startCalendar(mocked);
    open();
    const note = await screen.findByText("Nothing planned yet");
    // Under the calendar's own buttons, over its days.
    expect(screen.getByRole("group", { name: "Show as" }).compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(note.compareDocumentPosition(await day(TODAY))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText(/Your gigs appear here by themselves\./)).toBeInTheDocument();
    expect(await day(TODAY)).toBeInTheDocument();
  });

  it("can only be looked at without internet", async () => {
    setOnline(false);
    open();
    await day(TODAY);
    expect(screen.getByRole("button", { name: "New event" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit categories" })).toBeDisabled();
    fireEvent.click(await day(TODAY));
    expect(screen.getByText("No internet")).toBeInTheDocument();
    expect(sheet().getByRole("button", { name: "New event on this day" })).toBeDisabled();
    fireEvent.click(sheet().getByRole("button", { name: /New set/ }));
    expect(sheet().getByRole("button", { name: "Edit" })).toBeDisabled();
    expect(sheet().getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("can't delete once the internet goes while it asks", async () => {
    open();
    fireEvent.click(await day(TODAY));
    fireEvent.click(sheet().getByRole("button", { name: /New set/ }));
    fireEvent.click(sheet().getByRole("button", { name: "Delete" }));
    loseInternet();
    expect(sheet().getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(sheet().getByText("Changes need internet.")).toBeInTheDocument();
  });

  it("names the colours", async () => {
    open();
    const legend = await screen.findByRole("list", { name: "What the colours mean" });
    expect(within(legend).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Gig", "Rehearsal", "Recording"]);
  });

  it("says why it is empty when loading fails", async () => {
    mocked.listEvents.mockRejectedValue(new ApiError(500, "The server had a problem."));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem.");
    await waitFor(() => expect(screen.queryByRole("button", { name: TODAY })).toBeNull());
  });
});
