import type { RefObject } from "react";
import type { CategoryInput } from "../../shared/calendar";
import { LIMITS } from "../../shared/types";
import { ColourChoice } from "./CalendarBits";

/** The name and colour of a category in a form. */
export default function CategoryFields({ label, box, value, onChange, named, describedBy, onEnter }: {
  /** What the name's box is called. */
  label: string;
  box: RefObject<HTMLInputElement>;
  value: CategoryInput;
  onChange: (value: CategoryInput) => void;
  /** Shows the names of the colours too. */
  named?: boolean;
  /** The id of what is wrong with the name. */
  describedBy?: string;
  /** For where Enter would send another form. */
  onEnter?: () => void;
}) {
  return (
    <>
      <label className="field">
        {label}
        <input
          ref={box}
          className="input"
          maxLength={LIMITS.categoryName}
          autoComplete="off"
          aria-invalid={!!describedBy}
          aria-describedby={describedBy}
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          onKeyDown={(e) => {
            if (!onEnter || e.key !== "Enter") return;
            e.preventDefault();
            onEnter();
          }}
        />
      </label>
      <ColourChoice named={named} value={value.colour} onChange={(colour) => onChange({ ...value, colour })} />
    </>
  );
}
