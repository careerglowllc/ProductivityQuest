import type { DragEvent, ReactNode } from "react";
import { GripVertical } from "lucide-react";

/**
 * One side-menu button that can be moved. Hovering or focusing it shows a six-dot grip at its right edge: drag the grip
 * to a new place in its list, or press the up and down arrow keys while it has focus. The parent decides where a drop
 * can land and what the order becomes; this only draws the row and reports what the person did.
 */
export function ReorderableNavRow({
  label, collapsed = false, dragging = false, dropTarget = false,
  onDragStart, onDragEnd, onDragOver, onDrop, onMove, children,
}: {
  label: string;
  /** The slim icon rail has no room for the grip; widen the menu to rearrange. */
  collapsed?: boolean;
  dragging?: boolean;
  /** This is where the dragged button would land. */
  dropTarget?: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onMove: (delta: -1 | 1) => void;
  children: ReactNode;
}) {
  return (
    <div
      data-nav-row
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={`group/nav relative rounded-lg ${dragging ? "opacity-40" : ""} ${
        dropTarget ? "after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:ring-2 after:ring-[var(--dash-violet)]" : ""
      }`}
    >
      {children}
      {!collapsed && (
        <button
          type="button"
          draggable
          aria-label={`Drag to move ${label}`}
          title="Drag to reorder, or press the up and down arrow keys"
          className="dash-focus absolute right-1.5 top-1/2 grid h-7 w-6 -translate-y-1/2 cursor-grab place-items-center rounded-md text-[var(--dash-muted-2)] opacity-0 transition-opacity hover:text-[var(--dash-ink)] focus-visible:opacity-100 group-hover/nav:opacity-100 active:cursor-grabbing"
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", label);
            const row = event.currentTarget.closest("[data-nav-row]");
            if (row) event.dataTransfer.setDragImage(row, 24, 20);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const grip = event.currentTarget;
            onMove(event.key === "ArrowUp" ? -1 : 1);
            // Moving the row can drop focus; put it back on the grip so the key can be pressed again.
            requestAnimationFrame(() => grip.focus());
          }}
        >
          <GripVertical aria-hidden className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
