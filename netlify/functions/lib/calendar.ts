import {
  cantDeleteCategory,
  CATEGORY_COLOURS,
  categoryNameProblem,
  categoryOf,
  FIRST_CATEGORIES,
  MAX_CATEGORIES,
  MAX_MORE_WEEKS,
  timesProblem,
  weeklyDates,
  weeklyDatesProblem,
  type CalendarEvent,
  type Category,
  type CategoryInput,
  type EventInput,
  type NewEvents,
} from "../../../src/shared/calendar.js";
import { LIMITS, type BaseVersion } from "../../../src/shared/types.js";
import {
  checkBaseVersion,
  checkDate,
  checkLocation,
  checkName,
  checkString,
  checkTime,
  checkVersion,
  nextStamp,
  NotFoundError,
  ValidationError,
} from "./checks.js";
import type { KV } from "./kv.js";
import { modify, readAll, readJson, writeJson } from "./records.js";

export const EVENTS = "events/";
export const CATEGORIES = "categories/";
/** All of an HQ's categories are one record, so that two saves at once can't both pass a check on the whole list. */
const ALL_CATEGORIES = `${CATEGORIES}all`;

const EVENT_CHECKS: { [F in keyof EventInput]: (v: unknown) => string } = {
  title: (v) => checkName("title", v, LIMITS.eventTitle),
  categoryId: (v) => checkString("categoryId", v, 100),
  date: (v) => checkDate("date", v),
  start: (v) => checkTime("start", v),
  end: (v) => checkTime("end", v),
  location: checkLocation,
  notes: (v) => checkString("notes", v, LIMITS.eventNotes).trim(),
};
const MAY_BE_LEFT_OUT: Partial<EventInput> = { start: "", end: "", location: "", notes: "" };

/** Every known field, checked: from `input`, or else as `current` has it. */
function cleanEvent(input: unknown, current: Partial<EventInput>): EventInput {
  const src = (input ?? {}) as Record<string, unknown>;
  const out: Partial<EventInput> = {};
  for (const field of Object.keys(EVENT_CHECKS) as (keyof EventInput)[]) {
    out[field] = field in src ? EVENT_CHECKS[field](src[field]) : current[field];
    if (out[field] === undefined) throw new ValidationError(`${field} is required`);
  }
  const event = out as EventInput;
  const problem = timesProblem(event.start, event.end);
  if (problem) throw new ValidationError(problem);
  return event;
}

function checkWeeks(input: unknown): number {
  const { weeks = 0 } = (input ?? {}) as { weeks?: unknown };
  if (typeof weeks !== "number" || !Number.isInteger(weeks) || weeks < 0 || weeks > MAX_MORE_WEEKS) {
    throw new ValidationError(`weeks must be a whole number from 0 to ${MAX_MORE_WEEKS}`);
  }
  return weeks;
}

function cleanCategory(input: unknown, categories: readonly Category[], current?: Category): CategoryInput {
  const { name = current?.name, colour = current?.colour } = (input ?? {}) as Record<string, unknown>;
  const clean = checkString("name", name, LIMITS.categoryName).trim();
  const problem = categoryNameProblem(clean, categories, current?.id);
  if (problem) throw new ValidationError(problem);
  const known = CATEGORY_COLOURS.find((c) => c === colour);
  if (!known) throw new ValidationError(`colour must be one of ${CATEGORY_COLOURS.join(", ")}`);
  return { name: clean, colour: known };
}

/** The part of an HQ's repo that holds its calendar: the events and their categories. */
export function calendarPart(kv: KV) {
  const eventKey = (id: string) => `${EVENTS}${id}`;

  async function listCategories(): Promise<Category[]> {
    return (await readJson<Category[]>(kv, ALL_CATEGORIES)) ?? [...FIRST_CATEGORIES];
  }

  async function changeCategories(change: (categories: Category[]) => Category[]): Promise<Category[]> {
    const next = await modify<Category[]>(kv, ALL_CATEGORIES, change);
    if (next) return next;
    await kv.setTextIfNew(ALL_CATEGORIES, JSON.stringify(FIRST_CATEGORIES));
    return (await modify<Category[]>(kv, ALL_CATEGORIES, change))!;
  }

  function findCategory(categories: readonly Category[], id: string): Category {
    const found = categories.find((c) => c.id === id);
    if (!found) throw new NotFoundError("category not found");
    return found;
  }

  function assertCategoryExists(id: string, categories: readonly Category[]) {
    if (!categories.some((c) => c.id === id)) throw new ValidationError("That category was deleted. Choose another one.");
  }

  /** An event as every read shows it: with a category that exists. */
  const shown = (event: CalendarEvent, categories: readonly Category[]): CalendarEvent => ({
    ...event,
    categoryId: categoryOf(event, categories).id,
  });

  const allEvents = () => readAll<CalendarEvent>(kv, EVENTS);

  /** The categories are read after the events: one added a moment ago would else seem gone. */
  async function eventsThenCategories(): Promise<[CalendarEvent[], Category[]]> {
    const events = await allEvents();
    return [events, await listCategories()];
  }

  /** The events that count for a category, also those it only shows for because their own is gone. */
  async function eventsIn(id: string): Promise<CalendarEvent[]> {
    const [events, categories] = await eventsThenCategories();
    return events.filter((e) => categoryOf(e, categories).id === id);
  }

  /** Leaves alone an event whose category was changed since it was read. */
  async function moveEvents(moves: readonly { id: string; from: string; to: string }[]) {
    await Promise.all(
      moves.map(({ id, from, to }) =>
        modify<CalendarEvent>(kv, eventKey(id), (cur) =>
          cur.categoryId === from ? { ...cur, categoryId: to, updatedAt: nextStamp(cur.updatedAt) } : null,
        ),
      ),
    );
  }

  return {
    async listEvents(): Promise<CalendarEvent[]> {
      const [events, categories] = await eventsThenCategories();
      return events.map((e) => shown(e, categories)).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    },
    /** One event for the date asked for and one for each further week. All of them, or none when a write fails. */
    async createEvents(input: NewEvents): Promise<CalendarEvent[]> {
      const clean = cleanEvent(input, MAY_BE_LEFT_OUT);
      const dates = weeklyDates(clean.date, checkWeeks(input));
      const problem = weeklyDatesProblem(dates);
      if (problem) throw new ValidationError(problem);
      assertCategoryExists(clean.categoryId, await listCategories());
      const updatedAt = nextStamp();
      const events = dates.map((date) => ({ id: crypto.randomUUID(), ...clean, date, updatedAt }));
      const writes = await Promise.allSettled(events.map((e) => writeJson(kv, eventKey(e.id), e)));
      const failed = writes.find((w) => w.status === "rejected");
      if (failed) {
        await Promise.allSettled(events.map((e) => kv.delete(eventKey(e.id))));
        throw failed.reason;
      }
      return events;
    },
    async updateEvent(id: string, patch: Partial<EventInput> & BaseVersion): Promise<CalendarEvent> {
      const base = checkBaseVersion(patch);
      const next = await modify<CalendarEvent>(kv, eventKey(id), async (stored) => {
        // Read after the event, as in eventsThenCategories.
        const categories = await listCategories();
        const cur = shown(stored, categories);
        checkVersion(cur.updatedAt, base, "event", cur);
        const clean = cleanEvent(patch, cur);
        assertCategoryExists(clean.categoryId, categories);
        return { id, ...clean, updatedAt: nextStamp(cur.updatedAt) };
      });
      if (!next) throw new NotFoundError("event not found");
      return next;
    },
    async deleteEvent(id: string): Promise<void> {
      if ((await readJson(kv, eventKey(id))) === null) throw new NotFoundError("event not found");
      await kv.delete(eventKey(id));
    },
    listCategories,
    async createCategory(input: CategoryInput): Promise<Category> {
      const id = crypto.randomUUID();
      const next = await changeCategories((categories) => {
        if (categories.length >= MAX_CATEGORIES) throw new ValidationError(`An HQ can have at most ${MAX_CATEGORIES} categories.`);
        return [...categories, { id, ...cleanCategory(input, categories), updatedAt: nextStamp() }];
      });
      return findCategory(next, id);
    },
    async updateCategory(id: string, patch: Partial<CategoryInput> & BaseVersion): Promise<Category> {
      const base = checkBaseVersion(patch);
      const next = await changeCategories((categories) => {
        const cur = findCategory(categories, id);
        checkVersion(cur.updatedAt, base, "category", cur);
        const changed = { id, ...cleanCategory(patch, categories, cur), updatedAt: nextStamp(cur.updatedAt) };
        return categories.map((c) => (c.id === id ? changed : c));
      });
      return findCategory(next, id);
    },
    /** Its events go to the category `moveTo` first. Refused while events use it and `moveTo` is missing. */
    async deleteCategory(id: string, moveTo?: string): Promise<void> {
      const categories = await listCategories();
      findCategory(categories, id);
      const events = await eventsIn(id);
      if (moveTo ? moveTo === id : events.length > 0) throw new ValidationError("Choose another category for its events first.");
      if (moveTo) {
        assertCategoryExists(moveTo, categories);
        await moveEvents(events.map((e) => ({ id: e.id, from: e.categoryId, to: moveTo })));
      }
      try {
        await changeCategories((latest) => {
          findCategory(latest, id);
          if (moveTo) assertCategoryExists(moveTo, latest);
          const problem = cantDeleteCategory(latest);
          if (problem) throw new ValidationError(problem);
          return latest.filter((c) => c.id !== id);
        });
      } catch (e) {
        // Refused, so this category stays: its events come back to it.
        if (moveTo && e instanceof ValidationError) await moveEvents(events.map((event) => ({ id: event.id, from: moveTo, to: id })));
        throw e;
      }
      if (!moveTo) return;
      const late = (await allEvents()).filter((e) => e.categoryId === id);
      await moveEvents(late.map((e) => ({ id: e.id, from: id, to: moveTo })));
    },
  };
}
