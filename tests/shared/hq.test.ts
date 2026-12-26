import { describe, it, expect } from "vitest";
import { can, canRemove, hqChoices, tidyInviteCode } from "../../src/shared/hq";

describe("role rules", () => {
  it.each(["rename", "changeCover", "delete", "restore", "makeAdmin"] as const)("%s is for the owner and admins", (a) => {
    expect([can("owner", a), can("admin", a), can("member", a)]).toEqual([true, true, false]);
  });

  it.each(["takeAdmin", "handOver"] as const)("%s is for the owner only", (a) => {
    expect([can("owner", a), can("admin", a), can("member", a)]).toEqual([true, false, false]);
  });

  it("each role gets its own choices for the HQ, and only the owner can't leave", () => {
    expect(hqChoices("owner")).toEqual(["rename", "handOver", "delete"]);
    expect(hqChoices("admin")).toEqual(["rename", "leave", "delete"]);
    expect(hqChoices("member")).toEqual(["leave"]);
  });

  it("an admin removes members, only the owner removes an admin, nobody removes the owner", () => {
    expect(canRemove("admin", "member")).toBe(true);
    expect(canRemove("admin", "admin")).toBe(false);
    expect(canRemove("owner", "admin")).toBe(true);
    expect(canRemove("member", "member")).toBe(false);
    expect(canRemove("owner", "owner")).toBe(false);
  });
});

describe("invite codes", () => {
  it.each([["k7qm42xp", "K7QM-42XP"], [" K7QM - 42XP ", "K7QM-42XP"], ["K7QM-42X", null], ["K7QM-42X0", null]])(
    "reads the typed code %j as %j",
    (typed, code) => expect(tidyInviteCode(typed)).toBe(code),
  );
});
