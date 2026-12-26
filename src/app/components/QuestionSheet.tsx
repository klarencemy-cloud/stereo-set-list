import BottomSheet from "./BottomSheet";

export interface Question {
  kind: keyof typeof KINDS;
  /** Ends in a question mark. */
  title: string;
  text?: string;
  /** On the button that does it. */
  yes: string;
}

/**
 * `losesEdits`: "Keep editing" comes first, instead of "Cancel" last. Leaving is often a slip, so there staying is the main
 * button. Throwing away was chosen with a button that says so: its two answers weigh the same, and stand side by side.
 */
const KINDS = {
  leave: { losesEdits: true, noLook: "btn primary", yesLook: "btn danger", sideBySide: false },
  throwAway: { losesEdits: true, noLook: "btn", yesLook: "btn danger full", sideBySide: true },
  delete: { losesEdits: false, noLook: "btn", yesLook: "btn danger full", sideBySide: false },
  replace: { losesEdits: false, noLook: "btn", yesLook: "btn primary", sideBySide: false },
};

/**
 * Asks before something is lost, and closes with the answer: the page then does it. Escape and a press beside it mean no.
 * A question that stays open while the server answers is an `ActionSheet`.
 */
export default function QuestionSheet({ question, onYes, onNo }: { question: Question; onYes: () => void; onNo: () => void }) {
  const { title, text, yes } = question;
  const { losesEdits, noLook, yesLook, sideBySide } = KINDS[question.kind];

  const buttons = [
    <button key="yes" type="button" className={yesLook} onClick={onYes}>
      {yes}
    </button>,
    <button key="no" type="button" className={noLook} onClick={onNo} data-first-focus>
      {losesEdits ? "Keep editing" : "Cancel"}
    </button>,
  ];
  if (losesEdits) buttons.reverse();

  return (
    <BottomSheet title={title} heading={<h2>{title}</h2>} text={text} className="action-sheet question-sheet" onClose={onNo}>
      {sideBySide ? <div className="row">{buttons}</div> : buttons}
    </BottomSheet>
  );
}
