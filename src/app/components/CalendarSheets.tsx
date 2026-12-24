import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { timeWords, type CalendarItem } from "../calendarItems";
import type { CalendarState } from "../calendarPlace";
import { formatLongDate } from "../formatDate";
import ActionSheet from "./ActionSheet";
import { Dot } from "./CalendarBits";
import CalendarItemRow from "./CalendarItemRow";
import { dayName } from "./CalendarMonth";
import { CalendarIcon, ClockIcon, ListIcon, PencilIcon, PinIcon, PlusIcon, TrashIcon } from "./Icons";
import { useOnline } from "./useOnline";
import type { Sending } from "./useSend";

/** A link to where something of the calendar is changed: a button that can't be pressed while there is no internet. */
export function ChangeLink({ to, state, primary, children }: { to: string; state?: CalendarState; primary?: boolean; children: ReactNode }) {
  const looks = primary ? "btn primary" : "btn";
  return useOnline() ? (
    <Link className={looks} to={to} state={state}>
      {children}
    </Link>
  ) : (
    <button type="button" className={looks} disabled>
      {children}
    </button>
  );
}

const NeedsInternet = () => (useOnline() ? null : <p className="cal-offline muted">Changes need internet.</p>);

export function DaySheet({ date, today, items, sending, onEvent, onClose }: {
  date: string;
  today: string;
  items: CalendarItem[];
  sending: Sending;
  onEvent: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <ActionSheet
      title={dayName(date, today)}
      sending={sending}
      more={
        date >= today && (
          <>
            <NeedsInternet />
            <ChangeLink to="/calendar/new" state={{ show: date }}>
              <PlusIcon size={18} />
              New event on this day
            </ChangeLink>
          </>
        )
      }
      onClose={onClose}
      close="Close"
    >
      {items.length ? (
        <ul className="gig-rows">
          {items.map((item) => (
            <CalendarItemRow key={`${item.kind}-${item.id}`} item={item} more={item.kind === "gig" ? "Open gig" : undefined} onEvent={onEvent} />
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing on this day.</p>
      )}
    </ActionSheet>
  );
}

export function EventSheet({ event, sending, onDelete, onClose }: { event: CalendarItem; sending: Sending; onDelete: () => void; onClose: () => void }) {
  const online = useOnline();
  return (
    <ActionSheet
      title={event.title}
      sending={sending}
      more={
        <>
          <NeedsInternet />
          <div className="cal-buttons">
            <ChangeLink to={`/calendar/events/${event.id}`}>
              <PencilIcon size={18} />
              Edit
            </ChangeLink>
            <button type="button" className="btn danger" disabled={!online} onClick={onDelete}>
              <TrashIcon size={18} />
              Delete
            </button>
          </div>
        </>
      }
      onClose={onClose}
      close="Close"
    >
      <div className="cal-facts">
        <p>
          {event.colour && <Dot colour={event.colour} />}
          <span>{event.word}</span>
        </p>
        <p>
          <CalendarIcon size={22} />
          <span>{formatLongDate(event.date)} {event.date.slice(0, 4)}</span>
        </p>
        <p>
          <ClockIcon size={22} />
          <span>{timeWords(event)}</span>
        </p>
        {event.location && (
          <p>
            <PinIcon size={22} />
            <span>{event.location}</span>
          </p>
        )}
        {event.notes && (
          <p>
            <ListIcon size={22} />
            <span className="cal-notes">{event.notes}</span>
          </p>
        )}
      </div>
    </ActionSheet>
  );
}

export function DeleteEventSheet({ event, sending, onDelete, onClose }: { event: CalendarItem; sending: Sending; onDelete: () => void; onClose: () => void }) {
  return (
    <ActionSheet title={`Delete "${event.title}"?`} sending={sending} action={{ label: "Delete", danger: true, onSend: onDelete }} onClose={onClose}>
      <p>{formatLongDate(event.date)}. This can't be undone.</p>
    </ActionSheet>
  );
}
