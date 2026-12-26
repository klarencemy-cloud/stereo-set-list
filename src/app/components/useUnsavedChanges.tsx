import { useEffect, useRef } from "react";
import { useBlocker } from "react-router-dom";
import type { Ask } from "./useQuestion";

/**
 * Warns before leaving a page that has unsaved changes: with a question of the page (`useQuestion`) for in-app navigation,
 * and with the browser's own prompt (`beforeunload`) for reload or close. Must be used inside a data router.
 * Call the returned `allowNavigation()` just before navigating away on purpose (after a successful save or delete). The allowance
 * covers only the next navigation; after that, the warning is back on.
 */
export function useUnsavedChanges(when: boolean, ask: Ask): () => void {
  const allowRef = useRef(false);
  const blocker = useBlocker(() => {
    if (allowRef.current) {
      allowRef.current = false;
      return false;
    }
    return when;
  });

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    // A save can finish while the question is open: nothing is left to ask about.
    if (!when) return blocker.proceed();
    ask({
      kind: "leave",
      title: "Leave without saving?",
      text: "You have unsaved changes.",
      yes: "Leave without saving",
      onYes: blocker.proceed,
      onNo: blocker.reset,
    });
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

  return () => {
    allowRef.current = true;
  };
}
