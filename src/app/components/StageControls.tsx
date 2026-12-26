import { useRef } from "react";
import type { ReactNode } from "react";
import { STAGE_MODES } from "../../shared/stage";
import type { StageMode } from "../../shared/stage";
import { ChevronUpIcon, DownloadIcon } from "./Icons";
import { StageCount } from "./StageSlide";

/** What is open over stage's bar, one at a time. A wide screen has Stage tools in the bar, so there `tools` counts as closed. */
export type StageOpen = "tools" | "colours" | "save" | "notes";

const MODE_NAMES: Record<StageMode, string> = { lyrics: "Lyrics", both: "Both", chords: "Chords" };

/** From this width on (as in styles.css) the bar has room for Stage tools. */
export const TOOLS_IN_BAR = "(min-width: 1040px)";

export const STAGE_CONTROLS = ".stage-controls";

/** What the button that opens Stage tools is called while one of these is open: it closes that one. */
const OPENER_NAMES = { tools: "Stage tools", colours: "Colours", save: "Save" };

export interface StageToolsProps {
  mode: StageMode;
  onMode: (mode: StageMode) => void;
  columns: 1 | 2;
  /** False when no part of a song is showing. */
  canChooseColumns: boolean;
  onColumns: (n: 1 | 2) => void;
  /** Null when the text is fitted to the screen. */
  textSize: number | null;
  /** The next size down and up; null at either end. */
  smaller: number | null;
  bigger: number | null;
  onTextSize: (px: number | null) => void;
  canSave: boolean;
}

function StageTools({ open, onPanel, ...tools }: StageToolsProps & { open: StageOpen | null; onPanel: (panel: "colours" | "save") => void }) {
  const { mode, onMode, columns, canChooseColumns, onColumns, textSize, smaller, bigger, onTextSize, canSave } = tools;
  return (
    <div className="stage-tools">
      <div className="seg stage-show" role="group" aria-label="Show">
        {STAGE_MODES.map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => onMode(m)}>
            {MODE_NAMES[m]}
          </button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Columns">
        {([1, 2] as const).map((n) => (
          <button
            key={n}
            type="button"
            aria-label={n === 1 ? "1 column" : "2 columns"}
            aria-pressed={columns === n}
            disabled={!canChooseColumns}
            onClick={() => onColumns(n)}
          >
            {`${n} col`}
          </button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Text size">
        <button type="button" aria-label="Smaller text" disabled={smaller === null} onClick={() => onTextSize(smaller)}>
          {"A\u2212"}
        </button>
        <button type="button" aria-label="Fit text to the screen" aria-pressed={textSize === null} onClick={() => onTextSize(null)}>
          Fit
        </button>
        <button type="button" aria-label="Bigger text" disabled={bigger === null} onClick={() => onTextSize(bigger)}>
          A+
        </button>
      </div>
      <button type="button" className="btn" aria-expanded={open === "colours"} data-panel-toggle onClick={() => onPanel("colours")}>
        <span className="stage-dots" aria-hidden="true">
          <i />
          <i />
        </span>
        Colours
      </button>
      <button type="button" className="btn" aria-expanded={open === "save"} disabled={!canSave} onClick={() => onPanel("save")}>
        <DownloadIcon size={18} />
        Save
      </button>
    </div>
  );
}

/**
 * Stage's controls, in one block at the bottom of the screen: the bar that is always there, and above it Stage tools
 * (on a wide screen they are in the bar) or the open panel (`children`).
 */
export default function StageControls(props: {
  at: number;
  of: number;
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
  const toggle = (what: StageOpen) => onOpen(open === what ? null : what);
  const toolsShown = (
    <StageTools
      {...tools}
      open={open}
      onPanel={(panel) => {
        toggle(panel);
        // The button pressed goes with Stage tools; the one that takes its name has the focus from here.
        toolsButton.current?.focus();
      }}
    />
  );
  /** What is open above the bar by the Stage tools button. */
  const opened = open === "notes" ? null : open;
  return (
    <div className="stage-controls deep">
      {!toolsInBar && open === "tools" && toolsShown}
      {children}
      <div className="stage-bar">
        <StageCount at={at} of={of} className="stage-count" />
        {toolsInBar && toolsShown}
        <button type="button" className="btn stage-notes-btn" aria-pressed={open === "notes"} disabled={!canWriteNotes} onClick={() => toggle("notes")}>
          Notes
        </button>
        {!toolsInBar && (
          <button
            type="button"
            ref={toolsButton}
            className="btn stage-tools-btn"
            aria-expanded={opened !== null}
            data-panel-toggle
            onClick={() => onOpen(opened ? null : "tools")}
          >
            {OPENER_NAMES[opened ?? "tools"]}
            <ChevronUpIcon size={16} />
          </button>
        )}
        <button type="button" className="btn stage-exit-btn" aria-label="Exit stage" onClick={onExit}>
          Exit
        </button>
      </div>
    </div>
  );
}
