import { Link } from "react-router-dom";
import type { CalendarItem } from "../calendarItems";
import { FROM_CALENDAR } from "../calendarPlace";
import { coloursOf, ItemFace } from "./CalendarBits";
import { ChevronRightIcon } from "./Icons";

/** One gig, which opens its page, or one event, which opens its details. */
export default function CalendarItemRow({ item, more, className = "cal-item", onEvent }: {
  item: CalendarItem;
  more?: string;
  className?: string;
  onEvent: (id: string) => void;
}) {
  const looks = { className, ...coloursOf(item) };
  const face = (
    <>
      <ItemFace item={item} more={more} />
      <ChevronRightIcon size={20} />
    </>
  );
  return (
    <li>
      {item.kind === "gig" ? (
        <Link {...looks} to={`/gigs/${item.id}`} state={FROM_CALENDAR}>
          {face}
        </Link>
      ) : (
        <button type="button" {...looks} onClick={() => onEvent(item.id)}>
          {face}
        </button>
      )}
    </li>
  );
}
