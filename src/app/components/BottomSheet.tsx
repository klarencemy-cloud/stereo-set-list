import { useId, useRef, type ReactNode } from "react";
import BottomSheetTitle from "./BottomSheetTitle";
import { usePanelFocus } from "./usePanelFocus";

interface Props {
  title: string;
  /** For a sheet that asks something: drawn in place of the title and its X. It must show the title too, and the sheet needs a button that means no. */
  heading?: ReactNode;
  /** Under the heading, and read out with it as the sheet opens. */
  text?: string;
  /** Which sheet it is, for its look. */
  className: string;
  /** Hides the page behind it, instead of only darkening it. */
  solid?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A sheet over the page: from the bottom on a phone, in the middle on a computer. Pressing beside it or Escape closes it too. */
export default function BottomSheet({ title, heading, text, className, solid = false, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const textId = useId();
  usePanelFocus(panel, true, onClose);
  return (
    <>
      <div className={solid ? "sheet-backdrop solid" : "sheet-backdrop"} onClick={onClose} />
      <div
        className={`bottom-sheet ${className}`}
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={text && textId}
        tabIndex={-1}
      >
        {heading ?? <BottomSheetTitle title={title} onClose={onClose} />}
        {text && <p id={textId}>{text}</p>}
        {children}
      </div>
    </>
  );
}
