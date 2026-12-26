import { useRef, type MouseEvent } from "react";
import BottomSheet from "./BottomSheet";

export interface Question {
  kind: keyof typeof KINDS;
  /** Ends in a question mark. */
  title: string;
  text?: string;
  /** On the button that does it. */
  yes: string;
}

/** The button that keeps everything comes first where something typed would be lost. */
const KINDS = {
  leave: { no: "Keep editing", noLook: "btn primary", yesLook: "btn danger", noFirst: true, sideBySide: false },
  throwAway: { no: "Keep editing", noLook: "btn", yesLook: "btn danger full", noFirst: true, sideBySide: true },
  delete: { no: "Cancel", noLook: "btn", yesLook: "btn danger full", noFirst: false, sideBySide: false },
  replace: { no: "Cancel", noLook: "btn", yesLook: "btn primary", noFirst: false, sideBySide: false },
};

/** The second tap of a double tap comes within this many milliseconds. */
const DOUBLE_TAP = 400;

/** Asks before something is lost. Escape and a press beside it mean no. */
export default function QuestionSheet({ question, onYes, onNo }: { question: Question; onYes: () => void; onNo: () => void }) {
  const { title, text, yes } = question;
  const { no, noLook, yesLook, noFirst, sideBySide } = KINDS[question.kind];
  const openedAt = useRef(performance.now());

  // A double tap on what asked can land here, where nobody read the question yet. A key press has no `detail`.
  function sayYes(e: MouseEvent) {
    if (e.detail === 0 || performance.now() - openedAt.current > DOUBLE_TAP) onYes();
  }

  const buttons = [
    <button key="yes" type="button" className={yesLook} onClick={sayYes}>
      {yes}
    </button>,
    <button key="no" type="button" className={noLook} onClick={onNo}>
      {no}
    </button>,
  ];
  if (noFirst) buttons.reverse();

  return (
    <BottomSheet title={title} heading={<h2>{title}</h2>} text={text} className="action-sheet question-sheet" onClose={onNo}>
      {sideBySide ? <div className="row">{buttons}</div> : buttons}
    </BottomSheet>
  );
}
