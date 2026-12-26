import type { Gig } from "../shared/types";

/** When and where a gig is; "" for what isn't known. */
export type TimePlace = Required<Pick<Gig, "start" | "location">>;

export const NO_TIME_PLACE: TimePlace = { start: "", location: "" };

export const timePlaceOf = ({ start, location }: Pick<Gig, "start" | "location">): TimePlace => ({ start: start ?? "", location: location ?? "" });

export const sameTimePlace = (a: TimePlace, b: TimePlace) => a.start === b.start && a.location === b.location;
