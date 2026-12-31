import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { ApiError } from "../../src/app/api";
import { createStore } from "../../src/app/cache";
import { useShownRecord } from "../../src/app/components/useShownRecord";

interface Rec {
  id: string;
  updatedAt: string;
  key: string;
  bpm: number;
}

type Save = (id: string, patch: Partial<Rec>, base?: string) => Promise<Rec>;

const rec: Rec = { id: "s1", updatedAt: "v1", key: "A", bpm: 90 };
const other: Rec = { id: "s2", updatedAt: "w1", key: "D", bpm: 70 };
/** `rec` as a bandmate saved it since. */
const theirs: Rec = { ...rec, key: "C", updatedAt: "v9" };

const never = () => new Promise<never>(() => {});
const conflict = async (): Promise<Rec> => {
  throw new ApiError(409, "Someone else changed this song.", theirs);
};
const noSignal = async (): Promise<Rec> => {
  throw new ApiError(0, "Can't reach the server.");
};

/** Opens record s1 with these copies on the phone (fresh, unless `old`), and `server` to ask for newer ones. */
function open(save: Save, { copies = [rec, other], old = false, server = never as (id: string) => Promise<Rec> } = {}) {
  const store = createStore<string, Rec>(server);
  for (const r of copies) {
    store.remember(r.id, r);
    if (old) store.markStale(r.id);
  }
  const remember = vi.fn((r: Rec) => store.remember(r.id, r));
  const hook = renderHook(
    ({ id, held }: { id: string; held: boolean }) =>
      useShownRecord<Rec, Partial<Rec>>(id, {
        peek: store.peek, load: store.load, save, remember, held, loadFailed: "Could not load this song.",
      }),
    { initialProps: { id: "s1", held: false } },
  );
  return {
    ...hook,
    store,
    remember,
    hold: (held: boolean) => hook.rerender({ id: "s1", held }),
    moveTo: (id: string) => act(async () => hook.rerender({ id, held: false })),
    trySave: (patch: Partial<Rec>, failMessage = "Could not save.") =>
      act(async () => void (await hook.result.current.save(patch, failMessage))),
  };
}

/** Opens record s1 from an old copy, with the server's answer still on its way until `arrive`. */
function openOld(save: Save) {
  let answer!: (r: Rec) => void;
  const hook = open(save, { old: true, server: () => new Promise((resolve) => (answer = resolve)) });
  return { ...hook, arrive: (r: Rec) => act(async () => answer(r)) };
}

describe("useShownRecord saving", () => {
  it("sends the change with the loaded version and keeps the copy the server saved", async () => {
    const send = vi.fn(async () => ({ ...rec, key: "Bb", updatedAt: "v2" }));
    const { result } = open(send);
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save({ key: "Bb" }, "Could not save.");
    });
    expect(ok).toBe(true);
    expect(send).toHaveBeenCalledWith("s1", { key: "Bb" }, "v1");
    expect(result.current.record).toEqual({ ...rec, key: "Bb", updatedAt: "v2" });
  });

  it("shows the change at once, before the server answers, and says it is saving", async () => {
    const { result } = open(never);
    act(() => {
      void result.current.save({ key: "Bb" }, "Could not save.");
    });
    expect(result.current.record?.key).toBe("Bb");
    expect(result.current.saving).toBe(true);
  });

  it("puts the copy back and gives the fallback message when the save fails", async () => {
    const { result } = open(async () => {
      throw new TypeError("network");
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.save({ key: "Bb" }, "Could not save the new key.");
    });
    expect(ok).toBe(false);
    expect(result.current.record).toEqual(rec);
    expect(result.current.error).toBe("Could not save the new key.");
    expect(result.current.conflict).toBeNull();
    expect(result.current.saving).toBe(false);
  });

  it("prefers the server's message", async () => {
    const { result, trySave } = open(async () => {
      throw new ApiError(500, "The server is down.");
    });
    await trySave({ key: "Bb" });
    expect(result.current.error).toBe("The server is down.");
  });

  it("on a conflict, keeps this copy on show until Reload, but the bandmate's on this phone straight away", async () => {
    const { result, trySave, store } = open(conflict);
    await trySave({ key: "Bb" });
    expect(result.current.record).toEqual(rec);
    expect(result.current.conflict).toEqual(theirs);
    expect(result.current.error).toBe("Someone else changed this song.");
    expect(store.peek("s1")).toEqual(theirs);

    act(() => result.current.reload());
    expect(result.current.record).toEqual(theirs);
    expect(result.current.conflict).toBeNull();
    expect(result.current.error).toBe("");
  });

  it("remembers every saved copy", async () => {
    const saved = { ...rec, key: "Bb", updatedAt: "v2" };
    const { trySave, remember } = open(async () => saved);
    await trySave({ key: "Bb" });
    expect(remember).toHaveBeenCalledWith(saved);
  });

  it("refuses a second save while one is running, and the next save sends the new version", async () => {
    let finish!: (r: Rec) => void;
    const send = vi.fn((_id: string, patch: Partial<Rec>) =>
      send.mock.calls.length === 1 ? new Promise<Rec>((r) => (finish = r)) : Promise.resolve({ ...rec, ...patch, updatedAt: "v3" }),
    );
    const { result, trySave } = open(send);
    let first!: Promise<boolean>;
    let second: boolean | undefined;
    act(() => {
      first = result.current.save({ key: "Bb" }, "Could not save.");
    });
    await act(async () => {
      second = await result.current.save({ bpm: 120 }, "Could not save.");
    });
    expect(second).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish({ ...rec, key: "Bb", updatedAt: "v2" });
      await first;
    });
    await trySave({ bpm: 120 });
    expect(send).toHaveBeenLastCalledWith("s1", { bpm: 120 }, "v2");
  });

  describe("after moving to another record while a save runs", () => {
    it("keeps showing the new record when the old save answers, but still remembers the stored copy", async () => {
      let finish!: (r: Rec) => void;
      const { result, moveTo, remember } = open(() => new Promise<Rec>((r) => (finish = r)));
      act(() => void result.current.save({ key: "Bb" }, "Could not save."));
      await moveTo("s2");
      const saved = { ...rec, key: "Bb", updatedAt: "v2" };
      await act(async () => finish(saved));
      expect(result.current.record).toEqual(other);
      expect(remember).toHaveBeenCalledWith(saved);
    });

    it("lets the new record save straight away: the old save only holds up its own record", async () => {
      const { result, moveTo, trySave } = open((id) =>
        id === "s1" ? never() : Promise.resolve({ ...other, key: "E", updatedAt: "w2" }),
      );
      act(() => void result.current.save({ key: "Bb" }, "Could not save."));
      await moveTo("s2");
      expect(result.current.saving).toBe(false);
      await trySave({ key: "E" });
      expect(result.current.record).toEqual({ ...other, key: "E", updatedAt: "w2" });
    });

    it("shows no error or conflict when the old save fails", async () => {
      let fail!: (e: unknown) => void;
      const { result, moveTo } = open(() => new Promise<Rec>((_, j) => (fail = j)));
      act(() => void result.current.save({ key: "Bb" }, "Could not save."));
      await moveTo("s2");
      await act(async () => fail(new ApiError(409, "Someone else changed this song.", theirs)));
      expect(result.current.record).toEqual(other);
      expect(result.current.error).toBe("");
      expect(result.current.conflict).toBeNull();
    });
  });
});

describe("useShownRecord with more than one thing to save", () => {
  it("a save takes away the failure of what it saves, and leaves those said in a form", async () => {
    const send = vi.fn(noSignal);
    const { result } = open(send as Save);
    const trySave = (what: string) => act(async () => void (await result.current.save({ key: "Bb" }, "Could not save.", what, true)));
    await trySave("key");
    await trySave("tempo");
    const [key, tempo] = [result.current.failures.key, result.current.failures.tempo];
    expect(key).toMatchObject({ error: "Can't reach the server.", conflict: null });
    expect(tempo).toMatchObject({ error: "Can't reach the server.", conflict: null });

    await trySave("tempo");
    expect(result.current.failures.key).toBe(key);
    // The same words again can be told from the first time.
    expect(result.current.failures.tempo!.times).toBeGreaterThan(tempo!.times);

    send.mockImplementation(async () => ({ ...rec, updatedAt: "v2" }));
    await trySave("tempo");
    expect(result.current.failures).toEqual({ key });
    await trySave("key");
    expect(result.current.failures).toEqual({});
  });

  it("what isn't said in a form of its own goes once something else is saved, unless it is a conflict", async () => {
    const send = vi.fn(noSignal);
    const { result } = open(send as Save);
    const trySave = (what: string, inForm = false) => act(async () => void (await result.current.save({ key: "Bb" }, "Could not save.", what, inForm)));
    await trySave("key", true);
    await trySave("cover");
    expect(Object.keys(result.current.failures)).toEqual(["key", "cover"]);
    await trySave("tempo", true);
    expect(Object.keys(result.current.failures)).toEqual(["key", "tempo"]);
  });

  it("Cancel takes away only the failure of what was cancelled", async () => {
    const { result, hold } = open(noSignal);
    hold(true);
    for (const what of ["key", "tempo"]) await act(async () => void (await result.current.save({ key: "Bb" }, "Could not save.", what, true)));
    act(() => result.current.dismiss("tempo"));
    expect(Object.keys(result.current.failures)).toEqual(["key"]);
    hold(false);
    act(() => result.current.dismiss("key"));
    expect(result.current.failures).toEqual({});
  });

  it("a conflict waits for its answer while something else is saved", async () => {
    const send = vi.fn(conflict);
    const { result } = open(send);
    await act(async () => void (await result.current.save({ key: "Bb" }, "Could not save.", "key")));
    send.mockImplementation(noSignal);
    await act(async () => void (await result.current.save({ bpm: 120 }, "Could not save.", "tempo")));
    expect(result.current.failures.key).toMatchObject({ error: "Someone else changed this song.", conflict: theirs });
    expect(result.current.record).toEqual(rec);
    // Said once, by the last to meet it: one Reload answers it for both.
    send.mockImplementation(conflict);
    await act(async () => void (await result.current.save({ bpm: 120 }, "Could not save.", "tempo")));
    expect(Object.keys(result.current.failures)).toEqual(["tempo"]);
    act(() => result.current.reload());
    expect(result.current.failures).toEqual({});
    expect(result.current.record).toEqual(theirs);
  });
});

describe("useShownRecord loading", () => {
  it("has this phone's copy on the very first render, however old", () => {
    const renders: (Rec | null)[] = [];
    const store = createStore<string, Rec>(never);
    store.remember("s1", rec);
    store.markStale("s1");
    renderHook(() => {
      const shown = useShownRecord<Rec, Partial<Rec>>("s1", {
        peek: store.peek, load: store.load, save: never, remember: () => {}, loadFailed: "",
      });
      renders.push(shown.record);
    });
    expect(renders[0]).toEqual(rec);
  });

  it("shows an old copy and then the one the server has now", async () => {
    const { result, arrive } = openOld(never);
    expect(result.current.record).toEqual(rec);
    await arrive(theirs);
    expect(result.current.record).toEqual(theirs);
  });

  it("keeps showing the old copy, without an error, when the refresh fails", async () => {
    const server = vi.fn(noSignal);
    const { result } = open(never, { old: true, server });
    await act(async () => {});
    expect(server).toHaveBeenCalledTimes(1);
    expect(result.current.record).toEqual(rec);
    expect(result.current.loadError).toBeNull();
  });

  it("says why when there is no copy to show, and starts afresh on the next record", async () => {
    const { result, moveTo } = open(never, { copies: [other], server: noSignal });
    expect(result.current.record).toBeNull();
    expect(result.current.loadError).toBeNull();
    await act(async () => {});
    expect(result.current.loadError).toBe("Can't reach the server.");
    await moveTo("s2");
    expect(result.current.record).toEqual(other);
    expect(result.current.loadError).toBeNull();
  });

  it("gives its own message when the server gives no reason", async () => {
    const { result } = open(never, { copies: [], server: () => Promise.reject(new TypeError("boom")) });
    await act(async () => {});
    expect(result.current.loadError).toBe("Could not load this song.");
  });

  it("shows nothing of the record before while the next one loads", async () => {
    const { result, moveTo, trySave } = open(conflict, { copies: [rec] });
    await trySave({ key: "Bb" });
    await moveTo("s2");
    expect(result.current.record).toBeNull();
    expect(result.current.error).toBe("");
    expect(result.current.conflict).toBeNull();
  });
});

describe("useShownRecord moving on from a conflict", () => {
  it("leaves the message and the conflict behind when the next record is on this phone", async () => {
    const { result, moveTo, trySave } = open(conflict);
    await trySave({ key: "Bb" });
    await moveTo("s2");
    expect(result.current.record).toEqual(other);
    expect(result.current.error).toBe("");
    expect(result.current.conflict).toBeNull();
  });
});

describe("useShownRecord when a newer copy arrives in the background", () => {
  it("shows it, and the next save sends its version", async () => {
    const send = vi.fn(async () => ({ ...rec, updatedAt: "v3" }));
    const { result, arrive, trySave } = openOld(send);
    await arrive({ ...rec, key: "C", updatedAt: "v2" });
    expect(result.current.record?.key).toBe("C");
    await trySave({ bpm: 100 });
    expect(send).toHaveBeenCalledWith("s1", { bpm: 100 }, "v2");
  });

  it("ignores one older than what a save brought back, so the next save isn't a false conflict", async () => {
    const send = vi.fn(async (_id: string, patch: Partial<Rec>) => ({ ...rec, ...patch, updatedAt: "v2" }));
    const { result, arrive, trySave } = openOld(send);
    await trySave({ key: "Bb" });
    await arrive(rec);
    expect(result.current.record).toMatchObject({ key: "Bb", updatedAt: "v2" });
    await trySave({ key: "B" });
    expect(send).toHaveBeenLastCalledWith("s1", { key: "B" }, "v2");
  });

  it("ignores it while a save is running", async () => {
    const { result, arrive } = openOld(never);
    act(() => void result.current.save({ key: "Bb" }, "x"));
    await arrive({ ...rec, updatedAt: "v2" });
    expect(result.current.record?.key).toBe("Bb");
  });

  it("shows it after a save that failed without a conflict, still says why, and the next save sends its version", async () => {
    const send = vi.fn(noSignal);
    const { result, arrive, trySave } = openOld(send);
    await trySave({ key: "Bb" });
    await arrive(theirs);
    expect(result.current.error).toBe("Can't reach the server.");
    expect(result.current.record).toEqual(theirs);
    await trySave({ key: "Bb" });
    expect(send).toHaveBeenLastCalledWith("s1", { key: "Bb" }, "v9");
  });

  it("shows one that arrived during a save that then had no signal, still says why, and the next save sends its version", async () => {
    let fail!: () => void;
    const send = vi.fn(() => new Promise<Rec>((_, reject) => (fail = () => reject(new ApiError(0, "Can't reach the server.")))));
    const { result, arrive } = openOld(send);
    act(() => void result.current.save({ key: "Bb" }, "Could not save."));
    await arrive(theirs);
    await act(async () => fail());
    expect(result.current.error).toBe("Can't reach the server.");
    expect(result.current.record).toEqual(theirs);
    act(() => void result.current.save({ key: "Bb" }, "Could not save."));
    expect(send).toHaveBeenLastCalledWith("s1", { key: "Bb" }, "v9");
  });

  it("shows the bandmate's version when a second try after a conflict had no signal, and still says why", async () => {
    const send = vi.fn(conflict);
    const { result, trySave } = open(send);
    await trySave({ key: "Bb" });
    send.mockImplementation(noSignal);
    await trySave({ key: "Bb" });
    expect(result.current.conflict).toBeNull();
    expect(result.current.error).toBe("Can't reach the server.");
    expect(result.current.record).toEqual(theirs);
  });

  it("leaves a conflict on show for the user to answer", async () => {
    const { result, arrive, trySave } = openOld(conflict);
    await trySave({ key: "Bb" });
    await arrive(theirs);
    expect(result.current.conflict).toEqual(theirs);
    expect(result.current.record).toEqual(rec);
  });

  it("leaves a conflict on show even when it arrives right behind it, before the page has drawn it", async () => {
    const { result, arrive, trySave } = openOld(conflict);
    await act(async () => {
      await trySave({ key: "Bb" });
      await arrive(theirs);
    });
    expect(result.current.conflict).toEqual(theirs);
    expect(result.current.record).toEqual(rec);
  });

  it("shows another record whatever its version", async () => {
    const { result, moveTo } = open(never, { copies: [rec, { ...other, updatedAt: "a0" }] });
    await moveTo("s2");
    expect(result.current.record?.id).toBe("s2");
  });
});

describe("useShownRecord while a change is open (held)", () => {
  it("keeps the copy the change started from, and saves against its version", async () => {
    const send = vi.fn(conflict);
    const { result, arrive, hold, trySave } = openOld(send);
    hold(true);
    await arrive(theirs);
    expect(result.current.record).toEqual(rec);
    await trySave({ key: "Bb" });
    expect(send).toHaveBeenCalledWith("s1", { key: "Bb" }, "v1");
  });

  it("shows the newer copy once the change is closed", async () => {
    const { result, arrive, hold } = openOld(never);
    hold(true);
    await arrive(theirs);
    hold(false);
    expect(result.current.record).toEqual(theirs);
  });

  it("keeps a failed save's message, and the copy it is about, when the change closes without Cancel", async () => {
    const { result, hold, trySave } = open(conflict);
    hold(true);
    await trySave({ key: "Bb" });
    hold(false);
    expect(result.current.record).toEqual(rec);
    expect(result.current.conflict).toEqual(theirs);
  });

  it("Reload works while it is open", async () => {
    const { result, hold, trySave } = open(conflict);
    hold(true);
    await trySave({ key: "Bb" });
    act(() => result.current.reload());
    expect(result.current.record).toEqual(theirs);
    expect(result.current.error).toBe("");
  });
});

describe("useShownRecord dismiss (Cancel)", () => {
  it("clears the error and conflict and shows the bandmate's version", async () => {
    const { result, trySave } = open(conflict);
    await trySave({ key: "Bb" });
    act(() => result.current.dismiss());
    expect(result.current.error).toBe("");
    expect(result.current.conflict).toBeNull();
    expect(result.current.record).toEqual(theirs);
  });

  it("shows the bandmate's version too when a second try had no signal", async () => {
    const send = vi.fn(conflict);
    const { result, hold, trySave } = open(send);
    hold(true);
    await trySave({ key: "Bb" });
    send.mockImplementation(noSignal);
    await trySave({ key: "Bb" });
    // The change is still open, so it keeps the copy it started from, and that copy's version.
    expect(result.current.record).toEqual(rec);
    expect(send).toHaveBeenLastCalledWith("s1", { key: "Bb" }, "v1");
    hold(false);
    act(() => result.current.dismiss());
    expect(result.current.error).toBe("");
    expect(result.current.record).toEqual(theirs);
  });

  it("while another change is still open, keeps the conflict until that one is cancelled too", async () => {
    const { result, hold, trySave } = open(conflict);
    hold(true);
    await trySave({ key: "Bb" });
    act(() => result.current.dismiss());
    expect(result.current.conflict).toEqual(theirs);
    expect(result.current.record).toEqual(rec);
    hold(false);
    act(() => result.current.dismiss());
    expect(result.current.conflict).toBeNull();
    expect(result.current.record).toEqual(theirs);
  });

  it("while another change is still open, still clears an error that isn't a conflict", async () => {
    const { result, hold, trySave } = open(noSignal);
    hold(true);
    await trySave({ key: "Bb" });
    act(() => result.current.dismiss());
    expect(result.current.error).toBe("");
    expect(result.current.record).toEqual(rec);
  });
});

describe("useShownRecord when the record isn't found", () => {
  const missing = async (): Promise<Rec> => {
    throw new ApiError(404, "Not found");
  };
  /** Opens s1, with `elsewhere` answering only when `answer` is called. */
  function search(load: (id: string) => Promise<Rec>, seen?: Rec) {
    const go = vi.fn(() => true);
    let answer!: (open: (() => boolean) | null) => Promise<void>;
    const elsewhere = vi.fn(() => new Promise<(() => boolean) | null>((resolve) => (answer = (open) => act(async () => resolve(open)))));
    const hook = renderHook(
      ({ id }: { id: string }) =>
        useShownRecord<Rec, Partial<Rec>>(id, {
          peek: () => seen, load: (i) => (i === "s1" ? load(i) : never()), save: never, remember: () => {}, loadFailed: "Could not load.", elsewhere,
        }),
      { initialProps: { id: "s1" } },
    );
    return { ...hook, go, elsewhere, answer: (open: (() => boolean) | null) => answer(open) };
  }

  it("is still loading while it is looked for elsewhere, and goes there when it is", async () => {
    const { result, elsewhere, answer, go } = search(missing);
    await act(async () => {});
    expect(elsewhere).toHaveBeenCalledWith("s1");
    expect(result.current.loadError).toBeNull();
    await answer(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(result.current.loadError).toBeNull();
  });

  it("says it wasn't found when it is nowhere else", async () => {
    const { result, answer } = search(missing);
    await act(async () => {});
    await answer(null);
    expect(result.current.loadError).toBe("Not found");
  });

  it("says it wasn't found when this phone can't switch to where it is", async () => {
    const { result, answer } = search(missing);
    await act(async () => {});
    await answer(() => false);
    expect(result.current.loadError).toBe("Not found");
  });

  it("goes nowhere once the page was left, or moved to another record", async () => {
    const left = search(missing);
    await act(async () => {});
    left.unmount();
    await left.answer(left.go);
    expect(left.go).not.toHaveBeenCalled();

    const moved = search(missing);
    await act(async () => {});
    moved.rerender({ id: "s2" });
    await moved.answer(moved.go);
    expect(moved.go).not.toHaveBeenCalled();
    expect(moved.result.current.loadError).toBeNull();
  });

  it.each<[string, () => Promise<Rec>, Rec | undefined]>([
    ["there is no signal", noSignal, undefined],
    ["the site fails", async () => { throw new ApiError(500, "Broken"); }, undefined],
    ["it was on the screen already", missing, rec],
  ])("isn't looked for when %s", async (_when, load, seen) => {
    const { result, elsewhere } = search(load, seen);
    await act(async () => {});
    expect(elsewhere).not.toHaveBeenCalled();
    expect(result.current.record).toEqual(seen ?? null);
  });
});
