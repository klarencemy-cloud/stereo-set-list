import type { Question } from "./components/QuestionSheet";
import type { Ask } from "./components/useQuestion";

export const LEAVE: Question = {
  kind: "leave",
  title: "Leave without saving?",
  text: "You have unsaved changes.",
  yes: "Leave without saving",
};

/** Asks before something stored is deleted. */
export function askToDelete(ask: Ask, { name, text, yes, onYes }: { name: string; text: string; yes: string; onYes: () => void }): void {
  ask({ kind: "delete", title: `Delete "${name}"?`, text, yes, onYes });
}

const throwAway = (what: string, text?: string): Question => ({ kind: "throwAway", title: `Throw away ${what}?`, text, yes: "Throw away" });

export const THROW_AWAY_SETLIST = throwAway("your changes to the setlist");
/** For a Save of the setlist while songs are ticked in Add songs: they aren't part of it. */
export const saveWithoutTicked = (count: number): Question => ({
  kind: "replace",
  title: "Save without the ticked songs?",
  text: count === 1 ? "1 ticked song hasn't been added to the setlist." : `${count} ticked songs haven't been added to the setlist.`,
  yes: "Save without adding",
});

export const THROW_AWAY_DETAILS = throwAway("your changes to the details");
/** For closing the print editor, and for leaving the page under it: a changed sheet can't be saved at all. */
export const THROW_AWAY_PRINT = throwAway("your changes", "Nothing here is saved.");

/**
 * Runs `onReplace`, which saves something the user chose in place of the value on show, asking first when that value has
 * changed since. A save only counts as a conflict when the page hasn't got the bandmate's version yet; once theirs
 * shows, it would be replaced without a word. So a choice that waits (a photo to try again, a tempo) keeps the value it
 * was made over.
 */
export function replaceAfterAsking<T>(ask: Ask, { what, yes, madeOver, onShow, onReplace }: {
  what: string;
  yes: string;
  madeOver: T;
  onShow: T;
  onReplace: () => void;
}): void {
  if (JSON.stringify(madeOver) === JSON.stringify(onShow)) onReplace();
  else ask({ kind: "replace", title: `${what} has changed since you chose yours. Replace it?`, yes, onYes: onReplace });
}
