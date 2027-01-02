import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { Category } from "../../shared/calendar";
import BottomSheet from "./BottomSheet";
import { Dot } from "./CalendarBits";
import { CheckIcon, PlusIcon, UpDownIcon } from "./Icons";

/** The event form's category: a button that opens the HQ's categories, with "Add a category" as the last. */
export default function CategoryMenu({ categories, chosen, button, onChoose, onAdd }: {
  categories: Category[];
  chosen: Category;
  /** The button, which gets the focus back. */
  button: RefObject<HTMLButtonElement>;
  onChoose: (id: string) => void;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const valueId = useId();

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  function choose(what: () => void) {
    setOpen(false);
    button.current?.focus();
    what();
  }

  function onKeyDown(e: KeyboardEvent) {
    const all = [...(menu.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to: Record<string, number> = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 };
    if (e.key in to) {
      e.preventDefault();
      all[to[e.key]].focus();
    }
  }

  return (
    <div className="event-choice">
      <div className="field">
        <span id={labelId}>Category</span>
        <button
          ref={button}
          type="button"
          className="input event-category"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-labelledby={`${labelId} ${valueId}`}
          onClick={() => setOpen(true)}
        >
          <Dot colour={chosen.colour} />
          <span className="choice-text" id={valueId}>{chosen.name}</span>
          <UpDownIcon size={18} />
        </button>
      </div>
      {open && (
        <BottomSheet title="Category" className="event-menu" onClose={() => setOpen(false)}>
          <div className="choice-list" ref={menu} role="radiogroup" aria-label="Category" onKeyDown={onKeyDown}>
            {categories.map((c) => {
              const selected = c.id === chosen.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  className="choice"
                  role="radio"
                  tabIndex={selected ? 0 : -1}
                  aria-checked={selected}
                  aria-current={selected || undefined}
                  data-first-focus={selected || undefined}
                  onClick={() => choose(() => onChoose(c.id))}
                >
                  <Dot colour={c.colour} />
                  <span className="choice-text">{c.name}</span>
                  {selected && <CheckIcon />}
                </button>
              );
            })}
          </div>
          <div className="choice-list">
            <button type="button" className="choice" onClick={() => choose(onAdd)}>
              <PlusIcon />
              Add a category
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
