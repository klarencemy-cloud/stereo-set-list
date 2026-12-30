import type { ReactNode } from "react";

type Props =
  | {
      /** What the ring says, for a screen reader: it reads this and not what is drawn inside. Without it, the ring is only to look at. */
      label?: string;
      progress?: undefined;
      /** Drawn in the middle: a number in <b>, with words under it in <small>, an icon or a letter. */
      children?: ReactNode;
    }
  /** A ring that fills up. */
  | {
      label: string;
      /** From 0 (empty) to 1 (full). */
      progress: number;
      /** Drawn in the middle. */
      children?: (percent: number) => ReactNode;
    };

/** The logo's broken ring, around a number, or filling up. Its size is the --ring of what it is in. */
export default function Ring(props: Props) {
  const { label } = props;
  if (props.progress === undefined) {
    return (
      <div className="ring" role={label && "img"} aria-label={label} aria-hidden={label ? undefined : true}>
        <svg viewBox="38 38 438 438" aria-hidden="true" focusable="false">
          <path className="ring-line" strokeWidth="32" d="M226 60A200 200 0 0 0 176 440M357 85A200 200 0 0 1 220 456" />
        </svg>
        <div className="ring-in">{props.children}</div>
      </div>
    );
  }
  // 100 only when it is all there: 99.6% isn't.
  const { progress } = props;
  const percent = progress >= 1 ? 100 : Math.min(99, Math.round(Math.max(0, progress || 0) * 100));
  // Each half of the circle is a line of 44 with a gap of 6; what is filled skips the gaps.
  const first = Math.min(percent, 50) * 0.88;
  const second = Math.max(percent - 50, 0) * 0.88;
  const circle = "M50 8A42 42 0 0 1 50 92A42 42 0 0 1 50 8";
  return (
    <div className="ring" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <g strokeWidth="9" transform="rotate(20 50 50)">
          <path className="ring-track" pathLength={100} strokeDasharray="44 6" d={circle} />
          <path className="ring-line ring-fill" pathLength={100} strokeDasharray={`${first} ${50 - first} ${second} 200`} d={circle} />
        </g>
      </svg>
      <div className="ring-in">{props.children?.(percent)}</div>
    </div>
  );
}
