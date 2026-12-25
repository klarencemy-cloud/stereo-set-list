import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cantDeleteCategory, categoryNameProblem, categoryOf, FIRST_START, type Category, type CategoryInput } from "../../shared/calendar";
import { api, conflictOf, messageOf, saysNotFound } from "../api";
import type { ItemLooks } from "../calendarItems";
import ActionSheet from "../components/ActionSheet";
import { colourAs, Dot, freeColour, ItemBar, ItemFace, NeedsInternet, OfflineNote } from "../components/CalendarBits";
import CategoryFields from "../components/CategoryFields";
import ConflictNotice from "../components/ConflictNotice";
import { ChevronLeftIcon, PencilIcon, PlusIcon } from "../components/Icons";
import Outcome from "../components/Outcome";
import { CategoriesSkeleton } from "../components/Skeleton";
import { useHere } from "../components/useHere";
import { useOnline } from "../components/useOnline";
import { usePageTitle } from "../components/usePageTitle";
import { useSend, type Sending } from "../components/useSend";
import { changeList, useList, withRow, withoutRow } from "../listCache";

type Sheet = { asks: "add" } | { asks: "edit" | "delete"; category: Category };

const eventsText = (n: number) => (n === 1 ? "1 event" : `${n} events`);
const DELETED = "Someone else deleted this category.";

export default function CategoriesPage() {
  usePageTitle("Categories");
  const online = useOnline();
  const { list: categories, error: categoriesError, reload } = useList("categories");
  const { list: events, error: eventsError, reload: reloadEvents } = useList("events");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // For what comes back after an await: by then another sheet can be open.
  const showing = useRef(sheet);
  showing.current = sheet;
  const sending = useSend();
  // A failure that came after the sheet it was about was closed.
  const [lateError, setLateError] = useState("");
  const rows = useRef<HTMLUListElement>(null);
  // The row to go to once the sheet is closed: the one the change was about.
  const goTo = useRef("");

  useEffect(() => {
    if (sheet || !goTo.current) return;
    rows.current?.querySelector<HTMLElement>(`[data-id="${goTo.current}"]`)?.focus({ preventScroll: true });
    goTo.current = "";
  }, [sheet, categories]);

  function open(next: Sheet) {
    if (!sheet) setLateError("");
    sending.refuse("");
    setSheet(next);
  }
  /** Closes the sheet that did it, if it is still the one that shows, and goes to the row it was about. */
  function done(sent: Sheet, rowId: string) {
    if (showing.current !== sent) return;
    goTo.current = rowId;
    setSheet(null);
  }
  /** Someone else changed something first: what is on the page is out of date. */
  const lookAgain = () => void Promise.all([reload(), reloadEvents()]);

  const usedBy = (id: string) => (events ?? []).filter((e) => categoryOf(e, categories ?? []).id === id).length;
  const error = categoriesError || eventsError;

  return (
    <main className="page categories-page">
      <div className="page-bar">
        <Link className="back-link" to="/calendar">
          <ChevronLeftIcon />
          Calendar
        </Link>
      </div>
      <div className="row category-head">
        <h1>Categories</h1>
        <button type="button" className="btn primary" disabled={!online || !categories} onClick={() => open({ asks: "add" })}>
          <PlusIcon size={18} />
          Add a category
        </button>
      </div>
      <p className="muted">Every event has a category. Any member can change them. Gigs don't need one.</p>
      {!online && <OfflineNote />}
      <Outcome sending={{ said: sending.said, error: lateError }} />
      {error && <p className="error" role="alert">{error}</p>}
      {!(categories && events) && !error && <CategoriesSkeleton />}
      {categories && events && (
        <ul className="category-rows" ref={rows}>
          {categories.map((c) => (
            <li key={c.id}>
              <button type="button" className="category-row" data-id={c.id} disabled={!online} onClick={() => open({ asks: "edit", category: c })}>
                <Dot colour={c.colour} />
                <span className="category-name">
                  <b>{c.name}</b>
                  <small>{usedBy(c.id) ? eventsText(usedBy(c.id)) : "Not used yet"}</small>
                </span>
                <span className="sr-only">Edit</span>
                <PencilIcon size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {categories && (sheet?.asks === "add" || sheet?.asks === "edit") && (
        <EditSheet
          category={sheet.asks === "edit" ? sheet.category : null}
          categories={categories}
          sending={sending}
          onSaved={(saved) => {
            changeList("categories", (all) => withRow(all, saved));
            done(sheet, saved.id);
          }}
          onLate={setLateError}
          onOutdated={lookAgain}
          onDelete={(category) => open({ asks: "delete", category })}
          onClose={() => setSheet(null)}
        />
      )}
      {categories && sheet?.asks === "delete" && (
        <DeleteSheet
          category={sheet.category}
          others={categories.filter((c) => c.id !== sheet.category.id)}
          used={usedBy(sheet.category.id)}
          sending={sending}
          onDeleted={(movedTo) => {
            const { id } = sheet.category;
            changeList("categories", (all) => withoutRow(all, id));
            if (movedTo) changeList("events", (all) => all.map((e) => (categoryOf(e, categories).id === id ? { ...e, categoryId: movedTo } : e)));
            void reloadEvents();
            done(sheet, movedTo || categories.find((c) => c.id !== id)!.id);
          }}
          onLate={setLateError}
          onOutdated={lookAgain}
          onClose={() => setSheet(null)}
        />
      )}
    </main>
  );
}

/** What a saved change did, in words; undefined when it changed nothing. */
function changeText(before: Category | null, { name, colour }: CategoryInput): string | undefined {
  if (!before) return `Added ${name}.`;
  if (before.name !== name) return `${before.name} is now called ${name}.`;
  return before.colour === colour ? undefined : `${name} is now ${colour}.`;
}

function EditSheet({ category, categories, sending, onSaved, onLate, onOutdated, onDelete, onClose }: {
  /** null adds one. */
  category: Category | null;
  categories: Category[];
  sending: Sending;
  onSaved: (saved: Category) => void;
  /** Given a failure that came after this was closed. */
  onLate: (failure: string) => void;
  onOutdated: () => void;
  onDelete: (category: Category) => void;
  onClose: () => void;
}) {
  const [base, setBase] = useState(category);
  const [fields, setFields] = useState<CategoryInput>({ name: category?.name ?? "", colour: category?.colour ?? freeColour(categories) });
  const [conflict, setConflict] = useState<{ message: string; theirs: Category } | null>(null);
  const here = useHere();
  const online = useOnline();
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!category) box.current?.focus();
  }, [category]);

  function save() {
    const input = { ...fields, name: fields.name.trim() };
    const problem = categoryNameProblem(input.name, categories, base?.id);
    if (problem) {
      sending.refuse(problem);
      box.current?.focus();
      return;
    }
    const says = changeText(base, input);
    if (base && !says) return onClose();
    setConflict(null);
    void sending.send({
      toDo: base ? "change a category" : "add a category",
      work: async () => onSaved(await (base ? api.updateCategory(base.id, input, base.updatedAt) : api.createCategory(input))),
      says,
      explain: (e) => {
        const theirs = conflictOf<Category>(e);
        if (theirs) {
          const message = messageOf(e, "");
          if (!here.current) {
            onOutdated();
            return message;
          }
          setConflict({ message, theirs });
          return null;
        }
        if (!saysNotFound(e)) return undefined;
        onOutdated();
        return DELETED;
      },
      late: (failure) => {
        if (here.current) return false;
        onLate(`${base ? `Could not change ${base.name}` : `Could not add ${input.name}`}. ${failure}`);
        return true;
      },
    });
  }

  function takeTheirs(theirs: Category) {
    setBase(theirs);
    setFields({ name: theirs.name, colour: theirs.colour });
    setConflict(null);
    onOutdated();
  }

  const title = fields.name.trim() || "Name";
  const looks: ItemLooks = { kind: "event", title, start: FIRST_START, end: "", location: "", category: { ...fields, name: title } };
  const only = cantDeleteCategory(categories);
  return (
    <ActionSheet
      title={base ? "Edit category" : "Add a category"}
      sending={sending}
      action={{ label: base ? "Save" : "Add category", waits: !online, onSend: save }}
      more={
        base &&
        (only ? (
          <p className="muted">{only} Every event needs one. Add another first.</p>
        ) : (
          <button type="button" className="btn danger" disabled={sending.busy || !online} onClick={() => onDelete(base)}>
            Delete category
          </button>
        ))
      }
      onClose={onClose}
    >
      {conflict && <ConflictNotice message={conflict.message} onReload={() => takeTheirs(conflict.theirs)} />}
      <CategoryFields
        label="Name"
        box={box}
        value={fields}
        onChange={(next) => {
          setFields(next);
          sending.refuse("");
        }}
        named
      />
      <p className="category-looks">How its events look</p>
      <div className="category-preview" aria-hidden="true">
        <ItemBar item={looks} />
        <span className="cal-item" {...colourAs(fields.colour)}>
          <ItemFace item={looks} />
        </span>
      </div>
      <NeedsInternet />
    </ActionSheet>
  );
}

function DeleteSheet({ category, others, used, sending, onDeleted, onLate, onOutdated, onClose }: {
  category: Category;
  others: Category[];
  /** How many events use it. */
  used: number;
  sending: Sending;
  /** Given the category its events went to; "" when it had none. */
  onDeleted: (movedTo: string) => void;
  /** Given a failure that came after this was closed. */
  onLate: (failure: string) => void;
  onOutdated: () => void;
  onClose: () => void;
}) {
  const [moveTo, setMoveTo] = useState("");
  const group = useId();
  const here = useHere();
  const online = useOnline();
  const target = others.find((c) => c.id === moveTo);
  const [events, them] = used === 1 ? ["event", "it"] : ["events", "them"];

  function remove() {
    if (used && !target) return sending.refuse("Choose a category first.");
    void sending.send({
      toDo: "delete a category",
      work: async () => {
        await api.deleteCategory(category.id, used ? moveTo : undefined);
        onDeleted(used ? moveTo : "");
      },
      says: `Deleted ${category.name}.${used && target ? ` ${eventsText(used)} moved to ${target.name}.` : ""}`,
      explain: (e) => {
        onOutdated();
        return saysNotFound(e) ? DELETED : undefined;
      },
      late: (failure) => {
        if (here.current) return false;
        onLate(`Could not delete ${category.name}. ${failure}`);
        return true;
      },
    });
  }

  return (
    <ActionSheet
      title={`Delete ${category.name}?`}
      sending={sending}
      action={{ label: used ? `Move ${events} and delete` : "Delete category", danger: true, waits: !online, onSend: remove }}
      onClose={onClose}
    >
      {used ? (
        <>
          <p>
            {eventsText(used)} {used === 1 ? "uses" : "use"} {category.name}. Choose another category for {them}. No event is deleted.
          </p>
          <div role="radiogroup" aria-label={`Move ${them} to`}>
            <p className="category-looks" aria-hidden="true">Move {them} to</p>
            {others.map((c) => (
              <label key={c.id} className="choice">
                <Dot colour={c.colour} />
                <span className="choice-text">{c.name}</span>
                <input
                  type="radio"
                  name={group}
                  checked={c.id === moveTo}
                  onChange={() => {
                    setMoveTo(c.id);
                    sending.refuse("");
                  }}
                />
              </label>
            ))}
          </div>
        </>
      ) : (
        <p>No events use it. This cannot be undone.</p>
      )}
      <NeedsInternet />
    </ActionSheet>
  );
}
