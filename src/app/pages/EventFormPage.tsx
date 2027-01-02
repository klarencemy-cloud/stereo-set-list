import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { categoryNameProblem, categoryOf, isDate, MAX_MORE_WEEKS, weeklyDates, weeklyDatesProblem, type CalendarEvent, type Category } from "../../shared/calendar";
import { LIMITS } from "../../shared/types";
import { api, conflictOf, messageOf, saysNotFound } from "../api";
import { isNextDay } from "../calendarItems";
import type { CalendarState } from "../calendarPlace";
import { changesOf, endProblem, firstEnd, formOf, inputOf, lastDate, newForm, withStart, type EventForm } from "../eventForm";
import { formatDateNear, formatDayMonth, formatShortDate, PAST_DATE, todayISO } from "../formatDate";
import { changeList, loadFresh, peekList, useList, withRow, withRowIfThere } from "../listCache";
import { failureOf } from "../noSignal";
import { colourAs, freeColour } from "../components/CalendarBits";
import CategoryFields from "../components/CategoryFields";
import CategoryMenu from "../components/CategoryMenu";
import FieldError from "../components/FieldError";
import { CloseIcon, ListIcon, PinIcon } from "../components/Icons";
import SaveBar from "../components/SaveBar";
import SaveNotice from "../components/SaveNotice";
import { useLastSaid } from "../components/useLastSaid";
import { EventFormSkeleton } from "../components/Skeleton";
import { TimePicker } from "../components/TimePicker";
import { useFocusOnceGone } from "../components/useFocusOnceGone";
import { useHere } from "../components/useHere";
import { usePageTitle } from "../components/usePageTitle";
import { useSend } from "../components/useSend";
import { useQuestion } from "../components/useQuestion";
import { useUnsavedChanges } from "../components/useUnsavedChanges";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

/** What is still wrong with one of the boxes. */
type Problem = "title" | "date" | "end" | "weeks" | "newCategory";

const DELETED = "This event was deleted.";

/** One form for each event: an answer about the event before never lands on the next one's. */
export default function EventFormPage() {
  const { id } = useParams();
  return <EventFormFor key={id} id={id} />;
}

function EventFormFor({ id }: {
  /** Undefined adds one. */
  id: string | undefined;
}) {
  const title = id ? "Edit event" : "New event";
  usePageTitle(title);
  const navigate = useNavigate();
  const asked = (useLocation().state as CalendarState | null)?.show;
  // Looked at again when saving: the form can stay open past midnight.
  const [today, setToday] = useState(todayISO);
  const { list: categories, error: categoriesError, reload: reloadCategories } = useList("categories");
  const [form, setForm] = useState<EventForm | null>(() => (id ? null : newForm(asked && asked >= today ? asked : today)));
  const [start, setStart] = useState(form);
  const [loaded, setLoaded] = useState<CalendarEvent | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sending = useSend();
  // A bandmate saved the event first: `theirs` is what is stored now, loaded into the form on Reload.
  const [conflict, setConflict] = useState<{ message: string; theirs: CalendarEvent } | null>(null);
  const [titleMissing, setTitleMissing] = useState(false);
  const [wheel, setWheel] = useState<"start" | "end" | null>(null);
  // The name of the category being added; null while none is.
  const [newName, setNewName] = useState<string | null>(null);
  const [newProblem, setNewProblem] = useState("");

  const here = useHere();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  const categoryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), []);

  function show(event: CalendarEvent) {
    const boxes = formOf(event);
    setLoaded(event);
    setForm(boxes);
    setStart(boxes);
  }

  useEffect(() => {
    if (!id) return;
    let alive = true;
    // Not saved copies: Save compares against the event and sends its version.
    Promise.all([loadFresh("events"), loadFresh("categories")]).then(
      ([events]) => {
        if (!alive) return;
        const event = events.find((e) => e.id === id);
        if (event) show(event);
        else setLoadError(DELETED);
      },
      (e) => alive && setLoadError(failureOf(e, "change an event")),
    );
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  const dirty = !!newName?.trim() || JSON.stringify(form) !== JSON.stringify(start);
  const question = useQuestion();
  const { leaveSaved } = useUnsavedChanges(dirty, question.ask);

  const toCalendar = (state: CalendarState) => ["/calendar", { state, replace: true }] as const;

  function goBack(state: CalendarState) {
    navigate(...toCalendar(state));
  }

  // Said once the answer is in whole: the conflict comes a render before the count that a new notice goes by.
  const said = useLastSaid({ error: conflict?.message ?? sending.error, conflict, times: sending.times }, sending.busy);
  const heading = <h1 ref={headingRef} tabIndex={-1}>{title}</h1>;
  const missing = loadError || (categories ? "" : categoriesError);
  const hasForm = !!form && !!categories && !missing;
  useFocusOnceGone(!hasForm, headingRef);
  if (!hasForm) {
    // As the calendar last had it: too old to change, but enough to know its shape.
    const known = peekList("events")?.find((e) => e.id === id);
    return (
      <main className="page event-page">
        <div className="save-head">
          <button type="button" className="icon-btn" aria-label="Close without saving" onClick={() => goBack({})}>
            <CloseIcon />
          </button>
          {heading}
        </div>
        <OfflineNote loaded={false} />
        {!missing && <EventFormSkeleton allDay={!!known && formOf(known).allDay} />}
        {missing && (
          <Note
            kind="bad"
            action={
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setLoadError("");
                  setAttempt(attempt + 1);
                  if (!categories) void reloadCategories();
                }}
              >
                Try again
              </button>
            }
          >
            {missing}
          </Note>
        )}
      </main>
    );
  }

  const change = (boxes: Partial<EventForm>) => setForm((now) => now && { ...now, ...boxes });
  const category = categoryOf(form, categories);
  const isPast = (date: string, now: string) => !id && date < now;
  const inPast = isPast(form.date, today);
  const wrongEnd = endProblem(form);
  const dates = weeklyDates(form.date, form.weeks);
  const weeksProblem = weeklyDatesProblem(dates);
  const nextDay = !wrongEnd && isNextDay(form.start, form.end);

  function firstProblem(boxes: EventForm, now: string): Problem | null {
    if (newName !== null) return "newCategory";
    if (!boxes.title.trim()) return "title";
    if (isPast(boxes.date, now)) return "date";
    if (wrongEnd) return "end";
    return weeksProblem ? "weeks" : null;
  }

  function save(boxes: EventForm) {
    if (sending.busy) return;
    const now = todayISO();
    setToday(now);
    const problem = firstProblem(boxes, now);
    if (problem) {
      if (problem === "title") setTitleMissing(true);
      if (problem === "newCategory") setNewProblem("Add this category or cancel it first.");
      page.current?.querySelector<HTMLElement>(`[data-box="${problem}"] :is(input, button, select)`)?.focus();
      return;
    }
    setConflict(null);
    void sending.send({
      toDo: "save an event",
      work: async () => {
        const status = await store(boxes);
        if (!here.current) return;
        leaveSaved(...toCalendar({ show: boxes.date, status }));
        return "leaving";
      },
      explain,
    });
  }

  function explain(e: unknown): string | null | undefined {
    if (!here.current) return null;
    // Its category may have been deleted meanwhile.
    void reloadCategories();
    window.scrollTo(0, 0);
    const theirs = conflictOf<CalendarEvent>(e);
    if (!theirs) return loaded && saysNotFound(e) ? DELETED : undefined;
    setConflict({ message: messageOf(e, ""), theirs });
    return null;
  }

  /** Resolves what to say about it. */
  async function store(boxes: EventForm): Promise<string | undefined> {
    // Left alone, it stays the event's own, even one that is unknown and shows as another.
    const categoryId = loaded && boxes.categoryId === loaded.categoryId ? loaded.categoryId : category.id;
    const input = inputOf(boxes, categoryId);
    if (loaded) {
      const changes = changesOf(input, loaded);
      if (Object.keys(changes).length === 0) return undefined;
      const saved = await api.updateEvent(loaded.id, changes, loaded.updatedAt);
      changeList("events", (events) => withRowIfThere(events, saved));
      return "Saved.";
    }
    const made = await api.createEvents({ ...input, weeks: boxes.weeks });
    // The calendar can be open by now, with a list that has them already.
    changeList("events", (events) => made.reduce(withRow, events));
    return boxes.weeks
      ? `Added ${made.length} events, up to ${formatDayMonth(lastDate(boxes))}.`
      : `Added on ${formatShortDate(boxes.date)}.`;
  }

  function takeTheirs(theirs: CalendarEvent) {
    show(theirs);
    setConflict(null);
    sending.refuse("");
    setTitleMissing(false);
    setWheel(null);
    headingRef.current?.focus({ preventScroll: true });
  }

  function changeNewName(name: string | null) {
    setNewName(name);
    setNewProblem("");
  }

  function closeNew() {
    changeNewName(null);
    categoryButton.current?.focus();
  }

  return (
    <main className="page event-page" ref={page}>
      <SaveBar
        heading={heading}
        cancel={{ onPress: () => goBack({}), label: "Cancel without saving" }}
        save={{ onPress: () => save(form), disabled: sending.busy, text: "Save event" }}
        big
      />
      <OfflineNote loaded={false} />
      {/* A new one each time, or a screen reader wouldn't say the same words again. */}
      <SaveNotice
        key={said.times}
        error={said.error}
        conflict={said.conflict}
        busy={sending.busy}
        onReload={() => said.conflict && takeTheirs(said.conflict.theirs)}
      />
      <div className="event-main">
        <div className="card event-card event-details" {...colourAs(category.colour)}>
          <div className="field" data-box="title">
            <label htmlFor="event-title">Title</label>
            <input
              id="event-title"
              className="input event-title"
              aria-required="true"
              aria-invalid={titleMissing}
              aria-describedby={titleMissing ? "event-title-problem" : undefined}
              maxLength={LIMITS.eventTitle}
              autoComplete="off"
              value={form.title}
              onChange={(e) => {
                change({ title: e.target.value });
                setTitleMissing(false);
              }}
            />
            {titleMissing && <FieldError id="event-title-problem">Enter a title.</FieldError>}
          </div>
          <CategoryMenu
            categories={categories}
            chosen={category}
            button={categoryButton}
            onChoose={(categoryId) => {
              change({ categoryId });
              changeNewName(null);
            }}
            onAdd={() => changeNewName("")}
          />
          {newName !== null && (
            <NewCategory
              categories={categories}
              name={newName}
              problem={newProblem}
              onName={changeNewName}
              onAdded={(made, stillOpen) => {
                changeList("categories", (rows) => withRow(rows, made));
                if (!stillOpen) return;
                change({ categoryId: made.id });
                closeNew();
              }}
              onCancel={closeNew}
            />
          )}
        </div>
        <div className="card event-card event-when">
          <div className="event-row" data-box="date">
            <span aria-hidden="true">Date</span>
            <span className="event-pill">
              <span aria-hidden="true">{formatDateNear(form.date, today)}</span>
              {/* Not controlled: a date half typed has no value, and would be put back at every key. */}
              <input
                key={loaded?.updatedAt}
                type="date"
                aria-label="Date"
                aria-invalid={inPast}
                aria-describedby={inPast ? "event-date-problem" : undefined}
                min={id ? undefined : today}
                defaultValue={form.date}
                onClick={(e) => {
                  try {
                    e.currentTarget.showPicker();
                  } catch {
                    // Typing the date still works.
                  }
                }}
                onChange={(e) => isDate(e.target.value) && change({ date: e.target.value })}
                onBlur={(e) => {
                  e.target.value = form.date;
                }}
              />
            </span>
          </div>
          {inPast && <FieldError id="event-date-problem">{PAST_DATE}</FieldError>}
          <div className="event-row">
            <label className="event-switch">
              All day
              <input
                type="checkbox"
                role="switch"
                checked={form.allDay}
                onChange={(e) => {
                  change({ allDay: e.target.checked });
                  setWheel(null);
                }}
              />
              <span className="switch-face" />
            </label>
          </div>
          {!form.allDay && (
            <>
              <TimePicker
                sheet
                label="Starts"
                value={form.start}
                onChange={(time) => setForm((now) => now && withStart(now, time))}
                first={form.start}
                open={wheel === "start"}
                onOpen={(open) => setWheel(open ? "start" : null)}
                buttonClass="event-pill"
                row={(button) => (
                  <div className="event-row">
                    <span aria-hidden="true">Starts</span>
                    {button}
                  </div>
                )}
              />
              <TimePicker
                sheet
                label="Ends"
                value={form.end}
                onChange={(end) => change({ end })}
                first={firstEnd(form)}
                hint={wrongEnd || (nextDay ? "the next day" : "")}
                invalid={!!wrongEnd}
                none="No end"
                unset="No end"
                describedBy={wrongEnd ? "event-end-problem" : "event-end-note"}
                open={wheel === "end"}
                onOpen={(open) => setWheel(open ? "end" : null)}
                buttonClass="event-pill"
                row={(button) => (
                  <div className="event-row" data-box="end">
                    <span aria-hidden="true">Ends</span>
                    <span className="event-end">
                      <span className="muted" id="event-end-note">{nextDay && "the next day"}</span>
                      {button}
                    </span>
                  </div>
                )}
              />
              {wrongEnd && <FieldError id="event-end-problem">{wrongEnd}</FieldError>}
            </>
          )}
          {!id && (
            <>
              <div className="event-row" data-box="weeks">
                <label htmlFor="event-weeks">Also add for the next</label>
                <select
                  id="event-weeks"
                  className="event-pill"
                  aria-invalid={!!weeksProblem}
                  aria-describedby={weeksProblem ? "event-weeks-problem" : undefined}
                  value={form.weeks}
                  onChange={(e) => change({ weeks: Number(e.target.value) })}
                >
                  {Array.from({ length: MAX_MORE_WEEKS + 1 }, (_, n) => (
                    <option key={n} value={n}>{n === 0 ? "None" : n === 1 ? "1 week" : `${n} weeks`}</option>
                  ))}
                </select>
              </div>
              {weeksProblem ? (
                <FieldError id="event-weeks-problem">{weeksProblem}</FieldError>
              ) : (
                <p className="event-makes muted" aria-live="polite">
                  {form.weeks ? `Makes ${form.weeks + 1} separate events, up to ${formatDayMonth(dates[form.weeks])}.` : "Makes 1 event."}
                </p>
              )}
            </>
          )}
        </div>
        <div className="card event-card event-info">
          <label className="field" htmlFor="event-location">
            Location
            <span className="event-place">
              <PinIcon size={20} />
              <input
                id="event-location"
                className="input"
                placeholder="Where it is"
                maxLength={LIMITS.location}
                autoComplete="off"
                value={form.location}
                onChange={(e) => change({ location: e.target.value })}
              />
            </span>
          </label>
          <label className="field" htmlFor="event-notes">
            Notes
            <span className="event-place">
              <ListIcon size={20} />
              <textarea
                id="event-notes"
                className="input"
                placeholder="Anything the band should know"
                maxLength={LIMITS.eventNotes}
                value={form.notes}
                onChange={(e) => change({ notes: e.target.value })}
              />
            </span>
          </label>
        </div>
      </div>
      {question.sheet}
    </main>
  );
}

/** Adds a category without leaving the event. */
function NewCategory({ categories, name, problem, onName, onAdded, onCancel }: {
  categories: Category[];
  name: string;
  problem: string;
  onName: (name: string) => void;
  /** `stillOpen` is false when this was cancelled while the category was on its way. */
  onAdded: (made: Category, stillOpen: boolean) => void;
  onCancel: () => void;
}) {
  const [colour, setColour] = useState(() => freeColour(categories));
  const { busy, error, refuse, send } = useSend();
  const here = useHere();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  const wrong = problem || error;

  function add() {
    const input = { name: name.trim(), colour };
    const refused = categoryNameProblem(input.name, categories);
    if (refused) {
      refuse(refused);
      box.current?.focus();
      return;
    }
    void send({ toDo: "add a category", work: async () => onAdded(await api.createCategory(input), here.current) });
  }

  return (
    <div className="new-category" data-box="newCategory">
      <CategoryFields
        named
        label="Name of the new category"
        box={box}
        value={{ name, colour }}
        onChange={(next) => {
          onName(next.name);
          setColour(next.colour);
          refuse("");
        }}
        describedBy={wrong ? "new-category-problem" : undefined}
        onEnter={add}
      />
      {wrong && <FieldError id="new-category-problem">{wrong}</FieldError>}
      <div className="new-category-buttons">
        <button type="button" className="btn" disabled={busy} onClick={add}>Add category</button>
        <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
