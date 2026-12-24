import { timeWords, type CalendarItem, type EventItem } from "../calendarItems";
import { formatFullDate } from "../formatDate";
import ActionSheet from "./ActionSheet";
import { ChangeLink, CHANGES_NEED_INTERNET, dayName, Dot } from "./CalendarBits";
import CalendarItemRow from "./CalendarItemRow";
import { CalendarIcon, ClockIcon, ListIcon, PencilIcon, PinIcon, PlusIcon, TrashIcon } from "./Icons";
import { useOnline } from "./useOnline";
import type { Sending } from "./useSend";

const NeedsInternet = () => (useOnline() ? null : <p className="cal-offline muted">{CHANGES_NEED_INTERNET}</p>);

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

export function EventSheet({ event, sending, onDelete, onClose }: { event: EventItem; sending: Sending; onDelete: () => void; onClose: () => void }) {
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
          <Dot colour={event.category.colour} />
          <span>{event.category.name}</span>
        </p>
        <p>
          <CalendarIcon size={22} />
          <span>{formatFullDate(event.date)}</span>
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

export function DeleteEventSheet({ event, sending, onDelete, onClose }: { event: EventItem; sending: Sending; onDelete: () => void; onClose: () => void }) {
  return (
    <ActionSheet title={`Delete "${event.title}"?`} sending={sending} action={{ label: "Delete", danger: true, onSend: onDelete }} onClose={onClose}>
      <p>{formatFullDate(event.date)}. This cannot be undone.</p>
    </ActionSheet>
  );
}
