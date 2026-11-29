import type { ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

/**
 * One row of a list reordered by dragging (a setlist, a song's reference videos). Only the handle starts
 * a drag, so the page can still scroll by swiping elsewhere. Goes inside a dnd-kit SortableContext.
 */
export default function SortableRow({
  id,
  dragLabel,
  disabled,
  className = "",
  children,
}: {
  id: string;
  dragLabel: string;
  disabled: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 };
  return (
    <li ref={setNodeRef} style={style}>
      <div className={`list-row editing ${className}`}>
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="drag-handle"
          aria-label={dragLabel}
          disabled={disabled}
          {...attributes}
          {...listeners}
        >
          <span aria-hidden="true">{"⠿"}</span>
        </button>
        {children}
      </div>
    </li>
  );
}
