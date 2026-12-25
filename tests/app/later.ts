import { act } from "@testing-library/react";

/** An answer that comes, or fails, when the test says so. */
export function later<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
  return { promise, answer: (value: T) => act(async () => resolve(value)), fail: (e: unknown) => act(async () => reject(e)) };
}
