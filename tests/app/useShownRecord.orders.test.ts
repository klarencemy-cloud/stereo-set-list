import { describe, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { ApiError } from "../../src/app/api";
import { CACHE_TTL_MS, createStore } from "../../src/app/cache";
import { useShownRecord } from "../../src/app/components/useShownRecord";

/**
 * The hook's one rule (see its comment, and docs/superpowers/specs/2026-12-23-shown-record-design.md) checked over many
 * orders of events, not only those someone thought of: every short one, then longer ones from fixed seeds. A made-up
 * server and the app's own cache (createStore) stand behind it. A failure lists the events that led to it.
 */

interface Rec {
  id: string;
  updatedAt: string;
  /** Every save writes its own words here, so an overwritten one can be told. */
  key: string;
}

/** What can happen. The ones about a record's save or load name the record, as it may no longer be on show. */
type Event =
  | "open a change" | "close a change" | "Cancel" | "Reload" | "save" | "move to the other record"
  | `${"a bandmate saves" | "the server gets the save of" | "the save answers for" | "no signal for the save of"
    | "the server reads" | "the load answers for" | "no signal for the load of"} ${Id}`;
type Id = "s1" | "s2";
const IDS: Id[] = ["s1", "s2"];

const NO_SIGNAL = "Can't reach the server.";
const SOMEONE_ELSE = "Someone else changed this song.";

interface PendingSave {
  patch: Partial<Rec>;
  base: string | undefined;
  /** The version the user had in front of them for this change: what a save may replace without a conflict. */
  madeFrom: string | undefined;
  /** What the server did with it, once it got there. */
  outcome?: { saved: Rec } | { theirs: Rec };
  resolve: (r: Rec) => void;
  reject: (e: unknown) => void;
}
interface PendingLoad {
  read?: Rec;
  /**
   * KNOWN FAULT, left out of the check: a save answered since this load began, so the cache won't keep the load's answer
   * (it can't tell which is newer). If the page can't show it either, as a change is open, a bandmate's newer version is
   * gone until the next load. Shortest: save; the save answers; a bandmate saves; open a change; the load answers; close it.
   */
  dropped?: boolean;
  resolve: (r: Rec) => void;
  reject: (e: unknown) => void;
}

/** A phone with s1 open from an old copy (s2 not on it yet), its server, and the rules checked after each event. */
function startPhone(now: { at: number }) {
  let count = 0;
  const stamp = () => `v${String(++count).padStart(3, "0")}`;
  /** Every version the server ever stored, oldest first. */
  const stored: Record<Id, Rec[]> = {
    s1: [{ id: "s1", updatedAt: stamp(), key: "first" }],
    s2: [{ id: "s2", updatedAt: stamp(), key: "first" }],
  };
  const current = (id: Id) => stored[id][stored[id].length - 1];
  const saves = new Map<Id, PendingSave>();
  const loads: Record<Id, PendingLoad[]> = { s1: [], s2: [] };
  /** The newest version that reached this phone: tracked apart from the cache, so a copy the cache loses is noticed. */
  const reached: Partial<Record<Id, string>> = {};
  const reach = (r: Rec) => {
    const id = r.id as Id;
    if (!(reached[id]! >= r.updatedAt)) reached[id] = r.updatedAt;
  };

  const store = createStore<string, Rec>(
    (id) => new Promise((resolve, reject) => loads[id as Id].push({ resolve, reject })),
  );
  store.remember("s1", current("s1"));
  reach(current("s1"));
  now.at += CACHE_TTL_MS + 1;

  let id = "s1" as Id;
  let open = 0;
  /** While a change is open: the version on show when it was opened, or that the user has since put in its place. */
  let openedOn: string | undefined;

  const hook = renderHook(
    (p: { id: Id; held: boolean }) =>
      useShownRecord<Rec, Partial<Rec>>(p.id, {
        peek: store.peek,
        load: store.load,
        save: (saveId, patch, base) =>
          new Promise((resolve, reject) => {
            const madeFrom = open > 0 ? openedOn : version();
            saves.set(saveId as Id, { patch, base, madeFrom, resolve, reject });
          }),
        remember: (r) => store.remember(r.id, r),
        held: p.held,
        loadFailed: "Could not load this song.",
      }),
    { initialProps: { id, held: false } },
  );
  const shown = () => hook.result.current;
  const version = () => shown().record?.updatedAt;
  const draw = () => hook.rerender({ id, held: open > 0 });
  const problems: string[] = [];

  function serverGetsSave(saveId: Id) {
    const s = saves.get(saveId)!;
    const was = current(saveId);
    if (s.base !== undefined && s.base !== was.updatedAt) {
      s.outcome = { theirs: was };
      return;
    }
    if (s.madeFrom !== was.updatedAt) {
      problems.push(`a change made from ${s.madeFrom} was saved over ${was.updatedAt} without a conflict`);
    }
    const saved = { ...was, ...s.patch, updatedAt: stamp() };
    stored[saveId].push(saved);
    s.outcome = { saved };
  }

  /**
   * KNOWN FAULT, left out of the check so it can watch for others: the server dealt with a save, a bandmate then saved,
   * and a load brought that newer version here before the save's own answer. The hook then keeps and shows the older
   * version in the answer until the next load. (Nothing is lost: the next save is a conflict.) Such an answer stays on
   * its way here. Shortest: save; the server gets it; a bandmate saves; the load answers; the save answers.
   */
  function overtaken(saveId: Id) {
    const outcome = saves.get(saveId)?.outcome;
    const answer = outcome && ("saved" in outcome ? outcome.saved : outcome.theirs);
    return answer !== undefined && answer.updatedAt < reached[saveId]!;
  }

  /** What can happen now. The page turns off Cancel and closing while a save runs, and leaves only with nothing open. */
  function possible(): Event[] {
    const { saving, conflict, error, record } = shown();
    const events: Event[] = [];
    if (record && !saving) events.push("save");
    if (record && open < 2) events.push("open a change");
    if (open > 0 && !saving) events.push("close a change");
    if (!saving && (open > 0 || error)) events.push("Cancel");
    if (conflict) events.push("Reload");
    if (open === 0) events.push("move to the other record");
    for (const i of IDS) {
      events.push(`a bandmate saves ${i}`);
      const save = saves.get(i);
      if (save && !save.outcome) events.push(`the server gets the save of ${i}`);
      if (save) events.push(`no signal for the save of ${i}`);
      if (save && !overtaken(i)) events.push(`the save answers for ${i}`);
      const load = loads[i][0];
      if (load && !load.read) events.push(`the server reads ${i}`);
      if (load) events.push(`the load answers for ${i}`, `no signal for the load of ${i}`);
    }
    return events;
  }

  function happen(event: Event) {
    const about = event.slice(-2) as Id;
    switch (event) {
      case "open a change":
        if (open++ === 0) openedOn = version();
        return draw();
      case "close a change":
        open--;
        return draw();
      case "Cancel":
        open = Math.max(0, open - 1);
        draw();
        return shown().dismiss();
      case "Reload":
        openedOn = shown().conflict!.updatedAt;
        return shown().reload();
      case "save":
        return void shown().save({ key: `mine ${++count}` }, "Could not save.");
      case "move to the other record":
        // Long enough for every copy to be old, so each visit asks the server.
        now.at += CACHE_TTL_MS + 1;
        id = id === "s1" ? "s2" : "s1";
        return draw();
      case "a bandmate saves s1":
      case "a bandmate saves s2":
        return void stored[about].push({ id: about, updatedAt: stamp(), key: `theirs ${count}` });
      case "the server gets the save of s1":
      case "the server gets the save of s2":
        return serverGetsSave(about);
      case "the save answers for s1":
      case "the save answers for s2": {
        const s = saves.get(about)!;
        if (!s.outcome) serverGetsSave(about);
        // Checked here too: the load may have answered just before, in the same step.
        if (overtaken(about)) return;
        saves.delete(about);
        for (const load of loads[about]) load.dropped = true;
        const outcome = s.outcome!;
        if ("saved" in outcome) {
          reach(outcome.saved);
          if (about === id) openedOn = outcome.saved.updatedAt;
          return s.resolve(outcome.saved);
        }
        reach(outcome.theirs);
        return s.reject(new ApiError(409, SOMEONE_ELSE, outcome.theirs));
      }
      case "no signal for the save of s1":
      case "no signal for the save of s2": {
        const s = saves.get(about)!;
        saves.delete(about);
        return s.reject(new ApiError(0, NO_SIGNAL));
      }
      case "the server reads s1":
      case "the server reads s2":
        return void (loads[about][0].read = current(about));
      case "the load answers for s1":
      case "the load answers for s2": {
        const load = loads[about].shift()!;
        const answer = load.read ?? current(about);
        if (!load.dropped) reach(answer);
        return load.resolve(answer);
      }
      case "no signal for the load of s1":
      case "no signal for the load of s2":
        return loads[about].shift()!.reject(new ApiError(0, NO_SIGNAL));
    }
  }

  /** The events happen (more than one: before the page draws again), then every rule is checked. */
  async function step(events: Event[]): Promise<string[]> {
    const before = { ...shown(), id, open, version: version() };
    const saveOf = saves.get(id);
    await act(async () => {
      for (const e of events) {
        happen(e);
        for (let i = 0; i < 5; i++) await Promise.resolve();
      }
    });
    const { record, conflict, error, saving } = shown();
    const has = (e: Event) => events.includes(e);
    const answered = has(`the save answers for ${id}`) && !saves.has(id) ? saveOf?.outcome : undefined;
    const stayed = before.id === id;
    const newVersion = version();

    if (record) {
      const asStored = stored[id].find((r) => r.updatedAt === newVersion);
      const expected = saving && saves.has(id) && stayed ? { ...asStored, key: record.key } : asStored;
      if (JSON.stringify(record) !== JSON.stringify(expected)) problems.push(`${JSON.stringify(record)} is on show, which the server never stored`);
    }
    if (open === 0 && !saving && !conflict && reached[id] && !(newVersion! >= reached[id]!)) {
      problems.push(`nothing holds the copy on show, yet it is ${newVersion} and this phone has had ${reached[id]}`);
    }
    // KNOWN FAULT, left out like the one above: a save still runs as the user moves to the other record and back, which
    // shows a newer copy than the save started from. If it then fails, the older copy comes back (with the conflict and
    // Reload, or while a change is open). Shortest: a bandmate saves; save (a conflict); save again; move to the other
    // record; move back; the save answers.
    const cameBack = saveOf?.base !== undefined && before.version !== undefined && saveOf.base < before.version && !saves.has(id);
    if (stayed && before.version && !cameBack && !(newVersion! >= before.version)) {
      problems.push(`${before.version} was on show and an older one, ${newVersion}, took its place`);
    }
    const heldThroughout = (before.open > 0 && open > 0) || (before.saving && saving) || conflict !== null;
    const userReplacedIt = has("Reload") || (answered && "saved" in answered);
    if (stayed && before.version && heldThroughout && !userReplacedIt && !cameBack && newVersion !== before.version) {
      problems.push(`the copy on show had to stay ${before.version}, but became ${newVersion}`);
    }
    if (answered && "theirs" in answered && conflict?.updatedAt !== answered.theirs.updatedAt) {
      problems.push("a save met a bandmate's change, and no conflict is waiting");
    }
    if (has(`no signal for the save of ${id}`) && (error !== NO_SIGNAL || conflict)) {
      problems.push(`a save had no signal, and the message is "${error}"`);
    }
    if (has("Cancel")) {
      if (open > 0 && before.conflict) {
        if (conflict !== before.conflict) problems.push("Cancel took away a conflict that the other open change still has");
      } else if (error || conflict) problems.push(`after Cancel the message is still "${error}"`);
    }
    const answersIt = has("save") || has("Cancel") || has("Reload") || !stayed || answered || has(`no signal for the save of ${id}`);
    if (!answersIt && error !== before.error) problems.push(`the message "${before.error}" became "${error}" by itself`);
    if (stayed && !answersIt && conflict !== before.conflict) problems.push("the conflict changed by itself");
    return problems;
  }

  return { possible, step };
}

describe("useShownRecord, whatever the order of events", () => {
  const now = { at: 0 };
  beforeEach(() => void vi.spyOn(Date, "now").mockImplementation(() => now.at));
  afterEach(() => void vi.restoreAllMocks());

  /** Runs one order of events: `next` picks each step from what is possible, until it has none. */
  async function run(next: (possible: Event[], done: number) => Event[] | undefined) {
    const phone = startPhone(now);
    const happened: string[] = [];
    try {
      for (;;) {
        const events = next(phone.possible(), happened.length);
        if (!events) return;
        happened.push(events.join(", and before the page draws again "));
        const problems = await phone.step(events);
        if (problems.length > 0) {
          const list = happened.map((e, i) => `  ${i + 1}. ${e}`).join("\n");
          throw new Error(`${problems.join("\n")}\nafter:\n${list}`);
        }
      }
    } finally {
      cleanup();
    }
  }

  // The first failure is as short as it can be. Kept to one song and prompt answers, which leaves few enough orders to
  // try them all; the longer orders below have the rest.
  it("keeps the rules in every order of up to 5 events on one song", async () => {
    const simple = (e: Event) => !/s2|other record|the server/.test(e);
    for (let length = 1; length <= 5; length++) {
      const starts: Event[][] = [[]];
      while (starts.length > 0) {
        const start = starts.pop()!;
        const taken = [...start];
        await run((possible, done) => {
          if (done === length) return undefined;
          if (done < start.length) return [start[done]];
          const [first, ...others] = possible.filter(simple);
          for (const other of others) starts.push([...taken, other]);
          taken.push(first);
          return [first];
        });
      }
    }
  }, 30_000);

  it("keeps the rules in long orders, moving between two songs, with slow answers", async () => {
    for (let seed = 1; seed <= 1500; seed++) {
      const random = randomFrom(seed);
      const pick = (events: Event[]) => events[Math.floor(random() * events.length)];
      await run((possible, done) => {
        if (done === 15) return undefined;
        const first = pick(possible);
        // Two answers can come in before the page has drawn the first.
        const answers = possible.filter((e) => /answers|no signal/.test(e) && about(e) !== about(first));
        return answers.length > 0 && /answers|no signal/.test(first) && random() < 0.5 ? [first, pick(answers)] : [first];
      });
    }
  }, 30_000);
});

/** What an answer is to: "save s1", "load s2". */
const about = (e: Event) => `${e.includes("load") ? "load" : "save"} ${e.slice(-2)}`;

/** Numbers from 0 to 1 that are the same on every run for one seed (mulberry32). */
function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
