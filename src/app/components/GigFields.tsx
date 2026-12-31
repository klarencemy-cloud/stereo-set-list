import { useId, useRef, type ReactNode, type Ref } from "react";
import { wrongBoxes, type GigDetails } from "../gigForm";
import { pressUnless } from "../off";
import { GigTimePlaceFields } from "./GigTimePlace";
import SaveNotice from "./SaveNotice";
import { useIntoSight } from "./useIntoSight";

interface Props {
  value: GigDetails;
  onChange: (value: GigDetails) => void;
  /** The first day the gig can be on, where there is one. */
  from?: string;
  nameBox?: Ref<HTMLInputElement>;
  /** Hidden, with all that was entered: its time wheel is closed by then. */
  away?: boolean;
  /** Goes between the boxes and the buttons. */
  children?: ReactNode;
  /** Why it wasn't saved. `times` tells the same words, said again, apart. */
  problem: { error: string; times: number };
  /** A bandmate's newer version, which Reload shows. */
  conflict?: unknown;
  onReload?: () => void;
  reloadOff?: boolean;
  /** What the button that saves says. */
  save: string;
  saveOff: boolean;
  /** It is on its way: Cancel and Reload are off. */
  saving: boolean;
  onCancel: () => void;
}

/**
 * The boxes and buttons of a form about a gig. What went wrong stands above the buttons and comes into sight with them.
 * A box that it is about is marked and tied to it until that is put right.
 */
export default function GigFields({ value, onChange, from, nameBox, away, children, problem, conflict, onReload = () => {}, reloadOff, save, saveOff, saving, onCancel }: Props) {
  const problemId = useId();
  const notice = useRef<HTMLDivElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  // What went wrong last stays until the next answer: gone at a press, it would move the buttons from under the finger.
  const last = useRef({ problem, conflict });
  if (problem.error || !saving) last.current = { problem, conflict };
  const said = last.current;
  const { error, times } = said.problem;
  useIntoSight([error], times, [buttons, notice]);
  const wrong = wrongBoxes(error, value, from);
  const marked = (isWrong: boolean) => (isWrong ? { "aria-invalid": true, "aria-describedby": problemId } : {});

  return (
    <div className="gig-fields">
      <label className="field">
        Name
        <input ref={nameBox} className="input" {...marked(wrong.name)} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </label>
      <label className="field">
        Date
        <input className="input" type="date" min={from} {...marked(wrong.date)} value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
      </label>
      {/* Not hidden but gone, so that its wheel is closed: that loses its place, and with it the time, while hidden. */}
      {!away && <GigTimePlaceFields value={value} onChange={(timePlace) => onChange({ ...value, ...timePlace })} />}
      {children}
      {/* A new one each time, or a screen reader wouldn't say the same words again. */}
      <SaveNotice key={times} id={problemId} box={notice} error={error} conflict={said.conflict} onReload={onReload} busy={reloadOff || saving} />
      <div className="row" ref={buttons}>
        <button type="button" className="btn" {...pressUnless(saving, onCancel)}>Cancel</button>
        {/* Off, a press still reaches the form, which has to say no: so does Enter in a box. */}
        <button type="submit" className="btn primary" aria-disabled={saveOff || undefined}>{save}</button>
      </div>
    </div>
  );
}
