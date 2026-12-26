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

/**
 * Asks before something is lost, and closes with the answer: the page then does it. Escape and a press beside it mean no.
 * A question that stays open while the server answers is an `ActionSheet`.
 */
export default function QuestionSheet({ question, onYes, onNo }: { question: Question; onYes: () => void; onNo: () => void }) {
  const { title, text, yes } = question;
  const { no, noLook, yesLook, noFirst, sideBySide } = KINDS[question.kind];

  const buttons = [
    <button key="yes" type="button" className={yesLook} onClick={onYes}>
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
