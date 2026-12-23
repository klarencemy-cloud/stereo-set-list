import { describe, expect, it } from "vitest";
import type { Active, Over } from "@dnd-kit/core";
import { dragAnnouncements } from "../../src/app/components/dragAnnouncements";

const rows = [
  { id: "song:abc", name: "Alpha" },
  { id: "break:b1", name: "Set 2" },
  { id: "song:def", name: "Beta" },
];
const say = dragAnnouncements(rows);
const at = (active: string, over: string | null) => ({
  active: { id: active } as Active,
  over: over === null ? null : ({ id: over } as Over),
});

describe("dragAnnouncements", () => {
  it("names what is moved and its place in the list, never an id", () => {
    expect(say.onDragStart(at("song:abc", null))).toBe("Picked up Alpha, 1 of 3.");
    expect(say.onDragOver(at("song:abc", "song:def"))).toBe("Alpha, 3 of 3.");
    expect(say.onDragEnd(at("song:abc", "break:b1"))).toBe("Dropped Alpha, 2 of 3.");
    expect(say.onDragCancel(at("song:abc", "break:b1"))).toBe("Alpha is back where it was, 1 of 3.");
  });

  it("says where it went back to when dropped outside the list", () => {
    expect(say.onDragOver(at("song:abc", null))).toBeUndefined();
    expect(say.onDragEnd(at("song:abc", null))).toBe("Alpha is back where it was, 1 of 3.");
  });
});
