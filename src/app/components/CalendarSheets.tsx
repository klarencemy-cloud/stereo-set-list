import { timeWords, type CalendarItem, type EventItem } from "../calendarItems";
import { formatFullDate } from "../formatDate";
import ActionSheet from "./ActionSheet";
import BottomSheet from "./BottomSheet";
import { ChangeLink, dayName, Dot, NeedsInternet } from "./CalendarBits";
import CalendarItemRow from "./CalendarItemRow";
import { CalendarIcon, ClockIcon, ListIcon, PencilIcon, PinIcon, PlusIcon, TrashIcon } from "./Icons";
import { useOnline } from "./useOnline";
import type { Sending } from "./useSend";

export function DaySheet({ date, today, items, onEvent, onClose }: {
  date: string;
  today: string;
  items: CalendarItem[];
  onEvent: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet title={dayName(date, today)} className="calendar-sheet" onClose={onClose}>
      {items.length ? (
        <ul className="list">
          {items.map((item) => (
            <CalendarItemRow key={`${item.kind}-${item.id}`} item={item} className="list-row" more={item.kind === "gig" ? "Open gig" : undefined} onEvent={onEvent} />
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing on this day.</p>
      )}
      {date >= today && (
        <>
          <NeedsInternet />
          <ChangeLink to="/calendar/new" state={{ show: date }}>
            <PlusIcon size={18} />
            New event on this day
          </ChangeLink>
        </>
      )}
    </BottomSheet>
  );
}

export function EventSheet({ event, onDelete, onClose }: { event: EventItem; onDelete: () => void; onClose: () => void }) {
  const online = useOnline();
  return (
    <BottomSheet title={event.title} className="calendar-sheet" onClose={onClose}>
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
    </BottomSheet>
  );
}

export function DeleteEventSheet({ event, sending, onDelete, onClose }: { event: EventItem; sending: Sending; onDelete: () => void; onClose: () => void }) {
  const online = useOnline();
  return (
    <ActionSheet
      title={`Delete "${event.title}"?`}
      text={`${formatFullDate(event.date)}. This cannot be undone.`}
      sending={sending}
      action={{ label: "Delete", danger: true, waits: !online, onSend: onDelete }}
      onClose={onClose}
    >
      <NeedsInternet />
    </ActionSheet>
  );
}
