import { useRef, type ReactNode } from "react";
import { usePanelFocus } from "./usePanelFocus";

interface Props {
  title: string;
  /** Which sheet it is, for its look. */
  className: string;
  /** Hides the page behind it, instead of only darkening it. */
  solid?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/** A sheet over the page. Pressing beside it or Escape closes it; its title and its button to close are among `children`. */
export default function Sheet({ title, className, solid = false, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, true, onClose);
  return (
    <>
      <div className={solid ? "sheet-backdrop solid" : "sheet-backdrop"} onClick={onClose} />
      <div className={`bottom-sheet ${className}`} ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        {children}
      </div>
    </>
  );
}
