import { useState, type ReactNode } from "react";
import QuestionSheet, { type Question } from "./QuestionSheet";

/** `onYes` works with what was on the screen when it was asked. */
type Asked = Question & { onYes: () => void; onNo?: () => void };

/** Asks in a sheet. A page asks one thing at a time: a new question takes the place of the one that is open. */
export type Ask = (question: Asked) => void;

/**
 * A page's own question. `sheet` goes somewhere in the page. A page that can go on to show something else says what it is
 * `about`: a question about what was there before is dropped.
 */
export function useQuestion(about?: string): { ask: Ask; open: boolean; sheet: ReactNode } {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [askedAbout, setAskedAbout] = useState(about);
  if (askedAbout !== about) {
    setAskedAbout(about);
    setAsked(null);
  }

  function close(then?: () => void) {
    setAsked(null);
    then?.();
  }

  return {
    ask: setAsked,
    open: asked !== null,
    sheet: asked && (
      <QuestionSheet key={asked.title} question={asked} onNo={() => close(asked.onNo)} onYes={() => close(asked.onYes)} />
    ),
  };
}
