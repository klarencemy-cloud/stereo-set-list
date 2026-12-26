import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CATEGORY_COLOURS, type Category, type CategoryColour } from "../../shared/calendar";
import { itemFacts, type ItemLooks } from "../calendarItems";
import type { CalendarState } from "../calendarPlace";
import { formatLongDate } from "../formatDate";
import { CheckIcon, DotIcon, OfflineIcon, TicketIcon } from "./Icons";
import Note from "./Note";
import { useOnline } from "./useOnline";

const wordOf = (colour: CategoryColour) => colour[0].toUpperCase() + colour.slice(1);

/** What styles.css colours an element and what is in it by; a gig has the site's own colour. */
export const colourAs = (colour: CategoryColour | "gig") => ({ "data-colour": colour });

export const coloursOf = (item: ItemLooks) => colourAs(item.kind === "gig" ? "gig" : item.category.colour);

const CHANGES_NEED_INTERNET = "Changes need internet.";

/** "Friday 25 December (today)" */
export const dayName = (date: string, today: string) => `${formatLongDate(date)}${date === today ? " (today)" : ""}`;

/** The colour a new category starts with: one the band doesn't use yet, while there is one. */
export const freeColour = (categories: readonly Category[]) =>
  CATEGORY_COLOURS.find((colour) => !categories.some((c) => c.colour === colour)) ?? CATEGORY_COLOURS[0];

export function Dot({ colour }: { colour: CategoryColour }) {
  return <span className="cal-dot" {...colourAs(colour)} />;
}

/** One gig or event in a day of the month. */
export function ItemBar({ item }: { item: ItemLooks }) {
  return (
    <span className="cal-bar" {...coloursOf(item)}>
      {item.kind === "gig" && <TicketIcon size={12} />}
      {item.start && <span className="cal-bar-time">{item.start}</span>}
      <span className="cal-bar-name">{item.title}</span>
    </span>
  );
}

/** What is in the row of one gig or event, in the list and on a day's sheet. */
export function ItemFace({ item, more }: { item: ItemLooks; more?: string }) {
  const facts = itemFacts(item);
  return (
    <>
      <span className="cal-tile">{item.kind === "gig" ? <TicketIcon size={20} /> : <DotIcon size={20} />}</span>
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

/** Shown while the phone has no internet, in a sheet of the calendar that changes something. */
export const NeedsInternet = () => (useOnline() ? null : <p className="cal-offline muted">{CHANGES_NEED_INTERNET}</p>);

/** Shown while the phone has no internet, on the pages of the calendar. */
export function OfflineNote() {
  return (
    <Note icon={<OfflineIcon />}>
      <b>No internet</b>
      <br />
      This is what this phone last loaded. {CHANGES_NEED_INTERNET}
    </Note>
  );
}
