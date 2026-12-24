import { useState } from "react";
import { LIMITS } from "../../shared/types";
import type { Gig } from "../../shared/types";
import { ClockIcon, PinIcon } from "./Icons";
import { TimePicker } from "./TimePicker";

/** When and where a gig is; "" for what isn't known. */
export type TimePlace = Required<Pick<Gig, "start" | "location">>;

export const timePlaceOf = (gig: Gig): TimePlace => ({ start: gig.start ?? "", location: gig.location ?? "" });

/** The start time and location of a gig in a form. */
export function GigTimePlaceFields({ value, onChange }: { value: TimePlace; onChange: (value: TimePlace) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TimePicker
        label="Start time"
        value={value.start}
        onChange={(start) => onChange({ ...value, start })}
        first="19:00"
        none="Remove time"
        unset="Not set"
        icon={<ClockIcon size={20} />}
        open={open}
        onOpen={setOpen}
        buttonClass="input time-field"
        row={(button) => (
          <div className="field">
            <span aria-hidden="true">Start time <span className="optional">(optional)</span></span>
            {button}
          </div>
        )}
      />
      <label className="field">
        <span>Location <span className="optional">(optional)</span></span>
        <input className="input" maxLength={LIMITS.location} autoComplete="off" value={value.location} onChange={(e) => onChange({ ...value, location: e.target.value })} />
      </label>
    </>
  );
}

/** A gig's start time and location as one line; nothing when neither is known. */
export function GigTimePlaceLine({ gig }: { gig: Gig }) {
  const { start, location } = timePlaceOf(gig);
  if (!start && !location) return null;
  return (
    <span className="gig-facts muted">
      {start && (
        <span>
          <ClockIcon size={16} />
          <span className="sr-only">Starts at </span>
          {start}
        </span>
      )}
      {location && (
        <span>
          <PinIcon size={16} />
          <span className="sr-only">Location: </span>
          <span>{location}</span>
        </span>
      )}
    </span>
  );
}
