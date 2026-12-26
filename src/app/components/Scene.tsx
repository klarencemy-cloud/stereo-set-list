import type { ReactNode } from "react";
import Ring from "./Ring";

/** The crowd, 800 wide and 240 high: the middle of each head. */
const BACK = [[4, 91], [54, 84], [106, 78], [150, 89], [200, 89], [249, 85], [296, 90], [346, 73], [407, 87], [454, 84], [498, 78], [549, 76], [603, 89], [656, 91], [700, 88], [751, 91], [803, 77]];
const FRONT = [[-6, 119], [76, 125], [137, 140], [196, 134], [263, 123], [334, 141], [404, 116], [462, 138], [529, 135], [598, 142], [664, 132], [731, 137], [789, 126]];
const BACK_ARMS = "M84 108l-7-27 4-30M272 115l8-27-4-30M274 120l-7-27 4-30M572 106l8-27-4-30M678 118l-7-27 4-30";
const FRONT_ARMS = "M106 165l10-36-5-40M233 163l-10-36 5-40M492 178l10-36-5-40M634 172l-10-36 5-40";

/** How much further along a row starts again: past the 800, with the usual room between two heads. */
const REPEAT = 855;

/** Heads, and shoulders that go on to the bottom. */
const people = (heads: number[][], size: number) =>
  heads
    .map(([x, y]) => {
      const head = `M${x - 20 * size} ${y}a${20 * size} ${23 * size} 0 1 1 ${40 * size} 0a${20 * size} ${23 * size} 0 1 1 ${-40 * size} 0`;
      const shoulders = `M${x - 38 * size} 240V${y + 38 * size}q0 ${-20 * size} ${26 * size} ${-20 * size}h${24 * size}q${26 * size} 0 ${26 * size} ${20 * size}V240z`;
      return head + shoulders;
    })
    .join("");

function Row({ heads, arms, size, opacity }: { heads: number[][]; arms: string; size: number; opacity: number }) {
  return (
    <g opacity={opacity}>
      {[-REPEAT, 0, REPEAT].map((x) => (
        <g key={x} transform={`translate(${x})`}>
          <path d={people(heads, size)} />
          <path d={arms} fill="none" stroke="currentColor" strokeWidth={14 * size} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ))}
    </g>
  );
}

/** A stage with its lights and a crowd, and the logo's ring in the middle. `over` comes after them, for the stylesheet
 *  to lay over all of it. A screen reader reads `line`, and whatever `over` gives it to read. */
export default function Scene({ inRing, line, over }: { inRing: ReactNode; line?: string; over?: ReactNode }) {
  return (
    <div className="scene deep">
      <svg className="scene-lights" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M8 0h5l52 100H22zM92 0h-5L35 100h43z" />
        <path d="M47 0h6l34 100H13z" />
      </svg>
      <Ring>{inRing}</Ring>
      {line && <p>{line}</p>}
      <svg className="scene-crowd" viewBox="0 0 800 240" preserveAspectRatio="xMidYMin slice" fill="currentColor" aria-hidden="true" focusable="false">
        <Row heads={BACK} arms={BACK_ARMS} size={0.75} opacity={0.45} />
        <Row heads={FRONT} arms={FRONT_ARMS} size={1} opacity={0.9} />
      </svg>
      {over}
    </div>
  );
}
