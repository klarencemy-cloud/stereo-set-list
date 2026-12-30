import { afterEach, describe, expect, it, vi } from "vitest";
import { UUID } from "../../netlify/functions/lib/checks";
import { randomId } from "../../src/app/device";

afterEach(() => vi.unstubAllGlobals());

describe("randomId", () => {
  it("makes ids that the server takes, a new one each time, also where the browser has no randomUUID", () => {
    for (const how of [crypto, {}]) {
      vi.stubGlobal("crypto", how);
      const [one, other] = [randomId(), randomId()];
      expect(one).toMatch(UUID);
      expect(other).toMatch(UUID);
      expect(other).not.toBe(one);
    }
  });
});
