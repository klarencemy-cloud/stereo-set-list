import { useRef, useState } from "react";
import PrintEditor, { type PrintJob } from "./PrintEditor";
import { useAboutChange } from "./useAboutChange";
import type { Ask } from "./useQuestion";

/**
 * A page's print editor. `changed` is for `useUnsavedChanges`: leaving the page loses the changed sheet. It closes when
 * the page goes on to something else than what it is `about`, and doesn't open for what the page was about before.
 */
export function usePrintEditor(about: string, ask: Ask) {
  const [job, setJob] = useState<PrintJob | null>(null);
  const [changed, setChanged] = useState(false);
  const aboutNow = useRef(about);
  aboutNow.current = about;

  function close() {
    setJob(null);
    setChanged(false);
  }

  useAboutChange(about, close);

  return {
    /** For a job that took a while to load: the `open` from when that began. */
    open: (next: PrintJob) => {
      if (aboutNow.current === about) setJob(next);
    },
    isOpen: job !== null,
    changed,
    editor: job && <PrintEditor job={job} ask={ask} changed={changed} onChanged={setChanged} onClose={close} />,
  };
}
