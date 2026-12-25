/** Where the calendar was left, to open it there again. Of this page load only: another HQ opens with a new one. */
export const calendarPlace = {
  view: "month" as "month" | "list",
  /** The first day of the month that shows; "" for the month of today. */
  month: "",
  showPast: false,
  scrollY: 0,
  /** Where the calendar itself last scrolled to; null once the band member changed what the list shows there. */
  landed: 0 as number | null,
};

/** The state of a link to the calendar: what to say there, and which date to show. */
export interface CalendarState {
  status?: string;
  show?: string;
}

/** The state of a link from the calendar, so the page it opens can lead back. */
export const FROM_CALENDAR = { from: "calendar" };
export const cameFromCalendar = (state: unknown) => (state as typeof FROM_CALENDAR | null)?.from === FROM_CALENDAR.from;
