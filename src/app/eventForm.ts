import { addDays, timesProblem, type CalendarEvent, type EventInput } from "../shared/calendar";

/** What is in the boxes of the event form. */
export interface EventForm {
  title: string;
  /** "" for the HQ's first category. */
  categoryId: string;
  date: string;
  allDay: boolean;
  /** Kept while the event is all day, for when it no longer is. */
  start: string;
  end: string;
  location: string;
  notes: string;
  /** How many weeks more to add it for. */
  weeks: number;
}

const FIRST_START = "19:00";
const DAY = 24 * 60;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeOf = (minutes: number) => {
  const m = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export const newForm = (date: string): EventForm => ({
  title: "", categoryId: "", date, allDay: false, start: FIRST_START, end: "", location: "", notes: "", weeks: 0,
});

export const formOf = ({ title, categoryId, date, start, end, location, notes }: CalendarEvent): EventForm => ({
  title, categoryId, date, allDay: !start, start: start || FIRST_START, end, location, notes, weeks: 0,
});

/** Another start. An end moves with it, so the event stays as long as it was. */
export const withStart = (form: EventForm, start: string): EventForm => ({
  ...form,
  start,
  end: form.end && timeOf(minutesOf(form.end) - minutesOf(form.start) + minutesOf(start)),
});

/** The time an empty end opens at: an hour after the start. */
export const firstEnd = (form: EventForm) => timeOf(minutesOf(form.start) + 60);

export const endProblem = (form: EventForm) => (form.allDay ? null : timesProblem(form.start, form.end));

/** The date of the last event the form makes. */
export const lastDate = (form: EventForm) => addDays(form.date, form.weeks * 7);

export const inputOf = (form: EventForm, categoryId: string): EventInput => ({
  title: form.title.trim(),
  categoryId,
  date: form.date,
  start: form.allDay ? "" : form.start,
  end: form.allDay ? "" : form.end,
  location: form.location.trim(),
  notes: form.notes.trim(),
});

/** Only what differs from the event as it was loaded. */
export function changesOf(input: EventInput, loaded: CalendarEvent): Partial<EventInput> {
  const fields = Object.keys(input) as (keyof EventInput)[];
  return Object.fromEntries(fields.filter((f) => input[f] !== loaded[f]).map((f) => [f, input[f]]));
}
