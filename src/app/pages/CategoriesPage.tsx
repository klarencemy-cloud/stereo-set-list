import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cantDeleteCategory, categoryNameProblem, categoryOf, FIRST_START, type Category, type CategoryInput } from "../../shared/calendar";
import { api, conflictOf, messageOf, saysNotFound } from "../api";
import type { ItemLooks } from "../calendarItems";
import ActionSheet from "../components/ActionSheet";
import { colourAs, Dot, freeColour, ItemBar, ItemFace, NeedsInternet } from "../components/CalendarBits";
import CategoryFields from "../components/CategoryFields";
import ConflictNotice from "../components/ConflictNotice";
import { ChevronLeftIcon, DotIcon, PencilIcon, PlusIcon } from "../components/Icons";
import Outcome from "../components/Outcome";
import { CategoriesSkeleton } from "../components/Skeleton";
import { useIntoSight } from "../components/useIntoSight";
import { useOnline } from "../components/useOnline";
import { usePageSend, type PageSending } from "../components/usePageSend";
import { usePageTitle } from "../components/usePageTitle";
import { changeList, useList, withRow, withoutRow } from "../listCache";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

type Sheet = { asks: "add" } | { asks: "edit" | "delete"; category: Category };

/** The row of a category on the page: the focus goes there once a change to it is done. */
type RowOf = (id: string) => HTMLElement | null | undefined;

const eventsText = (n: number) => (n === 1 ? "1 event" : `${n} events`);
const DELETED = "Someone else deleted this category.";

export default function CategoriesPage() {
  usePageTitle("Categories");
  const online = useOnline();
  const { list: categories, error: categoriesError, reload } = useList("categories");
  const { list: events, error: eventsError, reload: reloadEvents } = useList("events");
  const { sending, at, sheet, ask, closeSheet, heading } = usePageSend<"page", Sheet>();
  const rows = useRef<HTMLUListElement>(null);
  const open = (next: Sheet) => ask("page", next);
  const rowOf = (id: string) => rows.current?.querySelector<HTMLElement>(`[data-id="${id}"]`);
  /** Someone else changed something first: what is on the page is out of date. */
  const lookAgain = () => void Promise.all([reload(), reloadEvents()]);

  const usedBy = (id: string) => (events ?? []).filter((e) => categoryOf(e, categories ?? []).id === id).length;
  const error = categoriesError || eventsError;

  return (
    <main className="page wide-page categories-page">
      <div className="page-bar">
        <Link className="back-link" to="/calendar">
          <ChevronLeftIcon />
          Calendar
        </Link>
      </div>
      <div className="row category-head">
        <h1 ref={heading} tabIndex={-1}>Categories</h1>
        <button type="button" className="btn primary" disabled={!online || !categories} onClick={() => open({ asks: "add" })}>
          <PlusIcon size={18} />
          Add a category
        </button>
      </div>
      <p className="category-intro muted">Every event has a category. Any member can change them. Gigs don't need one.</p>
      <OfflineNote loaded={!error} />
      <Outcome sending={at("page")} />
      <Note kind="bad">{error}</Note>
      {!(categories && events) && !error && <CategoriesSkeleton />}
      {categories && events && (
        <ul className="list" ref={rows}>
          {categories.map((c) => (
            <li key={c.id}>
              <button type="button" className="list-row category-row" data-id={c.id} disabled={!online} onClick={() => open({ asks: "edit", category: c })}>
                <span className="cal-tile" {...colourAs(c.colour)}><DotIcon size={24} /></span>
                <span className="category-name cal-item-text">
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
          rowOf={rowOf}
          onSaved={(saved) => changeList("categories", (all) => withRow(all, saved))}
          onOutdated={lookAgain}
          onDelete={(category) => open({ asks: "delete", category })}
          onClose={closeSheet}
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
          }}
          rowOf={rowOf}
          onOutdated={lookAgain}
          onClose={closeSheet}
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

function EditSheet({ category, categories, sending, rowOf, onSaved, onOutdated, onDelete, onClose }: {
  /** null adds one. */
  category: Category | null;
  categories: Category[];
  sending: PageSending;
  rowOf: RowOf;
  onSaved: (saved: Category) => void;
  onOutdated: () => void;
  onDelete: (category: Category) => void;
  onClose: () => void;
}) {
  const [base, setBase] = useState(category);
  const [fields, setFields] = useState<CategoryInput>({ name: category?.name ?? "", colour: category?.colour ?? freeColour(categories) });
  const [nameProblem, setNameProblem] = useState("");
  const [conflict, setConflict] = useState<{ message: string; theirs: Category } | null>(null);
  const online = useOnline();
  const box = useRef<HTMLInputElement>(null);
  // What is wrong stands right under it, and Save can be far below.
  useIntoSight([nameProblem], undefined, [box]);

  useEffect(() => {
    if (!category) box.current?.focus();
  }, [category]);

  function save() {
    const input = { ...fields, name: fields.name.trim() };
    const problem = categoryNameProblem(input.name, categories, base?.id);
    if (problem) {
      setNameProblem(problem);
      box.current?.focus();
      return;
    }
    const says = changeText(base, input);
    if (base && !says) return onClose();
    setConflict(null);
    setNameProblem("");
    let saved: Category;
    void sending.send({
      toDo: base ? "change a category" : "add a category",
      work: async () => {
        saved = await (base ? api.updateCategory(base.id, input, base.updatedAt) : api.createCategory(input));
        onSaved(saved);
      },
      says,
      explain: (e, stillOpen) => {
        const theirs = conflictOf<Category>(e);
        if (theirs) {
          const message = messageOf(e, "");
          if (!stillOpen) {
            onOutdated();
            return message;
          }
          setConflict({ message, theirs });
          return null;
        }
        if (!saysNotFound(e)) return undefined;
        onOutdated();
        if (!stillOpen) return DELETED;
        setNameProblem(DELETED);
        return null;
      },
      failed: base ? `Could not change ${base.name}.` : `Could not add ${input.name}.`,
      goTo: () => rowOf(saved.id),
    });
  }

  function takeTheirs(theirs: Category) {
    setBase(theirs);
    setNameProblem("");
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
          <p className="muted category-hint">{only} Every event needs one. Add another first.</p>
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
          setNameProblem("");
          sending.refuse("");
        }}
        problem={nameProblem}
      />
      <p className="group-label">How its events look</p>
      <div className="category-preview" aria-hidden="true">
        <ItemBar item={looks} />
        <span className="list-row" {...colourAs(fields.colour)}>
          <ItemFace item={looks} />
        </span>
      </div>
      <NeedsInternet />
    </ActionSheet>
  );
}

function DeleteSheet({ category, others, used, sending, rowOf, onDeleted, onOutdated, onClose }: {
  category: Category;
  others: Category[];
  /** How many events use it. */
  used: number;
  sending: PageSending;
  /** Given the category its events went to; "" when it had none. */
  onDeleted: (movedTo: string) => void;
  rowOf: RowOf;
  onOutdated: () => void;
  onClose: () => void;
}) {
  const [moveTo, setMoveTo] = useState("");
  const group = useId();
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
      failed: `Could not delete ${category.name}.`,
      goTo: () => rowOf((used && target ? target : others[0]).id),
    });
  }

  return (
    <ActionSheet
      title={`Delete ${category.name}?`}
      text={
        used
          ? `${eventsText(used)} ${used === 1 ? "uses" : "use"} ${category.name}. Choose another category for ${them}. No event is deleted.`
          : "No events use it. This cannot be undone."
      }
      sending={sending}
      action={{ label: used ? `Move ${events} and delete` : "Delete category", danger: true, waits: !online, onSend: remove }}
      onClose={onClose}
    >
      {used > 0 && (
        <div className="choice-list" role="radiogroup" aria-label={`Move ${them} to`}>
          <p className="group-label" aria-hidden="true">Move {them} to</p>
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
      )}
      <NeedsInternet />
    </ActionSheet>
  );
}
