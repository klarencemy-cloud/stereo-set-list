import { describe, expect, it } from "vitest";
import { changesOf, endProblem, firstEnd, formOf, inputOf, lastDate, newForm, withStart } from "../../src/app/eventForm";
import { anEvent } from "./calendarBand";

describe("the event form's boxes", () => {
  it("start with 19:00, no end and one event", () => {
    const form = { ...newForm("2026-12-25"), title: " Vocals " };
    expect(inputOf(form, "c1")).toEqual({ title: "Vocals", categoryId: "c1", date: "2026-12-25", start: "19:00", end: "", location: "", notes: "" });
    expect(lastDate(form)).toBe("2026-12-25");
  });

  it("move the end along with the start, also past midnight, and leave no end alone", () => {
    const form = formOf(anEvent({ start: "19:00", end: "22:00" }));
    expect(withStart(form, "18:30")).toMatchObject({ start: "18:30", end: "21:30" });
    expect(withStart(form, "22:00")).toMatchObject({ start: "22:00", end: "01:00" });
    expect(withStart({ ...form, end: "" }, "20:00")).toMatchObject({ start: "20:00", end: "" });
  });

  it("open an empty end an hour after the start", () => {
    expect(firstEnd({ ...newForm("2026-12-25"), start: "23:30" })).toBe("00:30");
  });

  it("refuse an end that is the start, unless the event is all day", () => {
    const form = { ...newForm("2026-12-25"), end: "19:00" };
    expect(endProblem(form)).toBe("The end is the same as the start.");
    expect(endProblem({ ...form, allDay: true })).toBeNull();
  });

  it("send no times for all day, but keep them in the form", () => {
    const form = { ...formOf(anEvent()), allDay: true };
    expect(inputOf(form, "c1")).toMatchObject({ start: "", end: "" });
    expect(form).toMatchObject({ start: "19:00", end: "22:00" });
  });

  it("know what differs from the loaded event", () => {
    const loaded = anEvent();
    expect(changesOf(inputOf(formOf(loaded), "c1"), loaded)).toEqual({});
    expect(changesOf(inputOf({ ...formOf(loaded), location: "Home" }, "c2"), loaded)).toEqual({ location: "Home", categoryId: "c2" });
  });
});
