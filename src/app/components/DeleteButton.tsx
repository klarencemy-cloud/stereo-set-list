interface Props {
  className: string;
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
 * Asks before it deletes. Never `disabled`: the focus comes back to it as its question closes, and a disabled button
 * would lose it.
 */
export default function DeleteButton({ className, label, what, deleting, blocked = deleting, onAsk }: Props) {
  return (
    <button
      type="button"
      className={className}
      aria-disabled={blocked || undefined}
      aria-label={what && `${deleting ? "Deleting" : label} ${what}`}
      onClick={() => blocked || onAsk()}
    >
      {deleting ? "Deleting..." : label}
    </button>
  );
}
