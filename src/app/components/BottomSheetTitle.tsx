import { CloseIcon } from "./Icons";

/** The top of a sheet that has nothing to cancel: its title, with an X to close it. */
export default function BottomSheetTitle({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="row bottom-sheet-title">
      <h2>{title}</h2>
      <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
        <CloseIcon size={20} />
      </button>
    </div>
  );
}
