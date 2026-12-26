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
 * `stayFirst`: "Keep editing" comes first, instead of "Cancel" last. Leaving is often a slip, so there staying is the main
 * button.
 */
const KINDS = {
  leave: { stayFirst: true, noLook: "btn primary", yesLook: "btn danger", sideBySide: false },
  throwAway: { stayFirst: true, noLook: "btn", yesLook: "btn danger full", sideBySide: true },
  delete: { stayFirst: false, noLook: "btn", yesLook: "btn danger full", sideBySide: false },
  replace: { stayFirst: false, noLook: "btn", yesLook: "btn primary", sideBySide: false },
};

/**
 * Asks before something is lost, and closes with the answer: the page then does it. Escape and a press beside it mean no.
 * A question that stays open while the server answers is an `ActionSheet`.
 */
export default function QuestionSheet({ question, onYes, onNo }: { question: Question; onYes: () => void; onNo: () => void }) {
  const { title, text, yes } = question;
  const { stayFirst, noLook, yesLook, sideBySide } = KINDS[question.kind];

  const yesButton = (
    <button key="yes" type="button" className={yesLook} onClick={onYes}>
      {yes}
    </button>
  );
  const noButton = (
    <button key="no" type="button" className={noLook} onClick={onNo} data-first-focus>
      {stayFirst ? "Keep editing" : "Cancel"}
    </button>
  );
  const buttons = stayFirst ? [noButton, yesButton] : [yesButton, noButton];

  return (
    <BottomSheet title={title} heading={<h2>{title}</h2>} text={text} className="action-sheet question-sheet" ignoreDoubleTap onClose={onNo}>
      {sideBySide ? <div className="row">{buttons}</div> : buttons}
    </BottomSheet>
  );
}
