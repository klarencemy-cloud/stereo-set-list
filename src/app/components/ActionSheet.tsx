import { useRef, type ReactNode } from "react";
import { SendForm } from "./LoginParts";
import { usePanelFocus } from "./usePanelFocus";
import type { Sending } from "./useSend";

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
  /** The words of the last button, where there is nothing to cancel. */
  close?: string;
  children?: ReactNode;
}

/**
 * Asks before something is done, or for what it needs. It can be closed while that is on its way: the page then says how
 * it went.
 */
export default function ActionSheet({ title, heading, sending, action, more, onClose, close = "Cancel", children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, true, onClose);
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="bottom-sheet action-sheet" ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        {heading ?? <h2>{title}</h2>}
        {action ? (
          <SendForm sending={sending} action={action.label} danger={action.danger} quiet={action.quiet} waits={action.waits} onSend={action.onSend}>
            {children}
          </SendForm>
        ) : (
          <>
            {children}
            {sending.error && <p className="error" role="alert">{sending.error}</p>}
          </>
        )}
        {more}
        <button type="button" className="btn" onClick={onClose}>
          {close}
        </button>
      </div>
    </>
  );
}
