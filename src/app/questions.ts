import type { Ask } from "./components/useQuestion";

/** Asks before something stored is deleted. */
export function askToDelete(ask: Ask, { name, text, yes, onYes }: { name: string; text: string; yes: string; onYes: () => void }): void {
  ask({ kind: "delete", title: `Delete "${name}"?`, text, yes, onYes });
}

/**
 * Saves something the user chose in place of the value on show. A save only counts as a conflict when the page hasn't got
 * the bandmate's version yet; once theirs shows, it would be replaced without a word. So a choice that waits (a photo to
 * try again, a tempo) keeps the value it was made over, and this asks first when that has changed since.
 */
export function askToReplace<T>(ask: Ask, { what, yes, madeOver, onShow, onYes }: {
  what: string;
  yes: string;
  madeOver: T;
  onShow: T;
  onYes: () => void;
}): void {
  if (JSON.stringify(madeOver) === JSON.stringify(onShow)) onYes();
  else ask({ kind: "replace", title: `${what} has changed since you chose yours. Replace it?`, yes, onYes });
}
