import { useState, type ReactNode } from "react";
import QuestionSheet, { type Question } from "./QuestionSheet";

/** Asks in a sheet. `onYes` works with what was on the screen when it was asked. */
export type Ask = (question: Question & { onYes: () => void }) => void;

/**
 * A page's own question. `sheet` goes somewhere in the page. A page that can go on to show something else says what it is
 * `about`: a question about what was there before is dropped.
 */
export function useQuestion(about?: string): { ask: Ask; open: boolean; sheet: ReactNode } {
  const [asked, setAsked] = useState<(Parameters<Ask>[0] & { about?: string }) | null>(null);
  const open = asked !== null && asked.about === about;
  return {
    ask: (question) => setAsked({ ...question, about }),
    open,
    sheet: open && (
      <QuestionSheet
        question={asked}
        onNo={() => setAsked(null)}
        onYes={() => {
          setAsked(null);
          asked.onYes();
        }}
      />
    ),
  };
}
