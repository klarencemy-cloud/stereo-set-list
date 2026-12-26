import type { ReactNode } from "react";
import BottomSheet from "./BottomSheet";
import { SendForm } from "./LoginParts";
import type { Sending } from "./useSend";
import Note from "./Note";

interface Props {
  title: string;
  /** In place of the title, where it needs more than words. It must show the title too. */
  heading?: ReactNode;
  /** Under the title, and read out with it as the sheet opens. */
  text?: ReactNode;
  sending: Sending;
  /** The button that does it; without one there is only `more` and Cancel. */
  action?: { label: string; danger?: boolean; quiet?: boolean; waits?: boolean; onSend: (form: HTMLFormElement) => void };
  /** Other buttons, below that one. */
  more?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}

/**
 * Asks before something is done, or for what it needs. It can be closed while that is on its way: the page then says how
 * it went. A sheet that only shows something, with nothing to cancel, is a `BottomSheet`; a question that
 * closes with its answer is a `QuestionSheet`.
 */
export default function ActionSheet({ title, heading, text, sending, action, more, onClose, children }: Props) {
  return (
    <BottomSheet title={title} heading={heading ?? <h2>{title}</h2>} text={text} className="action-sheet" onClose={onClose}>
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
      <button type="button" className="btn" onClick={onClose}>
        Cancel
      </button>
    </BottomSheet>
  );
}
