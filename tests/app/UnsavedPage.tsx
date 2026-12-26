import type { ReactNode } from "react";
import { useQuestion } from "../../src/app/components/useQuestion";
import { useUnsavedChanges } from "../../src/app/components/useUnsavedChanges";

/** The least a page with unsaved changes needs to ask about leaving it. */
export function UnsavedPage({ unsaved = true, children }: { unsaved?: boolean; children?: ReactNode }) {
  const question = useQuestion();
  useUnsavedChanges(unsaved, question.ask);
  return <>{children}{question.sheet}</>;
}
