import { describe, expect, it } from "vitest";
import * as schedule from "../../src/app/metronome/schedule";
import * as shared from "../../src/shared/metronome";

describe("tempo constants", () => {
  it("are shared with the scheduler", () => {
    expect(schedule.MIN_BPM).toBe(shared.MIN_BPM);
    expect(schedule.MAX_BPM).toBe(shared.MAX_BPM);
    expect(schedule.BEATS_PER_BAR).toBe(shared.BEATS_PER_BAR);
    expect(schedule.clampBpm(500)).toBe(300);
  });
});
