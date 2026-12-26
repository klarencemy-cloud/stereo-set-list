import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { STAGE_MODES } from "../../shared/stage";
import type { StageMode } from "../../shared/stage";
import { ChevronUpIcon, DownloadIcon } from "./Icons";
import StageChoice from "./StageChoice";
import { StageCount } from "./StageSlide";
import { STAGE_CONTROLS_CLASS } from "./useStageIdle";

/** What is open over stage's bar, one at a time. */
export type StageOpen = "tools" | "colours" | "save" | "notes";

const MODE_NAMES: Record<StageMode, string> = { lyrics: "Lyrics", both: "Both", chords: "Chords" };
const MODES = STAGE_MODES.map((value) => ({ value, text: MODE_NAMES[value] }));
const COLUMNS = ([1, 2] as const).map((value) => ({ value, text: `${value} col`, name: value === 1 ? "1 column" : "2 columns" }));

/** From this width on (as in styles.css) the bar has room for Stage tools. */
export const TOOLS_IN_BAR = "(min-width: 1040px)";

/** What is opened with a button, by that button's name. While one is open the Stage tools button has its name too, and closes it. */
const OPENER_NAMES = { tools: "Stage tools", colours: "Colours", save: "Save" };

interface StageToolsProps {
  mode: StageMode;
  onMode: (mode: StageMode) => void;
  /** `onChoose` is null when no part of a song is showing. */
  columns: { count: 1 | 2; onChoose: ((n: 1 | 2) => void) | null };
  textSize: {
    fitted: boolean;
    /** The next size down and up; null at either end. */
    smaller: number | null;
    bigger: number | null;
    /** Null fits the text to the screen. */
    onChoose: (px: number | null) => void;
  };
  canSave: boolean;
}

function StageTools(props: StageToolsProps & { open: StageOpen | null; onPanel: (panel: "colours" | "save") => void }) {
  const { mode, onMode, columns, textSize, canSave, open, onPanel } = props;
  return (
    <div className="stage-tools">
      <StageChoice label="Show" options={MODES} value={mode} onChoose={onMode} className="stage-show" />
      <StageChoice label="Columns" options={COLUMNS} value={columns.count} onChoose={columns.onChoose} />
      <div className="seg" role="group" aria-label="Text size">
        <button type="button" aria-label="Smaller text" disabled={textSize.smaller === null} onClick={() => textSize.onChoose(textSize.smaller)}>
          {"A\u2212"}
        </button>
        <button type="button" aria-label="Fit text to the screen" aria-pressed={textSize.fitted} onClick={() => textSize.onChoose(null)}>
          Fit
        </button>
        <button type="button" aria-label="Bigger text" disabled={textSize.bigger === null} onClick={() => textSize.onChoose(textSize.bigger)}>
          A+
        </button>
      </div>
      <button type="button" className="btn" aria-expanded={open === "colours"} data-panel-toggle onClick={() => onPanel("colours")}>
        <span className="stage-dots" aria-hidden="true">
          <i />
          <i />
        </span>
        {OPENER_NAMES.colours}
      </button>
      <button type="button" className="btn" aria-expanded={open === "save"} disabled={!canSave} onClick={() => onPanel("save")}>
        <DownloadIcon size={18} />
        {OPENER_NAMES.save}
      </button>
    </div>
  );
}

/**
 * Stage's controls, in one block at the bottom of the screen: the bar that is always there, and above it Stage tools
 * (on a wide screen they are in the bar) or the open panel (`children`). The bar comes first here, so the Tab key
 * goes on from the bar into what it opened; styles.css draws the bar below.
 */
export default function StageControls(props: {
  at: number;
  of: number;
  /** Never `tools` on a wide screen, which has them in the bar. */
  open: StageOpen | null;
  onOpen: (open: StageOpen | null) => void;
  canWriteNotes: boolean;
  onExit: () => void;
  tools: StageToolsProps;
  toolsInBar: boolean;
  children: ReactNode;
}) {
  const { at, of, open, onOpen, canWriteNotes, onExit, tools, toolsInBar, children } = props;
  const toolsButton = useRef<HTMLButtonElement>(null);
  const notesButton = useRef<HTMLButtonElement>(null);
  const writingNotes = open === "notes";
  const wasWriting = useRef(writingNotes);
  // Done and Delete go away with the note, and leave the keyboard nowhere.
  useEffect(() => {
    if (wasWriting.current && !writingNotes && document.activeElement === document.body) notesButton.current?.focus();
    wasWriting.current = writingNotes;
  }, [writingNotes]);
  const toggle = (what: StageOpen) => onOpen(open === what ? null : what);
  const stageTools = (
    <StageTools
      {...tools}
      open={open}
      onPanel={(panel) => {
        toggle(panel);
        // On a narrow screen Stage tools close, and the button just pressed with them: the focus goes to the Stage
        // tools button, which now has that button's name.
        toolsButton.current?.focus();
      }}
    />
  );
  /** What a press on the Stage tools button closes; null when it opens Stage tools. */
  const toClose = writingNotes ? null : open;
  return (
    <div className={`${STAGE_CONTROLS_CLASS} deep`}>
      <div className="stage-bar">
        <StageCount at={at} of={of} className="stage-count" />
        {toolsInBar && stageTools}
        <button
          type="button"
          ref={notesButton}
          className="btn stage-notes-btn"
          aria-pressed={writingNotes}
          disabled={!canWriteNotes}
          onClick={() => toggle("notes")}
        >
          Notes
        </button>
        {!toolsInBar && (
          <button
            type="button"
            ref={toolsButton}
            className="btn stage-tools-btn"
            aria-expanded={toClose !== null}
            data-panel-toggle
            onClick={() => onOpen(toClose ? null : "tools")}
          >
            {OPENER_NAMES[toClose ?? "tools"]}
            <ChevronUpIcon size={16} />
          </button>
        )}
        <button type="button" className="btn stage-exit-btn" aria-label="Exit stage" onClick={onExit}>
          Exit
        </button>
      </div>
      {open === "tools" && stageTools}
      {children}
    </div>
  );
}
