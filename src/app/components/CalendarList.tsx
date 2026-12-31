import type { RefObject } from "react";
import { monthStart, type CalendarItem } from "../calendarItems";
import { formatMonth, shortParts } from "../formatDate";
import { dayName } from "./CalendarBits";
import CalendarItemRow from "./CalendarItemRow";

/** Every day with something on, and today, under the name of its month. */
export default function CalendarList({ list, today, days, showPast, onShowPast, onEvent }: {
  /** Holds the months, each `[data-month]` with its days `[data-date]` (calendarScroll.ts). */
  list: RefObject<HTMLDivElement>;
  today: string;
  days: ReadonlyMap<string, CalendarItem[]>;
  showPast: boolean;
  onShowPast: (show: boolean) => void;
  onEvent: (id: string) => void;
}) {
  const all = days.size ? [...new Set([today, ...days.keys()])].sort() : [];
  const shown = all.filter((date) => showPast || date >= today);
  const months = [...new Set(shown.map((date) => monthStart(date)))];
  return (
    <div className="cal-list">
      {all.some((date) => date < today) && (
        <button type="button" className="btn show-past" aria-expanded={showPast} aria-controls="cal-months" onClick={() => onShowPast(!showPast)}>
          {showPast ? "Hide past" : "Show past"}
        </button>
      )}
      <div id="cal-months" className="cal-months" ref={list}>
        {months.map((month) => (
          <section key={month} data-month={month}>
            <h2>{formatMonth(month)}</h2>
            <div className="list">
              {shown
                .filter((date) => monthStart(date) === month)
                .map((date) => (
                  <ListDay key={date} date={date} today={today} items={days.get(date) ?? []} onEvent={onEvent} />
                ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function ListDay({ date, today, items, onEvent }: { date: string; today: string; items: CalendarItem[]; onEvent: (id: string) => void }) {
  const { weekday, day, month } = shortParts(date);
  return (
    <div className={date === today ? "cal-list-day today" : "cal-list-day"} data-date={date}>
      <h3 className="sr-only">{dayName(date, today)}</h3>
      <span className="cal-when" aria-hidden="true">
        {weekday}
        <b>{day}</b>
        {month}
      </span>
      <div className="cal-list-items">
        {date === today && <p className="cal-today" aria-hidden="true">Today</p>}
        {items.length ? (
          <ul className="cal-items">
            {items.map((item) => (
              <CalendarItemRow key={`${item.kind}-${item.id}`} item={item} onEvent={onEvent} />
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing on today</p>
        )}
      </div>
    </div>
  );
}
