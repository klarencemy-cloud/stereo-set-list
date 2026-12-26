import { CheckIcon } from "./Icons";
import StageChoice from "./StageChoice";
import { STAGE_BACKGROUNDS, STAGE_COLOURS, clearStageColours, pickStageColour } from "./stageSettings";
import type { ShownBackground, StageBackground, StageColours } from "./stageSettings";
import { useMedia } from "./useMedia";

/** From this width on (as in styles.css) Automatic is beside the background, so the Tab key comes to it there. */
export const AUTOMATIC_BESIDE = "(min-width: 480px)";

const BACKGROUND_NAMES: Record<StageBackground, string> = { auto: "Auto", white: "White", black: "Black" };
const BACKGROUNDS = STAGE_BACKGROUNDS.map((value) => ({ value, text: BACKGROUND_NAMES[value] }));
const PART_NAMES = { lyrics: "Lyrics", chords: "Chords" };

/** Stage's Colours panel: the background, and the colours of the lyrics and chords on the one showing (`scheme`). */
export default function StageColoursPanel(props: { colours: StageColours; scheme: ShownBackground; onChange: (colours: StageColours) => void }) {
  const { colours, scheme, onChange } = props;
  const beside = useMedia(AUTOMATIC_BESIDE);
  const automatic = (
    <button type="button" className="btn stage-automatic" onClick={() => onChange(clearStageColours(colours, scheme))}>
      Automatic
    </button>
  );
  return (
    <div className="stage-panel stage-colours" role="region" aria-label="Colours">
      <div className="stage-background">
        <span>Background</span>
        <StageChoice label="Background" options={BACKGROUNDS} value={colours.background} onChoose={(background) => onChange({ ...colours, background })} />
      </div>
      {beside && automatic}
      {(["lyrics", "chords"] as const).map((which) => (
        <div key={which} className="stage-swatches" role="group" aria-label={`${PART_NAMES[which]} colour`}>
          <span>{PART_NAMES[which]}</span>
          {STAGE_COLOURS.map((c) => (
            <button
              key={c.value}
              type="button"
              className={`stage-swatch${c.whiteTick ? " stage-swatch-white-tick" : ""}`}
              aria-label={c.name}
              aria-pressed={colours[scheme][which] === c.value}
              onClick={() => onChange(pickStageColour(colours, scheme, which, c.value))}
            >
              <i style={{ background: c.value }}>
                <CheckIcon size={18} />
              </i>
            </button>
          ))}
        </div>
      ))}
      {!beside && automatic}
    </div>
  );
}
