import { Fragment, useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { pressUnless } from "../off";
import { useSaveBarShows } from "./NowPlaying";
import { useRoomFor } from "./useRoomFor";

interface Props {
  /** What is being changed. Beside the bar on a wide screen, at the top of the form on a phone. */
  heading: ReactNode;
  /** Leads away from the form (`to`, with the `state` of that address), or closes it. `label` where a page has more than one Cancel. */
  cancel: { to: string; state?: unknown } | { onPress: () => void; label: string; disabled?: boolean };
  save: { onPress: () => void; disabled: boolean; text?: string; label?: string; /** Another button is the main one. */ plain?: boolean };
  big?: boolean;
  unsaved?: boolean;
  /** What to do before it can be saved, a sentence for each, where no field says it. Read out with Save, which is off then. */
  stops?: string[];
  /** Why the last save failed, for a form halfway down a page: the top, where the others say it, is out of sight there. */
  children?: ReactNode;
}

/** Cancel and Save of a form, always in sight: over the menu on a phone, under the top bar on a wide screen. */
export default function SaveBar({ heading, cancel, save, big, unsaved, stops = [], children }: Props) {
  const head = useRoomFor<HTMLDivElement>("--save-head-h");
  const bar = useRoomFor<HTMLDivElement>("--save-bar-h");
  useSaveBarShows();
  const id = useId();
  const reasons = [...(unsaved ? [<b key="unsaved">Not saved yet</b>] : []), ...stops.map((stop, i) => <span key={stop} id={`${id}${i}`}>{stop}</span>)];
  const btn = big ? "btn big" : "btn";
  return (
    <div className="save-head" ref={head}>
      {heading}
      <div className="save-bar" ref={bar}>
        {reasons.length > 0 && (
          <p className="save-why">
            {reasons.map((reason, i) => (
              <Fragment key={reason.key}>
                {i > 0 && " · "}
                {reason}
              </Fragment>
            ))}
          </p>
        )}
        {children}
        <div className="save-buttons">
          {"to" in cancel ? (
            <Link className={btn} to={cancel.to} state={cancel.state}>Cancel</Link>
          ) : (
            <button type="button" className={btn} aria-label={cancel.label} {...pressUnless(cancel.disabled, cancel.onPress)}>Cancel</button>
          )}
          <button
            type="button"
            className={save.plain ? btn : `${btn} primary`}
            aria-label={save.label}
            aria-describedby={stops.map((_, i) => `${id}${i}`).join(" ") || undefined}
            {...pressUnless(save.disabled, save.onPress)}
          >
            {save.text ?? "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
