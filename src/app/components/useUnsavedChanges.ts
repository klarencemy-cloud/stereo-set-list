import { useEffect, useRef } from "react";
import { createPath, useBlocker, useNavigate, type NavigateOptions } from "react-router-dom";
import { LEAVE } from "../questions";
import type { Question } from "./QuestionSheet";
import type { Ask } from "./useQuestion";

/**
 * Warns before leaving a page that has unsaved changes: with a question of the page (`useQuestion`) for in-app navigation,
 * and with the browser's own prompt (`beforeunload`) for reload or close. Must be used inside a data router.
 */
export function useUnsavedChanges(when: boolean, ask: Ask, question: Question = LEAVE) {
  const navigate = useNavigate();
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
    return ask({ ...question, onYes: blocker.proceed, onNo: blocker.reset });
  }, [blocker, when, question]);
  const latest = useRef(blocker);
  latest.current = blocker;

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

  /** On to `path` without asking, whatever is unsaved. */
  function leaveAnyway(path: string, options?: NavigateOptions) {
    allowRef.current = true;
    navigate(path, options);
  }

  /** Once the changes are saved: on to `path`, or to another page the user was being asked about going to. */
  function leaveSaved(path: string, options?: NavigateOptions) {
    const { state, location, proceed } = latest.current;
    if (state === "blocked" && createPath(location) !== path) return proceed();
    leaveAnyway(path, options);
  }

  return { leaveAnyway, leaveSaved };
}
