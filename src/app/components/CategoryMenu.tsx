import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { Category } from "../../shared/calendar";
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
    const el = menu.current;
    el?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "nearest" });
    function onPress(e: MouseEvent) {
      const at = e.target as Node;
      if (!el?.contains(at) && !button.current?.contains(at)) setOpen(false);
    }
    document.addEventListener("click", onPress);
    return () => document.removeEventListener("click", onPress);
  }, [open, button]);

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
    } else if (e.key === "Escape") {
      choose(() => {});
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="event-row">
      <span id={labelId}>Category</span>
      <button
        ref={button}
        type="button"
        className="event-category"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-labelledby={`${labelId} ${valueId}`}
        onClick={() => setOpen(!open)}
      >
        <Dot colour={chosen.colour} />
        <span id={valueId}>{chosen.name}</span>
        <UpDownIcon size={18} />
      </button>
      {open && (
        <div ref={menu} className="event-menu" role="menu" aria-label="Category" onKeyDown={onKeyDown}>
          {categories.map((c) => (
            <button key={c.id} type="button" role="menuitemradio" tabIndex={-1} aria-checked={c.id === chosen.id} onClick={() => choose(() => onChoose(c.id))}>
              <CheckIcon size={18} />
              <Dot colour={c.colour} />
              <span>{c.name}</span>
            </button>
          ))}
          <button type="button" role="menuitem" tabIndex={-1} className="add" onClick={() => choose(onAdd)}>
            <PlusIcon size={18} />
            Add a category
          </button>
        </div>
      )}
    </div>
  );
}
