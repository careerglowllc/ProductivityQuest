import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import type { CommandEntry } from "@shared/command-center";
import { blockSpans, moveBlock, resolveBlockOrder, sameOrder } from "@/lib/command-block-order";
import { ReadingProgress, entryBlocks } from "./briefing";
import { scrollToId } from "./briefing-visuals";

// An entry's sections as a board you can rearrange: drag the grip (desktop) or use the arrows under "Rearrange" (phones).
// The order belongs to the entry and is saved on its own, a moment after the last move.
export function EntryBoard({ entry, onEdit, onLayoutChange }: { entry: CommandEntry; onEdit: () => void; onLayoutChange?: (id: string, order: string[]) => void }) {
  const reduced = useReducedMotion();
  const blocks = entryBlocks(entry, onEdit, reduced);
  const defaults = blocks.map(block => block.id);
  const [saved, setSaved] = useState<string[] | undefined>(entry.layout);
  const [arranging, setArranging] = useState(false);
  const [overId, setOverId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragFrom = useRef<string | null>(null);

  const order = resolveBlockOrder(saved, defaults);
  const byId = new Map(blocks.map(block => [block.id, block]));
  const ordered = order.map(id => byId.get(id)!);
  const spans = blockSpans(ordered);
  const custom = !sameOrder(order, defaults);

  const notify = useRef(onLayoutChange);
  notify.current = onLayoutChange;
  const pending = useRef<{ timer: number; order: string[] } | null>(null);
  const flush = () => {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    const { order: next } = pending.current;
    pending.current = null;
    notify.current?.(entry.id, next);
  };
  // A move made just before leaving the entry is still saved.
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (next: string[]) => {
    setSaved(next);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { order: next, timer: window.setTimeout(flush, 600) };
  };

  const moveTo = (from: string, to: string) => {
    if (from !== to) commit(moveBlock(order, order.indexOf(from), order.indexOf(to)));
  };
  // The moved block can land off screen, so bring it back into view.
  const nudge = (id: string, delta: -1 | 1) => {
    const at = order.indexOf(id);
    commit(moveBlock(order, at, at + delta));
    window.setTimeout(() => document.querySelector(`[data-block="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" }), 60);
  };
  const endDrag = () => { dragFrom.current = null; setDraggingId(null); setOverId(null); };

  let numbered = 0;
  const jumps = ordered.filter(block => block.jump);
  return <>
    {entry.briefing && <ReadingProgress />}
    {jumps.length > 0 && <nav className="cc-jump" aria-label="Jump to a section">{jumps.map(block => <button type="button" key={block.id} onClick={() => scrollToId(block.jump!.anchor, reduced)}>{block.jump!.label}</button>)}</nav>}
    <div className="cc-board-bar">
      <span className="cc-muted">{arranging ? "Use the arrows to move a section up or down." : "Drag the grip on any section to rearrange this entry."}</span>
      <div className="cc-actions">
        {custom && <button type="button" className="cc-button" data-testid="cc-reset-order" onClick={() => commit([])}>Reset order</button>}
        <button type="button" className="cc-button" aria-pressed={arranging} data-testid="cc-rearrange" onClick={() => setArranging(value => !value)}>{arranging ? "Done" : "Rearrange"}</button>
      </div>
    </div>
    <div className={`cc-board-grid cc-board ${arranging ? "arranging" : ""}`}>
      {ordered.map((block, i) => {
        const number = block.numbered ? String(++numbered).padStart(2, "0") : undefined;
        return <div key={block.id} data-block={block.id}
          className={`cc-block cc-block-${spans.get(block.id)} ${overId === block.id && draggingId !== block.id ? "cc-drop-target" : ""} ${draggingId === block.id ? "cc-dragging" : ""}`}
          onDragOver={e => { if (dragFrom.current) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOverId(block.id); } }}
          onDrop={e => { e.preventDefault(); if (dragFrom.current) moveTo(dragFrom.current, block.id); endDrag(); }}>
          <div className="cc-block-tools">
            {arranging && <>
              <button type="button" aria-label={`Move ${block.label} up`} disabled={i === 0} onClick={() => nudge(block.id, -1)}><ChevronUp size={15} /></button>
              <button type="button" aria-label={`Move ${block.label} down`} disabled={i === ordered.length - 1} onClick={() => nudge(block.id, 1)}><ChevronDown size={15} /></button>
            </>}
            <button type="button" className="cc-grip" draggable aria-label={`Drag to move ${block.label}`} title="Drag to rearrange"
              onDragStart={e => {
                dragFrom.current = block.id; setDraggingId(block.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", block.id);
                const panel = e.currentTarget.closest("[data-block]");
                if (panel) e.dataTransfer.setDragImage(panel, 24, 24);
              }}
              onDragEnd={endDrag}>
              <GripVertical aria-hidden size={15} /><GripVertical aria-hidden size={15} style={{ marginLeft: -9 }} />
            </button>
          </div>
          {block.render(number)}
        </div>;
      })}
    </div>
  </>;
}
