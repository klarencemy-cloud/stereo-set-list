import { forwardRef } from "react";
import { pressUnless } from "../off";

interface Props {
  /** What a screen reader calls it. */
  label: string;
  /** As far as it goes. */
  atLimit: boolean;
  onStep: () => void;
  children: string;
}

/** A − or +. Never `disabled`: the press that reaches the limit would take the keyboard's place on the page away. */
export default forwardRef<HTMLButtonElement, Props>(function StepButton({ label, atLimit, onStep, children }, ref) {
  return (
    <button ref={ref} type="button" className="btn step" aria-label={label} {...pressUnless(atLimit, onStep)}>
      {children}
    </button>
  );
});
