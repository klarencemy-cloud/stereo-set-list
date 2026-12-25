import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { api, saysNotFound } from "../api";
import { byDate, calendarItems, monthStart, type CalendarItem, type EventItem } from "../calendarItems";
import { calendarPlace, type CalendarState } from "../calendarPlace";
import { monthInSight, placeOf, stickPoint } from "../calendarScroll";
import { formatMonth, todayISO } from "../formatDate";
import { changeList, useList, withoutRow } from "../listCache";
import { ChangeLink, Dot, OfflineNote } from "../components/CalendarBits";
import CalendarList from "../components/CalendarList";
import CalendarMonth from "../components/CalendarMonth";
import { DaySheet, DeleteEventSheet, EventSheet } from "../components/CalendarSheets";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, ListIcon, PlusIcon, TicketIcon } from "../components/Icons";
import { CalendarSkeleton } from "../components/Skeleton";
import { useOnline } from "../components/useOnline";
import { usePageTitle } from "../components/usePageTitle";
import { useSend } from "../components/useSend";

type Sheet = { asks: "day"; date: string } | { asks: "event" | "delete"; id: string };

export default function CalendarPage() {
  usePageTitle("Calendar");
  const navigate = useNavigate();
  const online = useOnline();
  const location = useLocation();
  // What the page that led here asked for, once.
  const [asked] = useState(() => location.state as CalendarState | null);
  const { list: gigs, error: gigsError } = useList("gigs");
  const { list: events, error: eventsError } = useList("events");
  const { list: categories, error: categoriesError } = useList("categories");
  const [status, setStatus] = useState({ text: asked?.status ?? "" });
  const [asksFor, setSheet] = useState<Sheet | null>(null);
  const sending = useSend();
  // A failure that came after the sheet it was about was closed.
  const [lateError, setLateError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  // What the first sheet was opened from: a sheet can lead to another, whose own opener is then gone.
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!asked) return;
    navigate("/calendar", { replace: true, state: null, preventScrollReset: true });
    heading.current?.focus({ preventScroll: true });
    // Only for what this page was opened with.
  }, []);

  const items = useMemo(() => (gigs && events && categories ? calendarItems(gigs, events, categories) : null), [gigs, events, categories]);
  const days = useMemo(() => byDate(items ?? []), [items]);
  const today = todayISO();

  const event = asksFor && asksFor.asks !== "day" ? items?.find((i): i is EventItem => i.kind === "event" && i.id === asksFor.id) : undefined;
  // Someone else can delete the event a sheet is about: that closes it.
  const sheet = asksFor?.asks === "day" || event ? asksFor : null;
  // For what comes back after an await: by then another sheet can be open.
  const showing = useRef(sheet);
  showing.current = sheet;
  const error = gigsError || eventsError || categoriesError || lateError;

  const wasOpen = useRef(false);
  useEffect(() => {
    if (!sheet && wasOpen.current && document.activeElement === document.body) {
      (opener.current?.isConnected ? opener.current : heading.current)?.focus({ preventScroll: true });
    }
    wasOpen.current = !!sheet;
  }, [sheet]);

  function open(next: Sheet) {
    if (!sheet) {
      opener.current = document.activeElement as HTMLElement | null;
      setLateError("");
    }
    sending.refuse("");
    setSheet(next);
  }
  const openEvent = (id: string) => open({ asks: "event", id });
  const close = () => setSheet(null);

  function remove({ id, title }: EventItem) {
    const sent = sheet;
    void sending.send({
      toDo: "delete an event",
      work: async () => {
        try {
          await api.deleteEvent(id);
        } catch (e) {
          // Someone else deleted it first: it is gone, as asked.
          if (!saysNotFound(e)) throw e;
        }
        if (showing.current === sent) {
          opener.current = null;
          close();
        }
        changeList("events", (rows) => withoutRow(rows, id));
        setStatus({ text: `Deleted "${title}".` });
      },
      late: (failure) => {
        if (showing.current === sent) return false;
        setLateError(`Could not delete "${title}". ${failure}`);
        return true;
      },
    });
  }

  return (
    <main className="page calendar-page">
      <div className="row">
        <h1 ref={heading} tabIndex={-1}>Calendar</h1>
        <ChangeLink to="/calendar/new" primary>
          <PlusIcon size={18} />
          New event
        </ChangeLink>
      </div>
      <Status said={status} />
      {!online && <OfflineNote />}
      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <CalendarSkeleton />}
      {items && categories && (
        <>
          {items.length === 0 && (
            <div className="cal-note">
              <b>Nothing planned yet</b>
              Add your first event with New event. Your gigs appear here by themselves.
            </div>
          )}
          <Views days={days} today={today} show={asked?.show} onDay={(date) => open({ asks: "day", date })} onEvent={openEvent} />
          <div className="cal-legend">
            <ul aria-label="What the colours mean">
              <li>
                <span className="cal-ticket"><TicketIcon size={14} /></span>
                Gig
              </li>
              {categories.map((c) => (
                <li key={c.id}>
                  <Dot colour={c.colour} />
                  {c.name}
                </li>
              ))}
            </ul>
            <ChangeLink to="/calendar/categories">Edit categories</ChangeLink>
          </div>
        </>
      )}
      {sheet?.asks === "day" && <DaySheet key={sheet.date} date={sheet.date} today={today} items={days.get(sheet.date) ?? []} sending={sending} onEvent={openEvent} onClose={close} />}
      {event && sheet?.asks === "event" && <EventSheet key="event" event={event} sending={sending} onDelete={() => open({ asks: "delete", id: event.id })} onClose={close} />}
      {event && sheet?.asks === "delete" && <DeleteEventSheet key="delete" event={event} sending={sending} onDelete={() => remove(event)} onClose={close} />}
    </main>
  );
}

/** What was just done, for a few seconds. It floats: the calendar can open scrolled far below its top. */
function Status({ said }: { said: { text: string } }) {
  const [text, setText] = useState("");
  useEffect(() => {
    // A little late: a screen reader only reads out what comes into a line that is already there.
    const show = setTimeout(() => setText(said.text), 50);
    const hide = setTimeout(() => setText(""), 6000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [said]);
  return <p className="cal-status" role="status">{text}</p>;
}

/** The month and the list, one at a time. Both open where they were left. */
function Views({ days, today, show, onDay, onEvent }: {
  days: ReadonlyMap<string, CalendarItem[]>;
  today: string;
  /** The date to open at, instead of where the calendar was left. */
  show?: string;
  onDay: (date: string) => void;
  onEvent: (id: string) => void;
}) {
  const thisMonth = monthStart(today);
  const [view, setView] = useState(calendarPlace.view);
  const [month, setMonth] = useState(show ? monthStart(show) : calendarPlace.month || thisMonth);
  const [showPast, setShowPast] = useState(calendarPlace.showPast || (!!show && show < today));
  const before = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Where the list was when it was switched away from.
  const listLeft = useRef<{ month: string; scrollY: number } | null>(null);

  function scrollTo(y: number) {
    window.scrollTo(0, y);
    calendarPlace.landed = window.scrollY;
  }

  useLayoutEffect(() => {
    if (!show) window.scrollTo(0, calendarPlace.scrollY);
    else scrollTo(list.current ? placeOf(show, list.current, bar.current!) : 0);
    return () => {
      calendarPlace.scrollY = window.scrollY;
    };
    // Only when the calendar opens.
  }, []);

  useEffect(() => {
    Object.assign(calendarPlace, { view, month: month === thisMonth ? "" : month, showPast });
  }, [view, month, thisMonth, showPast]);

  function switchTo(next: typeof view) {
    if (next === view) return;
    const stick = stickPoint(before.current!);
    const stuck = window.scrollY > stick;
    let at = month;
    if (list.current && days.size) {
      // Left where it opened, the list still shows the month it was opened for.
      const { landed } = calendarPlace;
      if (landed === null || Math.abs(window.scrollY - landed) > 4) at = monthInSight(list.current, bar.current!);
      listLeft.current = { month: at, scrollY: window.scrollY };
    }
    const date = at === thisMonth ? today : at;
    // At once, so the new view can be measured.
    flushSync(() => {
      setView(next);
      setMonth(at);
      if (next === "list" && date < today) setShowPast(true);
    });
    let y = 0;
    if (list.current) y = listLeft.current?.month === at ? listLeft.current.scrollY : placeOf(date, list.current, bar.current!);
    // The bar stays where the finger is.
    scrollTo(stuck ? Math.max(y, stick) : y);
  }

  function changePast(show: boolean) {
    setShowPast(show);
    calendarPlace.landed = null;
  }

  const views = [
    { is: "month", name: "Month", Icon: CalendarIcon },
    { is: "list", name: "List", Icon: ListIcon },
  ] as const;
  return (
    <>
      <div ref={before} />
      <div className="cal-tools" ref={bar}>
        <div className="cal-switch" role="group" aria-label="Show as">
          {views.map(({ is, name, Icon }) => (
            <button key={is} type="button" aria-pressed={view === is} onClick={() => switchTo(is)}>
              <Icon size={18} />
              {name}
            </button>
          ))}
        </div>
        {view === "month" && (
          <div className="cal-nav">
            <h2 aria-live="polite">{formatMonth(month)}</h2>
            <button type="button" className="btn" onClick={() => setMonth(thisMonth)}>Today</button>
            <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(monthStart(month, -1))}>
              <ChevronLeftIcon />
            </button>
            <button type="button" className="icon-btn" aria-label="Next month" onClick={() => setMonth(monthStart(month, 1))}>
              <ChevronRightIcon />
            </button>
          </div>
        )}
      </div>
      {view === "month" ? (
        <CalendarMonth month={month} today={today} days={days} onDay={onDay} />
      ) : (
        <CalendarList list={list} today={today} days={days} showPast={showPast} onShowPast={changePast} onEvent={onEvent} />
      )}
    </>
  );
}
