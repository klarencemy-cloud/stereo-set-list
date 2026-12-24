import { beforeEach, describe, expect, it } from "vitest";
import { moveLink, receiveMove } from "../../src/app/moveDevice";

const NEW_ADDRESS = "https://new.example";
const hashOf = (settings: unknown) => `#move=${encodeURIComponent(JSON.stringify(settings))}`;

const emptyStorage = { length: 0 } as Storage;

beforeEach(() => localStorage.clear());

describe("moving a phone's settings to the new address", () => {
  it("carries this app's settings across, and nothing else", () => {
    const notes = '[{"text":"señor 🎸 & #1"}]';
    localStorage.setItem("stereo-set:stage-notes:s1", notes);
    localStorage.setItem("stereo-set:show-chords", "off");
    localStorage.setItem("other", "x");
    const link = moveLink(NEW_ADDRESS, localStorage);
    expect(link.startsWith("https://new.example/#move=")).toBe(true);

    localStorage.clear();
    expect(receiveMove(new URL(link).hash, localStorage)).toBe(2);
    expect(localStorage.getItem("stereo-set:stage-notes:s1")).toBe(notes);
    expect(localStorage.getItem("stereo-set:show-chords")).toBe("off");
    expect(localStorage.getItem("other")).toBeNull();
  });

  it("leaves the open HQ behind: which one that is belongs to a login, and the link carries none", () => {
    localStorage.setItem("stereo-set:hq", "h1");
    localStorage.setItem("stereo-set:show-chords", "off");
    expect(decodeURIComponent(moveLink(NEW_ADDRESS, localStorage))).not.toContain("stereo-set:hq");

    localStorage.clear();
    expect(receiveMove(hashOf({ "stereo-set:hq": "h2", "stereo-set:show-chords": "off" }), localStorage)).toBe(1);
    expect(localStorage.getItem("stereo-set:hq")).toBeNull();
  });

  it.each([
    ["stereo-set:me", '{"id":"A"}'],
    ["stereo-set:hq-lost", '{"id":"h1","name":"X"}'],
    ["stereo-set:login", '"x"'],
    ["stereo-set:stage-notes-owner", "A"],
    ["stereo-set:kept:A:s1", "[]"],
  ])("a move link can't set who is logged in, or carry what goes with it: %s", (key, value) => {
    localStorage.setItem(key, value);
    expect(moveLink(NEW_ADDRESS, localStorage)).toBe(moveLink(NEW_ADDRESS, emptyStorage));

    localStorage.clear();
    expect(receiveMove(hashOf({ [key]: value }), localStorage)).toBe(0);
    expect(localStorage.length).toBe(0);
  });

  it("keeps what the new address already has, so following the link twice is safe", () => {
    localStorage.setItem("stereo-set:show-chords", "on");
    expect(receiveMove(hashOf({ "stereo-set:show-chords": "off" }), localStorage)).toBe(0);
    expect(localStorage.getItem("stereo-set:show-chords")).toBe("on");
  });

  it.each(["", "#", "#chorus", "#move=", "#move=%", "#move=%7B", "#move=null", "#move=%5B1%5D"])(
    "ignores %j: not a move link, or a damaged one",
    (hash) => {
      expect(receiveMove(hash, localStorage)).toBe(0);
      expect(localStorage.length).toBe(0);
    },
  );

  it("stores only text under stereo-set: keys", () => {
    expect(receiveMove(hashOf({ evil: "x", "stereo-set:a": 5, "stereo-set:b": "ok" }), localStorage)).toBe(1);
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem("stereo-set:b")).toBe("ok");
  });

  it("doesn't stop the app when storage is full", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    } as unknown as Storage;
    expect(receiveMove(hashOf({ "stereo-set:a": "1" }), full)).toBe(0);
  });

  it("still links to the new address when storage can't be read", () => {
    const blocked = {
      get length(): number {
        throw new DOMException("blocked", "SecurityError");
      },
    } as unknown as Storage;
    expect(moveLink(NEW_ADDRESS, blocked)).toBe("https://new.example/#move=%7B%7D");
  });
});
