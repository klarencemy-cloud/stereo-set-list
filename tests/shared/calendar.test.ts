import { describe, expect, it } from "vitest";
import { addDays, categoryNameProblem, categoryOf, daysBetween, FIRST_CATEGORIES, isDate, isTime, timesProblem, weeklyDates } from "../../src/shared/calendar";

it.each([
  ["2026-12-25", "2026-12-25", 0],
  ["2026-12-31", "2027-01-01", 1],
  // Over the night the clocks change in many countries.
  ["2027-03-27", "2027-03-29", 2],
  ["2028-02-28", "2028-03-01", 2],
])("from %s to %s is %i days", (from, to, days) => {
  expect(daysBetween(from, to)).toBe(days);
});

describe("dates and times", () => {
  it("moves a date over the end of a month, a year and a leap day", () => {
    expect(addDays("2026-12-25", 7)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("gives the date itself and one for each further week", () => {
    expect(weeklyDates("2026-12-25", 0)).toEqual(["2026-12-25"]);
    expect(weeklyDates("2026-12-25", 2)).toEqual(["2026-12-25", "2027-01-01", "2027-01-08"]);
  });

  it("knows a real date and a real time", () => {
    expect(["2026-12-25", "2028-02-29"].every(isDate)).toBe(true);
    expect(["2027-02-29", "2026-13-01", "2026-04-31", "0000-01-01", "25-12-2026", "", 5, null].some(isDate)).toBe(false);
    expect(["00:00", "19:05", "23:59"].every(isTime)).toBe(true);
    expect(["24:00", "9:00", "19:60", "19:00:00", "", null].some(isTime)).toBe(false);
  });

  it("refuses an end without a start, or at the start, but not one after midnight", () => {
    expect(timesProblem("19:00", "19:00")).toBe("The end is the same as the start.");
    expect(timesProblem("", "19:00")).toBe("An event with an end needs a start.");
    for (const [start, end] of [["", ""], ["19:00", ""], ["19:00", "22:00"], ["21:00", "01:00"]]) expect(timesProblem(start, end)).toBeNull();
  });
});

describe("categories", () => {
  it("refuses a name that is empty, a gig's, or taken, whatever the capital letters", () => {
    expect(categoryNameProblem("  ", FIRST_CATEGORIES)).toBe("Give the category a name.");
    expect(categoryNameProblem(" gig ", FIRST_CATEGORIES)).toBe("Gigs are already on the calendar. Choose another name.");
    expect(categoryNameProblem("REHEARSAL", FIRST_CATEGORIES)).toBe('The band already has "Rehearsal". Choose another name.');
    expect(categoryNameProblem("Photo shoot", FIRST_CATEGORIES)).toBeNull();
  });

  it("lets a category keep its own name", () => {
    expect(categoryNameProblem("rehearsal", FIRST_CATEGORIES, FIRST_CATEGORIES[0].id)).toBeNull();
  });

  it("shows an event whose category is gone as the first one", () => {
    expect(categoryOf({ categoryId: FIRST_CATEGORIES[1].id }, FIRST_CATEGORIES).name).toBe("Recording");
    expect(categoryOf({ categoryId: "gone" }, FIRST_CATEGORIES).name).toBe("Rehearsal");
  });
});
