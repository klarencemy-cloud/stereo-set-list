import { describe, expect, it } from "vitest";
import { memoryKV, type KV } from "../../netlify/functions/lib/kv";
import { makeRepo } from "../../netlify/functions/lib/repo";
import { makeCategoriesHandler, makeEventsHandler } from "../../netlify/functions/calendar";
import { makeGigsHandler } from "../../netlify/functions/gigs";
import type { CalendarEvent, Category } from "../../src/shared/calendar";

function setup(kv: KV = memoryKV()) {
  const repo = makeRepo(kv);
  const handlers = { events: makeEventsHandler(repo), categories: makeCategoriesHandler(repo), gigs: makeGigsHandler(repo) };
  /** Calls an address such as "events/<id>"; gives the status and the answer. */
  async function call(method: string, path: string, body?: unknown) {
    const handler = handlers[path.split(/[/?]/)[0] as keyof typeof handlers];
    const res = await handler(new Request(`http://localhost/api/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }));
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  }
  const events = async (): Promise<CalendarEvent[]> => (await call("GET", "events")).body;
  const categories = async (): Promise<Category[]> => (await call("GET", "categories")).body;
  return { call, events, categories };
}

async function withRehearsal(over: object = {}, kv?: KV) {
  const site = setup(kv);
  const [rehearsal, recording] = await site.categories();
  const input = { title: "Friday rehearsal", categoryId: rehearsal.id, date: "2026-12-25", ...over };
  const { body } = await site.call("POST", "events", input);
  return { ...site, rehearsal, recording, input, event: body[0] as CalendarEvent };
}

describe("events", () => {
  it("adds one with only what is needed; the rest is empty", async () => {
    const { events, event, rehearsal } = await withRehearsal();
    expect(event).toEqual({
      id: expect.any(String), title: "Friday rehearsal", categoryId: rehearsal.id, date: "2026-12-25",
      start: "", end: "", location: "", notes: "", updatedAt: expect.any(String),
    });
    expect(await events()).toEqual([event]);
  });

  it("adds the same event for the next weeks, each on its own", async () => {
    const { call, events, input } = await withRehearsal();
    const { status, body } = await call("POST", "events", { ...input, title: "Weekly", weeks: 2 });
    expect(status).toBe(201);
    expect(body.map((e: CalendarEvent) => e.date)).toEqual(["2026-12-25", "2027-01-01", "2027-01-08"]);
    await call("PUT", `events/${body[1].id}`, { title: "Moved" });
    await call("DELETE", `events/${body[2].id}`);
    expect((await events()).map((e) => e.title).sort()).toEqual(["Friday rehearsal", "Moved", "Weekly"]);
  });

  it("refuses weeks that run past the last year a date can have", async () => {
    const { call, events, input } = await withRehearsal();
    expect((await call("POST", "events", { ...input, date: "9999-12-25", weeks: 1 })).status).toBe(400);
    expect(await events()).toHaveLength(1);
  });

  it("adds none of the weeks when one can't be stored", async () => {
    const kv = memoryKV();
    const { call, events, input } = await withRehearsal({}, kv);
    const setText = kv.setText;
    let writes = 0;
    kv.setText = async (k, v) => {
      if (++writes === 3) throw new Error("the store is down");
      return setText(k, v);
    };
    expect((await call("POST", "events", { ...input, weeks: 4 })).status).toBe(500);
    expect(await events()).toHaveLength(1);
  });

  it.each([
    ["no title", { title: " " }],
    ["a title that is too long", { title: "x".repeat(101) }],
    ["no category", { categoryId: undefined }],
    ["a category that isn't there", { categoryId: "nope" }],
    ["a date that doesn't exist", { date: "2027-02-30" }],
    ["a time that doesn't exist", { start: "25:00" }],
    ["an end without a start", { end: "22:00" }],
    ["an end at the start", { start: "19:00", end: "19:00" }],
    ["a location that is too long", { location: "x".repeat(201) }],
    ["notes that are too long", { notes: "x".repeat(2001) }],
    ["more than 12 weeks", { weeks: 13 }],
  ])("refuses %s", async (_, over) => {
    const { call, events, input } = await withRehearsal();
    expect((await call("POST", "events", { ...input, ...over })).status).toBe(400);
    expect(await events()).toHaveLength(1);
  });

  it("changes only what is sent, and checks the times together", async () => {
    const { call, event } = await withRehearsal({ start: "19:00", end: "22:00", location: "Studio 5" });
    expect((await call("PUT", `events/${event.id}`, { end: "01:00" })).body).toMatchObject({ start: "19:00", end: "01:00", location: "Studio 5" });
    expect((await call("PUT", `events/${event.id}`, { start: "01:00" })).body.message).toBe("The end is the same as the start.");
    expect((await call("PUT", `events/${event.id}`, { start: "" })).status).toBe(400);
  });

  it("answers 409 with the event as it is now when someone else changed it first", async () => {
    const { call, event } = await withRehearsal();
    await call("PUT", `events/${event.id}`, { title: "Theirs", baseVersion: event.updatedAt });
    const { status, body } = await call("PUT", `events/${event.id}`, { title: "Mine", baseVersion: event.updatedAt });
    expect(status).toBe(409);
    expect(body.message).toBe("Someone else changed this event. Reload to see their changes.");
    expect(body.current.title).toBe("Theirs");
  });

  it("deletes one, and answers 404 for one that is gone", async () => {
    const { call, events, event } = await withRehearsal();
    expect((await call("DELETE", `events/${event.id}`)).status).toBe(204);
    expect(await events()).toEqual([]);
    expect((await call("DELETE", `events/${event.id}`)).status).toBe(404);
    expect((await call("PUT", `events/${event.id}`, { title: "x" })).status).toBe(404);
    expect((await call("PATCH", "events")).status).toBe(405);
  });
});

describe("categories", () => {
  it("start with Rehearsal and Recording", async () => {
    expect((await setup().categories()).map((c) => [c.name, c.colour])).toEqual([["Rehearsal", "green"], ["Recording", "orange"]]);
  });

  it("can be added, renamed and given another colour", async () => {
    const { call, categories } = setup();
    const { status, body } = await call("POST", "categories", { name: " Photo shoot ", colour: "pink" });
    expect(status).toBe(201);
    expect((await call("PUT", `categories/${body.id}`, { name: "Shoot" })).body).toMatchObject({ name: "Shoot", colour: "pink" });
    expect((await call("PUT", `categories/${body.id}`, { colour: "grey" })).body).toMatchObject({ name: "Shoot", colour: "grey" });
    expect((await categories()).map((c) => c.name)).toEqual(["Rehearsal", "Recording", "Shoot"]);
  });

  it.each([
    [{ name: "rehearsal", colour: "pink" }, 'The band already has "Rehearsal". Choose another name.'],
    [{ name: "Gig", colour: "pink" }, "Gigs are already on the calendar. Choose another name."],
    [{ name: " ", colour: "pink" }, "Give the category a name."],
    [{ name: "x".repeat(31), colour: "pink" }, "name is too long (max 30 characters)"],
    [{ name: "Shoot", colour: "red" }, "colour must be one of green, orange, purple, pink, brown, grey"],
  ])("refuses %j", async (input, message) => {
    const { call, categories } = setup();
    expect(await call("POST", "categories", input)).toMatchObject({ status: 400, body: { message } });
    expect(await categories()).toHaveLength(2);
  });

  it("keeps both when two bandmates add the HQ's first ones at once, and refuses the same name twice", async () => {
    const { call, categories } = setup();
    const names = ["Shoot", "Meeting", "Meeting"];
    const answers = await Promise.all(names.map((name) => call("POST", "categories", { name, colour: "pink" })));
    expect(answers.map((a) => a.status).sort()).toEqual([201, 201, 400]);
    expect((await categories()).map((c) => c.name).sort()).toEqual(["Meeting", "Recording", "Rehearsal", "Shoot"]);
  });

  it("answers 409 when someone else changed one first, also one the HQ started with", async () => {
    const { call, categories } = setup();
    const [{ id, updatedAt: baseVersion }] = await categories();
    expect((await call("PUT", `categories/${id}`, { name: "Practice", baseVersion })).status).toBe(200);
    expect(await call("PUT", `categories/${id}`, { colour: "pink", baseVersion })).toMatchObject({ status: 409, body: { current: { name: "Practice" } } });
  });

  it("moves its events before one is deleted, and never deletes an event", async () => {
    const { call, events, categories, rehearsal, recording } = await withRehearsal();
    expect(await call("DELETE", `categories/${rehearsal.id}`)).toMatchObject({ status: 400, body: { message: "Choose another category for its events first." } });
    expect((await call("DELETE", `categories/${rehearsal.id}?moveTo=${rehearsal.id}`)).status).toBe(400);
    expect((await call("DELETE", `categories/${rehearsal.id}?moveTo=nope`)).status).toBe(400);
    expect((await call("DELETE", `categories/${rehearsal.id}?moveTo=${recording.id}`)).status).toBe(204);
    expect((await events()).map((e) => e.categoryId)).toEqual([recording.id]);
    expect((await categories()).map((c) => c.name)).toEqual(["Recording"]);
  });

  it("counts and moves the events it only shows, whose own category is gone", async () => {
    const kv = memoryKV();
    const { call, events, event, rehearsal } = await withRehearsal({}, kv);
    const { body: made } = await call("POST", "categories", { name: "Photos", colour: "pink" });
    await kv.setText(`events/${event.id}`, JSON.stringify({ ...event, categoryId: "gone" }));
    expect((await call("DELETE", `categories/${rehearsal.id}`)).status).toBe(400);
    expect((await call("DELETE", `categories/${rehearsal.id}?moveTo=${made.id}`)).status).toBe(204);
    expect((await events())[0].categoryId).toBe(made.id);
  });

  describe("moved to a category added just now", () => {
    /** The answer to a request whose read of the events comes just after a bandmate did that. */
    async function answerTo(method: string, path: (id: string) => string, body?: (event: CalendarEvent) => unknown) {
      const kv = memoryKV();
      let act: null | (() => Promise<unknown>) = null;
      const first = async () => {
        const now = act;
        act = null;
        await now?.();
      };
      const store: KV = {
        ...kv,
        getAllText: async (prefix) => {
          if (prefix.startsWith("events/")) await first();
          return kv.getAllText(prefix);
        },
        getTextTagged: async (key) => {
          if (key.startsWith("events/")) await first();
          return kv.getTextTagged(key);
        },
      };
      const { call, event } = await withRehearsal({}, store);
      let photos!: Category;
      act = async () => {
        photos = (await call("POST", "categories", { name: "Photos", colour: "purple" })).body;
        await call("PUT", `events/${event.id}`, { categoryId: photos.id });
      };
      const answer = await call(method, path(event.id), body?.(event));
      return { ...answer, photos };
    }

    it("is listed in it", async () => {
      const { body, photos } = await answerTo("GET", () => "events");
      expect(body[0].categoryId).toBe(photos.id);
    });

    it("stays in it when something else of the event is changed", async () => {
      const { body, photos } = await answerTo("PUT", (id) => `events/${id}`, () => ({ title: "New set" }));
      expect(body).toMatchObject({ title: "New set", categoryId: photos.id });
    });

    it("is in it in what a conflict shows", async () => {
      const { status, body, photos } = await answerTo("PUT", (id) => `events/${id}`, (event) => ({ title: "New set", baseVersion: event.updatedAt }));
      expect(status).toBe(409);
      expect(body.current.categoryId).toBe(photos.id);
    });
  });

  /** A store where `act` happens just before the next write to the categories. */
  function interrupted() {
    const kv = memoryKV();
    const store = { ...kv, act: null as null | (() => Promise<unknown>) };
    store.setTextIfMatch = async (k, v, etag) => {
      if (k.startsWith("categories/") && store.act) {
        const act = store.act;
        store.act = null;
        await act();
      }
      return kv.setTextIfMatch(k, v, etag);
    };
    return store;
  }

  it("leaves alone an event saved in a category added while the first one is being deleted", async () => {
    const kv = interrupted();
    const { call, events, event, input, rehearsal, recording } = await withRehearsal({}, kv);
    // So that the categories are stored, and written over from here on.
    await call("PUT", `categories/${rehearsal.id}`, { colour: "pink" });
    let photos!: Category;
    kv.act = async () => {
      photos = (await call("POST", "categories", { name: "Photos", colour: "purple" })).body;
      await call("POST", "events", { ...input, title: "Shoot", categoryId: photos.id });
    };
    expect((await call("DELETE", `categories/${rehearsal.id}?moveTo=${recording.id}`)).status).toBe(204);
    const after = await events();
    expect(after.find((e) => e.title === "Shoot")!.categoryId).toBe(photos.id);
    expect(after.find((e) => e.id === event.id)!.categoryId).toBe(recording.id);
  });

  it("stays, with its events, when the one they go to is deleted meanwhile", async () => {
    const kv = interrupted();
    const { call, events, categories, rehearsal, recording } = await withRehearsal({}, kv);
    const { body: photos } = await call("POST", "categories", { name: "Photos", colour: "purple" });
    await call("PUT", `events/${(await events())[0].id}`, { categoryId: recording.id });
    kv.act = () => call("DELETE", `categories/${photos.id}?moveTo=${rehearsal.id}`);
    expect(await call("DELETE", `categories/${recording.id}?moveTo=${photos.id}`)).toMatchObject({
      status: 400, body: { message: "That category was deleted. Choose another one." },
    });
    expect((await categories()).map((c) => c.name)).toEqual(["Rehearsal", "Recording"]);
    // The other delete moved it first, so it stays where that put it.
    expect((await events())[0].categoryId).toBe(rehearsal.id);
  });

  it("gets its events back when it can't be deleted after all", async () => {
    const kv = interrupted();
    const { call, events, rehearsal, recording } = await withRehearsal({}, kv);
    await call("PUT", `categories/${rehearsal.id}`, { colour: "pink" });
    const stored = async () => (await kv.getAllText("categories/"))[0];
    const [key] = await kv.list("categories/");
    kv.act = async () => kv.setText(key, JSON.stringify(JSON.parse(await stored()).filter((c: Category) => c.id !== recording.id)));
    expect((await call("DELETE", `categories/${rehearsal.id}?moveTo=${recording.id}`)).status).toBe(400);
    expect(JSON.parse((await kv.getAllText("events/"))[0]).categoryId).toBe(rehearsal.id);
    expect((await events())[0].categoryId).toBe(rehearsal.id);
  });

  it("deletes one no event uses, but never the last one", async () => {
    const { call, categories } = setup();
    const [first, second] = await categories();
    expect((await call("DELETE", `categories/${first.id}`)).status).toBe(204);
    expect((await call("DELETE", `categories/${first.id}`)).status).toBe(404);
    expect((await call("DELETE", `categories/${second.id}`)).body.message).toBe("This is the only category, so it can't be deleted.");
  });

  it("shows an event saved with a category that was being deleted as the first one, in every answer", async () => {
    const kv = memoryKV();
    const { call, events, event, recording } = await withRehearsal({}, kv);
    await call("DELETE", `categories/${event.categoryId}?moveTo=${recording.id}`);
    await kv.setText(`events/${event.id}`, JSON.stringify({ ...event, categoryId: "gone" }));
    expect((await events())[0].categoryId).toBe(recording.id);
    expect((await call("PUT", `events/${event.id}`, { title: "New" })).body.categoryId).toBe(recording.id);
  });
});

describe("a gig's start and location", () => {
  it("are optional, can be changed and cleared, and are in every read", async () => {
    const { call } = setup();
    const gig = (await call("POST", "gigs", { name: "Bar", date: "2026-12-31" })).body;
    expect(gig).toMatchObject({ start: "", location: "" });
    await call("PUT", `gigs/${gig.id}`, { start: "20:30", location: " Main Street 5 " });
    await call("PUT", `gigs/${gig.id}`, { name: "The Bar" });
    const want = { name: "The Bar", start: "20:30", location: "Main Street 5" };
    expect((await call("GET", `gigs/${gig.id}`)).body).toMatchObject(want);
    expect((await call("GET", "gigs")).body[0]).toMatchObject(want);
    expect((await call("PUT", `gigs/${gig.id}`, { start: "" })).body).toMatchObject({ start: "", location: "Main Street 5" });
    expect((await call("PUT", `gigs/${gig.id}`, { start: "8pm" })).status).toBe(400);
    expect((await call("POST", "gigs", { name: "Bar", date: "2026-12-31", location: "x".repeat(201) })).status).toBe(400);
  });

  it("are empty for a gig from before the calendar", async () => {
    const kv = memoryKV();
    await kv.setText("gigs/old", JSON.stringify({ id: "old", name: "Old", date: "2026-01-01" }));
    expect((await setup(kv).call("GET", "gigs/old")).body).toMatchObject({ start: "", location: "" });
  });
});
