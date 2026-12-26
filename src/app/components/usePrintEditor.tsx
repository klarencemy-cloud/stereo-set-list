import { useRef, useState } from "react";
import PrintEditor, { type PrintJob } from "./PrintEditor";
import { useAboutChange } from "./useAboutChange";
import type { useQuestion } from "./useQuestion";

/**
 * A page's print editor. `changed` is for `useUnsavedChanges`: leaving the page loses the changed sheet. It closes when
 * the page goes on to something else than what it is `about`, and doesn't open over the page's open question: its songs
 * can arrive late.
 */
export function usePrintEditor(about: string, question: Pick<ReturnType<typeof useQuestion>, "ask" | "open">) {
  const [job, setJob] = useState<PrintJob | null>(null);
  const [waiting, setWaiting] = useState<PrintJob | null>(null);
  const [changed, setChanged] = useState(false);
  const aboutNow = useRef(about);
  aboutNow.current = about;

  function close() {
    setWaiting(null);
    setJob(null);
    setChanged(false);
  }

  useAboutChange(about, close);
  if (waiting && !question.open) {
    setJob(waiting);
    setWaiting(null);
  }

  return {
    /** `madeFor`: what the page was about when the job began. Once that is no longer so, it doesn't open. */
    open: (next: PrintJob, madeFor: string) => {
      if (aboutNow.current === madeFor) setWaiting(next);
    },
    isOpen: job !== null,
    changed,
    editor: job && <PrintEditor job={job} ask={question.ask} changed={changed} onChanged={setChanged} onClose={close} />,
  };
}
