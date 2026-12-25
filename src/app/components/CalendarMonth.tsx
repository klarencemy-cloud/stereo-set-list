import type { CSSProperties } from "react";
import { categoryWord, monthStart, monthWeeks, timeWords, type CalendarItem } from "../calendarItems";
import { WEEK_FROM_MONDAY } from "../formatDate";
import { dayName, ItemBar } from "./CalendarBits";

/** How many gigs and events a day has room for. */
const SHOWN = 2;

function dayWords(date: string, today: string, items: readonly CalendarItem[]): string {
  const on = items.map((item) => [`${categoryWord(item)}: ${item.title}`, timeWords(item)].filter(Boolean).join(", "));
  return [dayName(date, today), ...(on.length ? on : ["nothing on"])].join(". ");
}

/** One month as a grid of days, each a button with what is on. */
export default function CalendarMonth({ month, today, days, onDay }: {
  /** Its first day. */
  month: string;
  today: string;
  days: ReadonlyMap<string, CalendarItem[]>;
  onDay: (date: string) => void;
}) {
  const weeks = monthWeeks(month);
  function classOf(date: string) {
    const out = monthStart(date) === month ? "" : " out";
    return `cal-day${out}${date === today ? " today" : ""}`;
  }
  return (
    <div className="cal-month">
      <div className="cal-weekdays" aria-hidden="true">
        {WEEK_FROM_MONDAY.map((name) => (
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
