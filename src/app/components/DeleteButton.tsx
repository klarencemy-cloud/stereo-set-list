interface Props {
  className: string;
  /** What it says while nothing is being deleted. */
  label: string;
  /** What it deletes, for a screen reader, where several stand on one page. */
  of?: string;
  deleting: boolean;
  /** Can't be pressed: also while something else is on its way. */
  off?: boolean;
  onAsk: () => void;
}

/**
 * Asks before it deletes. Never `disabled`: the focus comes back to it as its question closes, and a disabled button
 * would lose it.
 */
export default function DeleteButton({ className, label, of, deleting, off = deleting, onAsk }: Props) {
  return (
    <button
      type="button"
      className={className}
      aria-disabled={off || undefined}
      aria-label={of && `${deleting ? "Deleting" : label} ${of}`}
      onClick={() => off || onAsk()}
    >
      {deleting ? "Deleting..." : label}
    </button>
  );
}
