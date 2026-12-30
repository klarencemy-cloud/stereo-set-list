import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRightIcon } from "./Icons";

export default function ChoiceLink({ to, icon, title, line, end, onClick }: {
  to: string;
  icon: ReactNode;
  title: string;
  line?: string;
  end?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <Link className="choice" to={to} onClick={onClick}>
      <span className="choice-icon">{icon}</span>
      <span className="choice-text">
        <b>{title}</b>
        {line && <small>{line}</small>}
      </span>
      {end}
    </Link>
  );
}

/** A row that does something here, or opens the sheet that asks about it. In a More sheet it has an icon, and no arrow. */
export function ChoiceButton({ icon, title, line, danger, disabled, blocked, onClick }: {
  icon?: ReactNode;
  title: string;
  line?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Can't be pressed, and still takes the focus, as in DeleteButton. */
  blocked?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={danger ? "choice danger" : "choice"} disabled={disabled} aria-disabled={blocked || undefined} onClick={() => blocked || onClick()}>
      {icon}
      <span className="choice-text">
        <b>{title}</b> {line && <small>{line}</small>}
      </span>
      {!icon && <ChevronRightIcon size={18} />}
    </button>
  );
}
