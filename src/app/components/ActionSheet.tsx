import { useRef, type ReactNode } from "react";
import { SendForm } from "./LoginParts";
import SheetTitle from "./SheetTitle";
import { usePanelFocus } from "./usePanelFocus";
import type { Sending } from "./useSend";
import Note from "./Note";

interface Props {
  title: string;
  /** In place of the title, where it needs more than words. It must show the title too. */
  heading?: ReactNode;
  sending: Sending;
  /** The button that does it; without one there is only `more` and Cancel. */
  action?: { label: string; danger?: boolean; quiet?: boolean; waits?: boolean; onSend: (form: HTMLFormElement) => void };
  /** Other buttons, below that one. */
  more?: ReactNode;
  onClose: () => void;
  /** It only shows something, so there is nothing to cancel: an X at the top closes it. */
  shows?: boolean;
  children?: ReactNode;
}

/**
 * Asks before something is done, or for what it needs. It can be closed while that is on its way: the page then says how
 * it went.
 */
export default function ActionSheet({ title, heading, sending, action, more, onClose, shows = false, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, true, onClose);
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="bottom-sheet action-sheet" ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        {shows ? <SheetTitle title={title} onClose={onClose} /> : (heading ?? <h2>{title}</h2>)}
        {action ? (
          <SendForm sending={sending} action={action.label} danger={action.danger} quiet={action.quiet} waits={action.waits} onSend={action.onSend}>
            {children}
          </SendForm>
        ) : (
          <>
            {children}
            <Note kind="bad">{sending.error}</Note>
          </>
        )}
        {more}
        {!shows && (
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </>
  );
}
