import { beforeEach, describe, expect, it } from "vitest";
import { giveStageNotes, hideStageNotes, showStageNotes } from "../../src/app/stageNotesOwner";

const VISIBLE = "stereo-set:stage-notes:";
const OWNER = "stereo-set:stage-notes-owner";
const kept = (person: string, song: string) => `stereo-set:kept:${person}:${song}`;
const note = (id: string, text = id) => ({ id, part: "Verse 1", sourceIndex: 1, line: "Hello", text });
const put = (key: string, ...notes: ReturnType<typeof note>[]) => localStorage.setItem(key, JSON.stringify(notes));
/** The words of the notes under `key`, or null when it isn't there. */
const words = (key: string) => {
  const raw = localStorage.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as { text: string }[]).map((n) => n.text);
};

/** This phone's storage, refusing to write the keys `refuses` picks. */
function refusing(refuses: (key: string, nth: number) => boolean): Storage {
  let nth = 0;
  return new Proxy(localStorage, {
    get(target, name) {
      if (name === "setItem") {
        return (key: string, value: string) => {
          if (refuses(key, ++nth)) throw new DOMException("full", "QuotaExceededError");
          target.setItem(key, value);
        };
      }
      const value = Reflect.get(target, name) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

beforeEach(() => localStorage.clear());

describe("hiding and showing one person's stage notes", () => {
  it("hides them under the person's name, and shows them again just as they were", () => {
    put(`${VISIBLE}s1`, note("n1"));
    localStorage.setItem("stereo-set:stage-colours", "x");
    const before = localStorage.getItem(`${VISIBLE}s1`);
    hideStageNotes("A", localStorage);
    expect(localStorage.getItem(`${VISIBLE}s1`)).toBeNull();
    expect(localStorage.getItem(kept("A", "s1"))).toBe(before);
    expect(localStorage.getItem("stereo-set:stage-colours")).toBe("x");
    showStageNotes("A", localStorage);
    expect(localStorage.getItem(`${VISIBLE}s1`)).toBe(before);
    expect(localStorage.getItem(kept("A", "s1"))).toBeNull();
  });

  it("a song with notes in both places keeps both, once per note, as the visible one has it", () => {
    put(`${VISIBLE}s1`, note("n1", "newer"), note("n2"));
    put(kept("A", "s1"), note("n1", "older"), note("n3"));
    showStageNotes("A", localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["newer", "n2", "n3"]);

    put(kept("A", "s1"), note("n1", "older"), note("n4"));
    hideStageNotes("A", localStorage);
    expect(words(kept("A", "s1"))).toEqual(["newer", "n2", "n3", "n4"]);
  });

  it.each([
    ["visible", `${VISIBLE}s1`, kept("A", "s1")],
    ["hidden", kept("A", "s1"), `${VISIBLE}s1`],
  ])("a damaged %s copy doesn't take the good one with it", (_which, damaged, good) => {
    localStorage.setItem(damaged, "{");
    put(good, note("n1"));
    showStageNotes("A", localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["n1"]);
  });

  it("a storage error half-way through hiding loses no note", () => {
    for (const song of ["s1", "s2", "s3"]) put(`${VISIBLE}${song}`, note(song));
    hideStageNotes("A", refusing((_key, nth) => nth === 2));
    for (const song of ["s1", "s2", "s3"]) {
      expect([words(`${VISIBLE}${song}`), words(kept("A", song))].filter(Boolean)).toEqual([[song]]);
    }
    expect(Object.keys(localStorage).filter((k) => k.startsWith(VISIBLE))).toHaveLength(1);
  });
});

describe("whose stage notes show", () => {
  it("A's notes are hidden from B and come back for A", () => {
    giveStageNotes("A", localStorage);
    put(`${VISIBLE}s1`, note("a"));
    giveStageNotes(null, localStorage);
    expect(words(`${VISIBLE}s1`)).toBeNull();
    giveStageNotes("B", localStorage);
    expect(words(`${VISIBLE}s1`)).toBeNull();
    put(`${VISIBLE}s1`, note("b"));
    giveStageNotes("A", localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["a"]);
    giveStageNotes("B", localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["b"]);
  });

  it("notes from before logins existed go to the first person only", () => {
    put(`${VISIBLE}s1`, note("old"));
    giveStageNotes(null, localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["old"]);
    giveStageNotes("A", localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["old"]);
    giveStageNotes("B", localStorage);
    expect(words(`${VISIBLE}s1`)).toBeNull();
    expect(words(kept("A", "s1"))).toEqual(["old"]);
  });

  it("what a hide left behind is hidden as A's before B's notes show", () => {
    giveStageNotes("A", localStorage);
    put(`${VISIBLE}s1`, note("a1"));
    put(`${VISIBLE}s2`, note("a2"));
    put(kept("B", "s1"), note("b1"));
    giveStageNotes(null, refusing((key) => key === kept("A", "s2")));
    expect(words(`${VISIBLE}s2`)).toEqual(["a2"]);
    giveStageNotes("B", localStorage);
    expect(words(`${VISIBLE}s1`)).toEqual(["b1"]);
    expect(words(`${VISIBLE}s2`)).toBeNull();
    expect(words(kept("A", "s2"))).toEqual(["a2"]);
  });

  it("while storage refuses to hide A's notes, they stay A's and B's stay hidden", () => {
    giveStageNotes("A", localStorage);
    put(`${VISIBLE}s1`, note("a"));
    put(kept("B", "s1"), note("b"));
    giveStageNotes("B", refusing((key) => key.startsWith("stereo-set:kept:A:")));
    expect(words(`${VISIBLE}s1`)).toEqual(["a"]);
    expect(words(kept("B", "s1"))).toEqual(["b"]);
    expect(localStorage.getItem(OWNER)).toBe("A");
  });

  it("when the owner couldn't be written down, the person who had the phone counts as it", () => {
    const full = refusing((key) => key === OWNER);
    giveStageNotes("A", full);
    put(`${VISIBLE}s1`, note("a"));
    giveStageNotes("B", localStorage, "A");
    expect(words(`${VISIBLE}s1`)).toBeNull();
    expect(words(kept("A", "s1"))).toEqual(["a"]);
  });
});
