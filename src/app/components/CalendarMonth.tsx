import type { CSSProperties } from "react";
import { monthWeeks, timeWords, type CalendarItem } from "../calendarItems";
import { formatLongDate } from "../formatDate";
import { ItemBar } from "./CalendarBits";

/** How many gigs and events a day has room for. */
const SHOWN = 2;

/** "Friday 25 December (today)" */
export const dayName = (date: string, today: string) => `${formatLongDate(date)}${date === today ? " (today)" : ""}`;

function dayWords(date: string, today: string, items: readonly CalendarItem[]): string {
  const on = items.map((item) => [`${item.word}: ${item.title}`, timeWords(item)].filter(Boolean).join(", "));
  return [dayName(date, today), ...(on.length ? on : ["nothing on"])].join(". ");
}

/** One month as a grid of days, each a button with what is on. */
export default function CalendarMonth({ month, today, days, onDay }: {
  month: string;
  today: string;
  days: ReadonlyMap<string, CalendarItem[]>;
  onDay: (date: string) => void;
}) {
  const weeks = monthWeeks(month);
  function classOf(date: string) {
    const out = date.slice(0, 7) === month.slice(0, 7) ? "" : " out";
    return `cal-day${out}${date === today ? " today" : ""}`;
  }
  return (
    <div className="cal-month">
      <div className="cal-weekdays" aria-hidden="true">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div className="cal-weeks" style={{ "--rows": weeks.length } as CSSProperties}>
        {weeks.flat().map((date) => {
          const items = days.get(date) ?? [];
          return (
            <button
              key={date}
              type="button"
              className={classOf(date)}
              aria-label={dayWords(date, today, items)}
              aria-current={date === today ? "date" : undefined}
              onClick={() => onDay(date)}
            >
              <span className="cal-num">{Number(date.slice(8))}</span>
              {items.slice(0, SHOWN).map((item) => (
                <ItemBar key={`${item.kind}-${item.id}`} item={item} />
              ))}
              {items.length > SHOWN && <span className="cal-more">+{items.length - SHOWN} more</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
