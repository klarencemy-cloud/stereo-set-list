import { useCallback, useRef } from "react";
import type { Me } from "../../shared/hq";
import { ApiError, api } from "../api";
import { LOGGED_OUT, isThisPerson, loginIsOurs } from "../me";

/** What went wrong, in the words to say. */
export class Told extends Error {}
/** For `useSend`: a Told says its own words, anything else the usual ones. */
export const explain = (e: unknown) => (e instanceof Told ? e.message : undefined);

/** Whether the site may have done what it was asked although no useful answer came. */
export const mayHaveWorked = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status >= 500;

const CANT_TELL = "We can't tell if that worked. Try again when you have a connection.";

/** Does `work` as this person, or nothing at all once someone else's login has taken over. Every change goes through it. */
export async function asUs<T>(work: () => Promise<T>): Promise<T> {
  if (!loginIsOurs()) throw new Told(LOGGED_OUT);
  return work();
}

/** How the site says this person is now, for a `look`: how someone else is says nothing about them. */
export async function lookAtMe(): Promise<Me> {
  const answer = await api.me();
  if (!isThisPerson(answer)) throw new Told(LOGGED_OUT);
  return answer;
}

/**
 * For changes that must not be said to have failed, nor be asked for twice, while they may have worked: when no answer
 * came, `look` asks the site how things are now, and gives what came of the change, or null when it didn't happen. When
 * that can't be told either, the next try looks first. `cantTell` and `notDone` are the words for those two, where the
 * usual ones say too little.
 */
export function useSure({ cantTell = CANT_TELL, notDone }: { cantTell?: string; notDone?: string } = {}) {
  const unsure = useRef(false);
  return useCallback(async <T>(work: () => Promise<T>, look: () => Promise<T | null>): Promise<T> => {
    async function lookNow(): Promise<T | null> {
      unsure.current = true;
      let found: T | null;
      try {
        found = await look();
      } catch (e) {
        // A refusal is an answer, with its own words.
        throw e instanceof Told || !mayHaveWorked(e) ? e : new Told(cantTell);
      }
      // It may have been someone else who was answered.
      if (!loginIsOurs()) throw new Told(LOGGED_OUT);
      unsure.current = false;
      return found;
    }

    if (unsure.current) {
      const found = await asUs(lookNow);
      if (found !== null) return found;
    }
    // Then nothing leaves the phone.
    const noSignal = !navigator.onLine;
    try {
      return await asUs(work);
    } catch (e) {
      if (noSignal || e instanceof Told || !mayHaveWorked(e)) throw e;
      const found = await lookNow();
      if (found !== null) return found;
      throw notDone === undefined ? e : new Told(notDone);
    }
  }, [cantTell, notDone]);
}
