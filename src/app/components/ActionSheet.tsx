import type { ReactNode } from "react";
import { SendForm } from "./LoginParts";
import Sheet from "./Sheet";
import SheetTitle from "./SheetTitle";
import type { Sending } from "./useSend";
import Note from "./Note";

interface Asks {
  onlyShows?: false;
  /** In place of the title, where it needs more than words. It must show the title too. */
  heading?: ReactNode;
  /** The button that does it; without one there is only `more` and Cancel. */
  action?: { label: string; danger?: boolean; quiet?: boolean; waits?: boolean; onSend: (form: HTMLFormElement) => void };
}

interface OnlyShows {
  /** There is nothing to cancel, so an X at the top closes it. */
  onlyShows: true;
  heading?: never;
  action?: never;
}

type Props = (Asks | OnlyShows) & {
  title: string;
  sending: Sending;
  /** Other buttons, below the action's. */
  more?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
};

/**
 * Asks before something is done, or for what it needs. It can be closed while that is on its way: the page then says how
 * it went.
 */
export default function ActionSheet({ title, heading, sending, action, more, onClose, onlyShows, children }: Props) {
  return (
    <Sheet title={title} className="action-sheet" onClose={onClose}>
      {onlyShows ? <SheetTitle title={title} onClose={onClose} /> : (heading ?? <h2>{title}</h2>)}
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
      {!onlyShows && (
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
      )}
    </Sheet>
  );
}
