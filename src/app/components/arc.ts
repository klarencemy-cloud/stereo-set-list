/** Of a ring, as the tuner's dial and the metronome's beats draw it: around the middle of a square of 400. Degrees go clockwise from the top. */
export function pointOn(radius: number, degrees: number): string {
  const angle = (degrees * Math.PI) / 180;
  return `${(200 + radius * Math.sin(angle)).toFixed(1)} ${(200 - radius * Math.cos(angle)).toFixed(1)}`;
}

/** The part of the ring from one place to another, as an SVG path. */
export const arc = (radius: number, from: number, to: number) =>
  `M${pointOn(radius, from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${pointOn(radius, to)}`;
