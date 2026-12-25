import type { ReactNode } from "react";
import { CheckIcon, InfoIcon, WarnIcon } from "./Icons";

interface Props {
  /** Something went wrong, something went well, or (plain) something to know. */
  kind?: "bad" | "good" | "plain";
  /** Instead of the kind's own sign. */
  icon?: ReactNode;
  id?: string;
  /** Nothing is shown while this is empty. */
  children: ReactNode;
  /** A button that belongs to the note, beside its words. */
  action?: ReactNode;
}

const SIGNS = { bad: <WarnIcon />, good: <CheckIcon />, plain: <InfoIcon /> };

/**
 * A line in a box of its own colour. What went wrong is read out as it comes. The other kinds aren't: one that comes
 * later goes inside a role="status" that was already there, as in Said.
 */
export default function Note({ kind = "plain", icon = SIGNS[kind], id, children, action }: Props) {
  if (!children) return null;
  return (
    <div id={id} className={kind === "plain" ? "note" : `note ${kind}`} role={kind === "bad" ? "alert" : undefined}>
      {icon}
      <div className="note-text">{children}</div>
      {action}
    </div>
  );
}

/** Says how something went that didn't fail. Always there, so what comes into it is read out. */
export function Said({ kind = "good", children }: { kind?: "good" | "plain"; children: ReactNode }) {
  return (
    <div role="status">
      <Note kind={kind}>{children}</Note>
    </div>
  );
}
