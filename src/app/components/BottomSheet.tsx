import { useId, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";
import BottomSheetTitle from "./BottomSheetTitle";
import { usePanelFocus } from "./usePanelFocus";

interface Props {
  title: string;
  panelRef?: RefObject<HTMLDivElement>;
  /** A player can stay mounted while its sheet is hidden. */
  open?: boolean;
  id?: string;
  /** Takes focus when the opener has folded away. */
  standIn?: RefObject<HTMLElement>;
  /**
   * For a sheet that asks something: drawn in place of the title and its X. It must show the title too, and the sheet
   * needs a button that means no.
   */
  heading?: ReactNode;
  /** Under the heading, and read out with it as the sheet opens. */
  text?: string;
  /** Which sheet it is, for its look. */
  className: string;
  /** Hides the page behind it, instead of only darkening it. */
  solid?: boolean;
  /**
   * Takes no press at once (`DOUBLE_TAP`): the second tap of a double tap on what opened it would answer it before anyone
   * has read it. The delay starts at mount. Only for questions that close with the answer, since an `ActionSheet`
   * stays open while the server works.
   */
  ignoreDoubleTap?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** The second tap of a double tap comes within this many milliseconds. */
const DOUBLE_TAP = 400;

/** A sheet over the page: from the bottom on a phone, in the middle on a computer. Pressing beside it or Escape closes it too. */
export default function BottomSheet({ title, panelRef, open = true, id, standIn, heading, text, className, solid = false, ignoreDoubleTap = false, onClose, children }: Props) {
  const ownPanel = useRef<HTMLDivElement>(null);
  const panel = panelRef ?? ownPanel;
  const textId = useId();
  const openedAt = useRef(performance.now());

  // A key press has no `detail`.
  function stopDoubleTap(e: MouseEvent) {
    if (!ignoreDoubleTap || e.detail === 0 || performance.now() - openedAt.current > DOUBLE_TAP) return;
    e.preventDefault();
    e.stopPropagation();
  }

  usePanelFocus(panel, open, onClose, standIn);
  return (
    <>
      {open && <div className={solid ? "sheet-backdrop solid" : "sheet-backdrop"} onClickCapture={stopDoubleTap} onClick={onClose} />}
      <div
        className={`bottom-sheet ${className}`}
        id={id}
        hidden={!open}
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={text ? textId : undefined}
        tabIndex={-1}
        onClickCapture={stopDoubleTap}
      >
        {heading ?? <BottomSheetTitle title={title} onClose={onClose} />}
        {text && <p id={textId}>{text}</p>}
        {children}
      </div>
    </>
  );
}
