import { useId, useRef, type MouseEvent, type ReactNode } from "react";
import BottomSheetTitle from "./BottomSheetTitle";
import { usePanelFocus } from "./usePanelFocus";

interface Props {
  title: string;
  /**
   * For a sheet that asks something: drawn in place of the title and its X. It must show the title too, and the sheet
   * needs a button that means no. Such a sheet doesn't take a press at once (`DOUBLE_TAP`).
   */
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

/** The second tap of a double tap comes within this many milliseconds. */
export const DOUBLE_TAP = 400;

/** A sheet over the page: from the bottom on a phone, in the middle on a computer. Pressing beside it or Escape closes it too. */
export default function BottomSheet({ title, heading, text, className, solid = false, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const textId = useId();
  const openedAt = useRef(performance.now());

  // The second tap of a double tap on what opened a question lands on it before anyone has read it. A key press has no `detail`.
  function ignoreDoubleTap(e: MouseEvent) {
    if (!heading || e.detail === 0 || performance.now() - openedAt.current > DOUBLE_TAP) return;
    e.preventDefault();
    e.stopPropagation();
  }

  usePanelFocus(panel, true, onClose);
  return (
    <>
      <div className={solid ? "sheet-backdrop solid" : "sheet-backdrop"} onClickCapture={ignoreDoubleTap} onClick={onClose} />
      <div
        className={`bottom-sheet ${className}`}
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={text ? textId : undefined}
        tabIndex={-1}
        onClickCapture={ignoreDoubleTap}
      >
        {heading ?? <BottomSheetTitle title={title} onClose={onClose} />}
        {text && <p id={textId}>{text}</p>}
        {children}
      </div>
    </>
  );
}
