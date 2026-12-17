// HTTP byte ranges over a recording stored as fixed-size parts, so a player can stream it.

/** Bytes `start` to `end` of a file, both included. */
export interface ByteSpan {
  start: number;
  end: number;
}

/**
 * The bytes a `Range` header asks for, in a file of `size` bytes. Only the first range of a
 * multi-range request is used. A missing or unreadable header means the whole file, as HTTP says.
 */
export function parseRange(header: string | null, size: number): ByteSpan | "unsatisfiable" {
  const whole = { start: 0, end: size - 1 };
  const m = header?.match(/^bytes=\s*(\d*)-(\d*)\s*(,|$)/);
  if (!m || (m[1] === "" && m[2] === "")) return whole;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    return suffix === 0 ? "unsatisfiable" : { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(m[1]);
  if (m[2] !== "" && Number(m[2]) < start) return whole;
  if (start >= size) return "unsatisfiable";
  const end = m[2] === "" ? size - 1 : Number(m[2]);
  return { start, end: Math.min(end, size - 1) };
}

/** The bytes to read from one stored part to answer (the start of) a range. */
export interface PartSlice {
  /** Which part to read. */
  part: number;
  /** Where in that part to start, and how many bytes to take. */
  offset: number;
  length: number;
  /** The file positions those bytes cover. */
  sent: ByteSpan;
}

/**
 * Where a span starts among parts of `partSize` bytes, cut off at the end of that part: one answer
 * sends at most one stored part, and the player asks again for the rest.
 */
export function partSlice(span: ByteSpan, partSize: number): PartSlice {
  const part = Math.floor(span.start / partSize);
  const partStart = part * partSize;
  const end = Math.min(span.end, partStart + partSize - 1);
  return { part, offset: span.start - partStart, length: end - span.start + 1, sent: { start: span.start, end } };
}
