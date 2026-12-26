import type { Ask } from "./components/useQuestion";

/** Asks before something stored is deleted. */
export function askToDelete(ask: Ask, { name, text, yes, onYes }: { name: string; text: string; yes: string; onYes: () => void }): void {
  ask({ kind: "delete", title: `Delete "${name}"?`, text, yes, onYes });
}

/** Asks before changes that are stored nowhere are thrown away. */
export function askToThrowAway(ask: Ask, { what, text, onYes }: { what: string; text?: string; onYes: () => void }): void {
  ask({ kind: "throwAway", title: `Throw away ${what}?`, text, yes: "Throw away", onYes });
}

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
