import type { Gig } from "../shared/types";
import { PAST_DATE } from "./formatDate";
import { NO_TIME_PLACE, sameTimePlace, timePlaceOf, type TimePlace } from "./timePlace";

/** What a gig's form says when one of the two is missing. */
export const NO_NAME_OR_DATE = "Enter a name and a date.";

/** What the boxes of a gig's form hold. */
export type GigDetails = Pick<Gig, "name" | "date"> & TimePlace;

export const NO_DETAILS: GigDetails = { name: "", date: "", ...NO_TIME_PLACE };

export const detailsOf = (gig: Gig): GigDetails => ({ name: gig.name, date: gig.date, ...timePlaceOf(gig) });

export const sameDetails = (a: GigDetails, b: GigDetails) => a.name === b.name && a.date === b.date && sameTimePlace(a, b);

/** Whether each box is one that `said` is about, until it is put right. `from`: the first day that the gig can be on. */
export const wrongBoxes = (said: string, { name, date }: GigDetails, from = "") => ({
  name: said === NO_NAME_OR_DATE && !name.trim(),
  date: (said === NO_NAME_OR_DATE && !date) || (said === PAST_DATE && date < from),
});

/** What to say about these details instead of saving them; "" when they can be saved. */
export function wrongDetails(details: GigDetails, from?: string): string {
  const isWrong = (said: string) => Object.values(wrongBoxes(said, details, from)).includes(true);
  return [NO_NAME_OR_DATE, PAST_DATE].find(isWrong) ?? "";
}
