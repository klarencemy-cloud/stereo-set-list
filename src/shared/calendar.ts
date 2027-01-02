/** An event on an HQ's calendar. A gig is never one: see docs/adr/0007-a-gig-is-not-an-event.md. */
export interface CalendarEvent {
  id: string;
  title: string;
  categoryId: string;
  date: string; // YYYY-MM-DD
  /** "19:00", or "" for all day. */
  start: string;
  /** "" for no end. Earlier than `start` means after midnight. */
  end: string;
  location: string;
  notes: string;
  updatedAt: string;
}
export type EventInput = Omit<CalendarEvent, "id" | "updatedAt">;
export interface NewEvents extends EventInput {
  /** For how many more weeks to add the same event, each as an event of its own. */
  weeks?: number;
}

export const CATEGORY_COLOURS = ["green", "orange", "purple", "pink", "brown", "grey"] as const;
export type CategoryColour = (typeof CATEGORY_COLOURS)[number];

export interface Category {
  id: string;
  name: string;
  colour: CategoryColour;
  updatedAt: string;
}
export type CategoryInput = Pick<Category, "name" | "colour">;

/** What every HQ starts with. Ids and versions are fixed: an HQ that never changed its categories has none stored. */
export const FIRST_CATEGORIES: readonly Category[] = [
  { id: "00000000-0000-4000-8000-000000000001", name: "Rehearsal", colour: "green", updatedAt: "2026-12-25T00:00:00.000Z" },
  { id: "00000000-0000-4000-8000-000000000002", name: "Recording", colour: "orange", updatedAt: "2026-12-25T00:00:00.000Z" },
];

export const MAX_MORE_WEEKS = 12;
export const MAX_CATEGORIES = 50;

/** `date` moved by whole days. Counted in UTC, where every day has 24 hours. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** How many days `to` comes after `from`. */
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export function isDate(v: unknown): v is string {
  return typeof v === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) && addDays(v, 0) === v;
}

export function isTime(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

/** Where the time of a new event or gig starts. */
export const FIRST_START = "19:00";

/** The dates of an event and of the same event for the next `moreWeeks` weeks. */
export function weeklyDates(date: string, moreWeeks: number): string[] {
  return Array.from({ length: moreWeeks + 1 }, (_, week) => addDays(date, week * 7));
}

/** A valid first date can still run past the last year the calendar supports. */
export function weeklyDatesProblem(dates: string[]): string | null {
  return dates.every(isDate) ? null : "The last of these dates is too far away.";
}

/** What is wrong with an event's times, to show; null when nothing is. */
export function timesProblem(start: string, end: string): string | null {
  if (!end) return null;
  if (!start) return "An event with an end needs a start.";
  return end === start ? "The end is the same as the start." : null;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What is wrong with a category's name, to show; null when nothing is. `own` is the category that is being changed. */
export function categoryNameProblem(name: string, categories: readonly Category[], own?: string): string | null {
  if (!name.trim()) return "Give the category a name.";
  if (sameName(name, "Gig") || sameName(name, "Gigs")) return "Gigs are already on the calendar. Choose another name.";
  const taken = categories.find((c) => c.id !== own && sameName(c.name, name));
  return taken ? `The band already has "${taken.name}". Choose another name.` : null;
}

/** Why no category can be deleted, to show; null when one can. */
export const cantDeleteCategory = (categories: readonly Category[]): string | null =>
  categories.length > 1 ? null : "This is the only category, so it can't be deleted.";

/** An event's category. One that is gone was deleted while the event was being saved: then the first one. */
export function categoryOf(event: Pick<CalendarEvent, "categoryId">, categories: readonly Category[]): Category {
  return categories.find((c) => c.id === event.categoryId) ?? categories[0] ?? FIRST_CATEGORIES[0];
}
