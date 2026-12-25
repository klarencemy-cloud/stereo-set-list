import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import type { CalendarEvent, Category } from "../../src/shared/calendar";
import type { Gig } from "../../src/shared/types";
import { calendarPlace } from "../../src/app/calendarPlace";
import { clearLists } from "../../src/app/listCache";

// A made-up band's calendar, on Friday 25 December 2026.

export const REHEARSAL: Category = { id: "c1", name: "Rehearsal", colour: "green", updatedAt: "c1-v1" };
export const RECORDING: Category = { id: "c2", name: "Recording", colour: "orange", updatedAt: "c2-v1" };

export const anEvent = (fields: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: "e1", title: "New set", categoryId: "c1", date: "2026-12-25", start: "19:00", end: "22:00", location: "Studio 5", notes: "Bring cables", updatedAt: "e1-v1", ...fields,
});

export const aGig = (fields: Partial<Gig> = {}): Gig => ({ id: "g1", name: "New Year party", date: "2026-12-31", setlist: [], updatedAt: "g1-v1", ...fields }) as Gig;

type Mocked = Record<string, ReturnType<typeof vi.fn>>;

/** For beforeEach: today is 25 December 2026, nothing is remembered from the test before, and the API has these lists. */
export function startCalendar(mocked: Mocked, { gigs = [] as Gig[], events = [] as CalendarEvent[], categories = [REHEARSAL, RECORDING] } = {}) {
  vi.restoreAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 25, 12) });
  // jsdom has no scrolling.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  Object.assign(calendarPlace, { view: "month", month: "", showPast: false, scrollY: 0, landed: 0 });
  clearLists();
  for (const fn of Object.values(mocked)) fn.mockReset();
  mocked.listGigs?.mockResolvedValue(gigs);
  mocked.listEvents?.mockResolvedValue(events);
  mocked.listCategories?.mockResolvedValue(categories);
}

export function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
}

/** While something is already on the screen. */
export function loseInternet() {
  setOnline(false);
  fireEvent(window, new Event("offline"));
}
