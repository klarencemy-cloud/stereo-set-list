import { useState } from "react";

/*
 * Settings kept on this device only (localStorage), each stored as JSON under its full key. Every read and write
 * goes through here, so a blocked or damaged store is handled the same way for every setting.
 */

/** The value saved under `key`, or `fallback` when none is saved, it fails `valid`, or storage can't be read. */
export function readSetting<T>(key: string, fallback: T, valid: (v: unknown) => boolean): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const v: unknown = JSON.parse(raw);
      if (valid(v)) return v as T;
    }
  } catch {
    // Storage blocked (private mode) or a damaged value: the default.
  }
  return fallback;
}

/** Saves `value` under `key`; when storage is blocked or full it is simply not saved. */
export function writeSetting(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not saved, but the change still applies for this visit.
  }
}

/** Forgets what is saved under `key`. */
export function removeSetting(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was saved.
  }
}

/** A setting kept on this device under `key`: its value, and a setter that applies it now and saves it. */
export function useSetting<T>(key: string, fallback: T, valid: (v: unknown) => boolean): [T, (next: T) => void] {
  return useMovingSetting(() => key, fallback, valid);
}

/** A setting whose key can change while it is in use: `keyNow` is asked at every read and write. */
export function useMovingSetting<T>(keyNow: () => string, fallback: T, valid: (v: unknown) => boolean): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => readSetting(keyNow(), fallback, valid));
  return [
    value,
    (next: T) => {
      setValue(next);
      writeSetting(keyNow(), next);
    },
  ];
}
