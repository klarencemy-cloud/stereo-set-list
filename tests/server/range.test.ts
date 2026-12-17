import { describe, expect, it } from "vitest";
import { parseRange, partSlice } from "../../netlify/functions/lib/range";

describe("parseRange", () => {
  it("with no Range header, asks for the whole file", () => {
    expect(parseRange(null, 100)).toEqual({ start: 0, end: 99 });
  });

  it("reads a closed range, an open-ended one and a suffix", () => {
    expect(parseRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(parseRange("bytes=40-", 100)).toEqual({ start: 40, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
  });

  it("clips an end past the file, and a suffix longer than the file", () => {
    expect(parseRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 });
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
  });

  it("uses the first of several ranges", () => {
    expect(parseRange("bytes=0-9, 20-29", 100)).toEqual({ start: 0, end: 9 });
  });

  it("ignores a header it can't read, as HTTP says, and sends the whole file", () => {
    expect(parseRange("items=0-9", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=9-2", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=abc", 100)).toEqual({ start: 0, end: 99 });
  });

  it("can't satisfy a start past the end, or an empty suffix", () => {
    expect(parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 100)).toBe("unsatisfiable");
  });
});

describe("partSlice", () => {
  it("stays inside the part the range starts in", () => {
    // Parts of 10 bytes; a request for 5..24 is answered with 5..9, read from part 0.
    expect(partSlice({ start: 5, end: 24 }, 10)).toEqual({ part: 0, offset: 5, length: 5, sent: { start: 5, end: 9 } });
    expect(partSlice({ start: 12, end: 14 }, 10)).toEqual({ part: 1, offset: 2, length: 3, sent: { start: 12, end: 14 } });
    expect(partSlice({ start: 20, end: 99 }, 10)).toEqual({ part: 2, offset: 0, length: 10, sent: { start: 20, end: 29 } });
  });
});
