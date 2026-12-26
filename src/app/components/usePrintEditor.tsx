import { useState } from "react";
import PrintEditor, { type PrintJob } from "./PrintEditor";
import type { Ask } from "./useQuestion";

/**
 * A page's print editor. `changed` is for `useUnsavedChanges`: leaving the page loses the changed sheet. It closes when
 * the page goes on to something else than what it is `about`.
 */
export function usePrintEditor(about: string, ask: Ask) {
  const [job, setJob] = useState<PrintJob | null>(null);
  const [changed, setChanged] = useState(false);
  const [openedAbout, setOpenedAbout] = useState(about);

  function close() {
    setJob(null);
    setChanged(false);
  }

  if (openedAbout !== about) {
    setOpenedAbout(about);
    close();
  }

  return {
    open: setJob,
    isOpen: job !== null,
    changed,
    editor: job && <PrintEditor job={job} ask={ask} changed={changed} onChanged={setChanged} onClose={close} />,
  };
}
