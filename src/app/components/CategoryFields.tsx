import { useId, type RefObject } from "react";
import type { CategoryInput } from "../../shared/calendar";
import { LIMITS } from "../../shared/types";
import FieldError from "./FieldError";
import { ColourChoice } from "./CalendarBits";

/** The name and colour of a category in a form. */
export default function CategoryFields({ label, box, value, onChange, problem, onEnter }: {
  /** What the name's box is called. */
  label: string;
  box: RefObject<HTMLInputElement>;
  value: CategoryInput;
  onChange: (value: CategoryInput) => void;
  problem: string;
  /** For where Enter would send another form. */
  onEnter?: () => void;
}) {
  const problemId = useId();
  return (
    <>
      <label className="field">
        {label}
        <input
          ref={box}
          className="input"
          maxLength={LIMITS.categoryName}
          autoComplete="off"
          aria-invalid={!!problem}
          aria-describedby={problem ? problemId : undefined}
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          onKeyDown={(e) => {
            if (!onEnter || e.key !== "Enter") return;
            e.preventDefault();
            onEnter();
          }}
        />
      </label>
      {problem && <FieldError id={problemId}>{problem}</FieldError>}
      <ColourChoice value={value.colour} onChange={(colour) => onChange({ ...value, colour })} />
    </>
  );
}
