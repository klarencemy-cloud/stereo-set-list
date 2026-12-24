import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRightIcon } from "./Icons";

/** A row that leads somewhere: its icon in a circle, what it is, and a line about it. */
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

/** A row that does something here, or opens the sheet that asks about it. */
export function ChoiceButton({ title, line, danger, disabled, onClick }: { title: string; line: string; danger?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={danger ? "choice danger" : "choice"} disabled={disabled} onClick={onClick}>
      <span className="choice-text">
        <b>{title}</b> <small>{line}</small>
      </span>
      <ChevronRightIcon size={18} />
    </button>
  );
}
