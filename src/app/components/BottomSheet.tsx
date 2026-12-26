import { useRef, type ReactNode } from "react";
import BottomSheetTitle from "./BottomSheetTitle";
import { usePanelFocus } from "./usePanelFocus";

interface Props {
  title: string;
  /** For a sheet that asks something: drawn in place of the title and its X, with a Cancel at the bottom. It must show the title too. */
  question?: ReactNode;
  /** Which sheet it is, for its look. */
  className: string;
  /** Hides the page behind it, instead of only darkening it. */
  solid?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A sheet over the page: from the bottom on a phone, in the middle on a computer. Pressing beside it or Escape closes it too. */
export default function BottomSheet({ title, question, className, solid = false, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, true, onClose);
  return (
    <>
      <div className={solid ? "sheet-backdrop solid" : "sheet-backdrop"} onClick={onClose} />
      <div className={`bottom-sheet ${className}`} ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        {question ?? <BottomSheetTitle title={title} onClose={onClose} />}
        {children}
        {question && (
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </>
  );
}
