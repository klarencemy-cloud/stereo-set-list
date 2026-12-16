import { useSetting } from "./deviceSetting";

export const FONT_SIZES = [13, 15, 17, 20, 24, 28] as const;
export const DEFAULT_FONT_SIZE = 15;
export const FONT_SIZE_KEY = "stereo-set:sheet-font-size";

const isFontSize = (v: unknown) => (FONT_SIZES as readonly unknown[]).includes(v);

/** The chord sheet's text size on this device, remembered between visits. */
export function useFontSize(): {
  size: number;
  smaller: () => void;
  bigger: () => void;
  canShrink: boolean;
  canGrow: boolean;
} {
  // Saved as the bare number ("15"), which is also its JSON, so sizes saved before this read the same.
  const [size, setSize] = useSetting<number>(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize);
  const idx = (FONT_SIZES as readonly number[]).indexOf(size);

  function step(delta: number) {
    setSize(FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, idx + delta))]);
  }

  return {
    size,
    smaller: () => step(-1),
    bigger: () => step(1),
    canShrink: idx > 0,
    canGrow: idx < FONT_SIZES.length - 1,
  };
}
