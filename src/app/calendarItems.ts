import { addDays, categoryOf } from "../shared/calendar";
import type { CalendarEvent, Category, CategoryInput } from "../shared/calendar";
import type { Gig } from "../shared/types";
import { gigSongIds, songCountText } from "./components/gigSongs";
import { timePlaceOf } from "./timePlace";

export interface GigItem {
  kind: "gig";
  id: string;
  title: string;
  date: string;
  /** "" when it isn't known. */
  start: string;
  location: string;
  /** How many songs it has, in words. */
  songs: string;
}

export interface EventItem {
  kind: "event";
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  location: string;
  notes: string;
  category: CategoryInput;
}

/** A gig or an event, as the calendar shows it. */
export type CalendarItem = GigItem | EventItem;

/** What of an item its bar and row show. */
export type ItemLooks = Omit<GigItem, "id" | "date"> | Omit<EventItem, "id" | "date" | "notes">;

const gigItem = (gig: Gig): GigItem => ({
  id: gig.id,
  kind: "gig",
  title: gig.name,
  date: gig.date,
  ...timePlaceOf(gig),
  songs: songCountText(gigSongIds(gig).length),
});

function eventItem(event: CalendarEvent, categories: readonly Category[]): EventItem {
  const { id, title, date, start, end, location, notes } = event;
  return { kind: "event", id, title, date, start, end, location, notes, category: categoryOf(event, categories) };
}

/** "Gig", or the name of an event's category. */
export const categoryWord = (item: ItemLooks) => (item.kind === "gig" ? "Gig" : item.category.name);

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Gigs and events together: by date, then those without a time, then by start, a gig before an event. */
export function calendarItems(gigs: readonly Gig[], events: readonly CalendarEvent[], categories: readonly Category[]): CalendarItem[] {
  return [...gigs.map(gigItem), ...events.map((e) => eventItem(e, categories))].sort(
    (a, b) => compare(a.date, b.date) || compare(a.start, b.start) || compare(b.kind, a.kind) || a.title.localeCompare(b.title),
  );
}

/** "19:00 to 22:00", "19:00", "All day", "21:00 to 01:00 the next day"; "" for a gig whose time isn't known. */
export function timeWords(item: Pick<GigItem, "kind" | "start"> | Pick<EventItem, "kind" | "start" | "end">): string {
  if (item.kind === "gig") return item.start;
  const { start, end } = item;
  if (!start) return "All day";
  if (!end) return start;
  return `${start} to ${end}${isNextDay(start, end) ? " the next day" : ""}`;
}

/** An end earlier than the start is after midnight. */
export const isNextDay = (start: string, end: string) => end !== "" && end < start;

/** The small line under a title. The category's name is left out when the title already says it. */
export function itemFacts(item: ItemLooks): string {
  const category = categoryWord(item);
  return [category === item.title ? "" : category, timeWords(item), item.location, item.kind === "gig" ? item.songs : ""].filter(Boolean).join(" · ");
}

/** The items of each date that has any. */
export function byDate(items: readonly CalendarItem[]): Map<string, CalendarItem[]> {
  const days = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const day = days.get(item.date);
    if (day) day.push(item);
    else days.set(item.date, [item]);
  }
  return days;
}

/** The first day of the month `months` after the one `date` is in. */
export function monthStart(date: string, months = 0): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
}

/** The weeks a month touches, Monday to Sunday, with the days of the months around it that fill them. */
export function monthWeeks(date: string): string[][] {
  const first = monthStart(date);
  const next = monthStart(date, 1);
  const weeks: string[][] = [];
  let day = addDays(first, -((new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7));
  while (day < next) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
    day = addDays(day, 7);
  }
  return weeks;
}
