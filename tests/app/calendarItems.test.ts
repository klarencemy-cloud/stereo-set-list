import { describe, expect, it } from "vitest";
import { calendarItems, itemFacts, categoryWord, monthStart, monthWeeks, timeWords } from "../../src/app/calendarItems";
import { formatDateNear, formatDayMonth, formatFullDate, formatLongDate, formatMonth, formatShortDate, shortParts } from "../../src/app/formatDate";
import { FIRST_CATEGORIES } from "../../src/shared/calendar";
import type { CalendarEvent } from "../../src/shared/calendar";
import type { Gig } from "../../src/shared/types";

const event = (id: string, date: string, start = "", more: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, date, start, title: id, categoryId: FIRST_CATEGORIES[0].id, end: "", location: "", notes: "", updatedAt: "v1", ...more,
});
const gig = (id: string, date: string, more: Partial<Gig> = {}) => ({ id, name: id, date, setlist: [], updatedAt: "v1", ...more }) as Gig;

describe("calendarItems", () => {
  it("puts gigs and events in one order: date, no time first, then start, a gig before an event", () => {
    const items = calendarItems(
      [gig("gig at 7", "2026-12-31", { start: "19:00" }), gig("gig", "2026-12-31")],
      [event("next day", "2027-01-01"), event("at 7", "2026-12-31", "19:00"), event("after midnight", "2026-12-31", "00:30"), event("all day", "2026-12-31")],
      FIRST_CATEGORIES,
    );
    expect(items.map((i) => i.title)).toEqual(["gig", "all day", "after midnight", "gig at 7", "at 7", "next day"]);
  });

  it("gives an event its category, and calls a gig a gig", () => {
    const [aGig, anEvent] = calendarItems([gig("g", "2026-12-31")], [event("e", "2026-12-31", "", { categoryId: FIRST_CATEGORIES[1].id })], FIRST_CATEGORIES);
    expect([aGig, anEvent].map(categoryWord)).toEqual(["Gig", "Recording"]);
    expect(anEvent).toMatchObject({ category: { name: "Recording", colour: "orange" } });
  });

  it("says only the facts that are known, and the category only when the title doesn't", () => {
    const facts = (e: Partial<CalendarEvent>) => itemFacts(calendarItems([], [event("x", "2026-12-31", "19:00", e)], FIRST_CATEGORIES)[0]);
    expect(facts({ title: "Rehearsal", end: "22:00", location: "Studio 9" })).toBe("19:00 to 22:00 · Studio 9");
    expect(facts({ title: "Full set" })).toBe("Rehearsal · 19:00");
    expect(itemFacts(calendarItems([gig("g", "2026-12-31")], [], [])[0])).toBe("Gig · No songs yet");
  });
});

it.each([
  ["event", "", "", "All day"],
  ["gig", "", "", ""],
  ["gig", "19:00", "", "19:00"],
  ["event", "21:00", "01:00", "21:00 to 01:00 the next day"],
] as const)("words the time of a %s from '%s' to '%s'", (kind, start, end, words) => {
  expect(timeWords({ kind, start, end })).toBe(words);
});

describe("months", () => {
  it("has whole weeks from Monday, with the days around the month", () => {
    const weeks = monthWeeks("2026-12-25");
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toBe("2026-11-30");
    expect(weeks[4][6]).toBe("2027-01-03");
    expect(monthWeeks("2027-02-01")).toHaveLength(4);
  });

  it("moves over the end of a year", () => {
    expect(monthStart("2026-12-31", 1)).toBe("2027-01-01");
    expect(monthStart("2027-01-31", -1)).toBe("2026-12-01");
  });

  it("words dates", () => {
    expect([formatLongDate, formatFullDate, formatShortDate, formatDayMonth, formatMonth].map((f) => f("2026-12-25"))).toEqual([
      "Friday 25 December", "Friday 25 December 2026", "Fri 25 Dec", "25 December", "December 2026",
    ]);
    expect(shortParts("2026-12-25")).toEqual({ weekday: "Fri", day: "25", month: "Dec" });
    expect(["2026-12-25", "2027-01-08"].map((date) => formatDateNear(date, "2026-12-01"))).toEqual(["Fri 25 Dec", "Fri 8 Jan 2027"]);
  });
});
