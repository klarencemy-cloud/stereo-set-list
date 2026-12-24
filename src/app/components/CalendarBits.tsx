import { useId } from "react";
import { CATEGORY_COLOURS, type Category, type CategoryColour } from "../../shared/calendar";
import { itemFacts, type CalendarItem } from "../calendarItems";
import { CheckIcon, DotIcon, TicketIcon } from "./Icons";

const wordOf = (colour: CategoryColour) => colour[0].toUpperCase() + colour.slice(1);

/** What styles.css colours an element and what is in it by. */
export const colourAs = (colour: CategoryColour | null) => ({ "data-colour": colour ?? "gig" });

/** The colour a new category starts with: one the band doesn't use yet, while there is one. */
export const freeColour = (categories: readonly Category[]) =>
  CATEGORY_COLOURS.find((colour) => !categories.some((c) => c.colour === colour)) ?? CATEGORY_COLOURS[0];

export function Dot({ colour }: { colour: CategoryColour }) {
  return <span className="cal-dot" {...colourAs(colour)} />;
}

/** One gig or event in a day of the month. */
export function ItemBar({ item }: { item: Pick<CalendarItem, "colour" | "start" | "title"> }) {
  return (
    <span className="cal-bar" {...colourAs(item.colour)}>
      {!item.colour && <TicketIcon size={12} />}
      {item.start && <span className="cal-bar-time">{item.start}</span>}
      <span className="cal-bar-name">{item.title}</span>
    </span>
  );
}

/** What is in the row of one gig or event, in the list and on a day's sheet. */
export function ItemFace({ item, more }: { item: CalendarItem; more?: string }) {
  const facts = itemFacts(item);
  return (
    <>
      <span className="cal-tile">{item.colour ? <DotIcon size={20} /> : <TicketIcon size={20} />}</span>
      <span className="cal-item-text">
        <b>{item.title}</b>
        {facts && <small>{facts}</small>}
        {more && <small>{more}</small>}
      </span>
    </>
  );
}

/** The six colours to choose from; `named` shows their names too. */
export function ColourChoice({ value, onChange, named = false }: { value: CategoryColour; onChange: (colour: CategoryColour) => void; named?: boolean }) {
  const group = useId();
  return (
    <fieldset className={named ? "colours named" : "colours"}>
      <legend>Colour</legend>
      <div>
        {CATEGORY_COLOURS.map((colour) => (
          <label key={colour} className="colour" {...colourAs(colour)}>
            <input type="radio" name={group} value={colour} checked={colour === value} onChange={() => onChange(colour)} />
            <span className="colour-face">
              <CheckIcon size={18} />
            </span>
            <span className={named ? undefined : "sr-only"}>{wordOf(colour)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Shown while the phone has no internet, on the pages of the calendar. */
export function OfflineNote() {
  return (
    <div className="cal-note">
      <b>No internet</b>
      This is what this phone last loaded. Changes need internet.
    </div>
  );
}
