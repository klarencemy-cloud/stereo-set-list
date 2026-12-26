import { useRef, useState, type ReactNode } from "react";
import QuestionSheet, { type Question } from "./QuestionSheet";
import { useAboutChange } from "./useAboutChange";

/**
 * `onYes` works with what was on the screen when it was asked. `onNo` isn't called for a question that goes without an
 * answer: another took its place, or it was taken back or dropped.
 */
type Asked = Question & { onYes: () => void; onNo?: () => void };

/**
 * Asks in a sheet. A page asks one thing at a time: a new question takes the place of the one that is open. Returns what
 * takes the question back, for when nothing is left to ask about.
 */
export type Ask = (question: Asked) => () => void;

/**
 * A page's own question. The page must show `sheet`: without it a question waits for an answer nobody can give. A page that
 * can go on to show something else says what it is `about`: a question about what was there before is dropped.
 */
export function useQuestion(about?: string): { ask: Ask; open: boolean; sheet: ReactNode } {
  const [asked, setAsked] = useState<Asked | null>(null);
  /** Makes each question a sheet of its own: it takes the focus and ignores a double tap anew. */
  const count = useRef(0);
  useAboutChange(about, () => setAsked(null));

  function ask(question: Asked) {
    count.current++;
    setAsked(question);
    return () => setAsked((now) => (now === question ? null : now));
  }

  function close(then?: () => void) {
    setAsked(null);
    then?.();
  }

  return {
    ask,
    open: asked !== null,
    sheet: asked && (
      <QuestionSheet key={count.current} question={asked} onNo={() => close(asked.onNo)} onYes={() => close(asked.onYes)} />
    ),
  };
}
