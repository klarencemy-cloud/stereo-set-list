import { useEffect, useRef, type ReactNode } from "react";
import { useBlocker } from "react-router-dom";
import QuestionSheet from "./QuestionSheet";

/**
 * Warns before leaving a page that has unsaved changes: with `leaving`, a sheet the page has to show, for in-app
 * navigation, and with the browser's own prompt (`beforeunload`) for reload or close. Must be used inside a data router.
 * Call `allowNavigation()` just before navigating away on purpose (after a successful save or delete). The allowance
 * covers only the next navigation; after that, the warning is back on.
 */
export function useUnsavedChanges(when: boolean): { allowNavigation: () => void; leaving: ReactNode } {
  const allowRef = useRef(false);
  const blocker = useBlocker(() => {
    if (allowRef.current) {
      allowRef.current = false;
      return false;
    }
    return when;
  });

  // A save can finish while the question is open: nothing is left to ask about.
  useEffect(() => {
    if (blocker.state === "blocked" && !when) blocker.proceed();
  }, [blocker, when]);

  useEffect(() => {
    if (!when) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      // Some browsers only show their prompt when returnValue is set.
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [when]);

  return {
    allowNavigation: () => {
      allowRef.current = true;
    },
    leaving: blocker.state === "blocked" && when && (
      <QuestionSheet
        key="leaving"
        question={{ kind: "leave", title: "Leave without saving?", text: "You have unsaved changes.", yes: "Leave without saving" }}
        onYes={blocker.proceed}
        onNo={blocker.reset}
      />
    ),
  };
}
