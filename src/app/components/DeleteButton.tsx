import type { ReactNode } from "react";

/** What stands for Delete while it is on its way. */
export const DELETING = "Deleting...";

interface Props {
  className: string;
  /** Stands before the words. */
  icon?: ReactNode;
  /** What it says while nothing is being deleted. */
  label: string;
  /** What it deletes, for a screen reader, where several stand on one page. */
  what?: string;
  deleting: boolean;
  /** Can't be pressed: also while something else is on its way. */
  blocked?: boolean;
  onAsk: () => void;
}

/**
 * Asks before it deletes. Never `disabled`: the focus comes back to it as its question closes, and while it is deleting
 * a disabled button couldn't have it, so a screen reader wouldn't say "Deleting...".
 */
export default function DeleteButton({ className, icon, label, what, deleting, blocked = deleting, onAsk }: Props) {
  return (
    <button
      type="button"
      className={className}
      aria-disabled={blocked || undefined}
      aria-label={what && `${deleting ? "Deleting" : label} ${what}`}
      onClick={() => blocked || onAsk()}
    >
      {icon}
      {deleting ? DELETING : label}
    </button>
  );
}
