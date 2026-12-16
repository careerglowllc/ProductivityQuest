import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronUp, ChevronsDownUp, ChevronsUpDown, GripVertical, Pencil, Trash2 } from "lucide-react";
import type { CommandEntry } from "@shared/command-center";
import { blockSpans, moveBlock, resolveBlockOrder, sameOrder } from "@/lib/command-block-order";
import { ReadingProgress, entryBlocks } from "./briefing";
import { scrollToId } from "./briefing-visuals";

// An entry's sections as a board you can rearrange: drag the grip (desktop) or use the arrows under "Rearrange" (phones),
// and fold any section down to its heading. Order and folded sections belong to the entry and are saved on their own,
// a moment after the last change.
export type BoardView = { layout: string[]; collapsed: string[] };
export function EntryBoard({ entry, onEdit, onRemoveSection, onLayoutChange }: { entry: CommandEntry; onEdit: () => void; onRemoveSection?: (blockId: string, label: string) => void; onLayoutChange?: (id: string, view: BoardView) => void }) {
  const reduced = useReducedMotion();
  const blocks = entryBlocks(entry, onEdit, reduced).filter(block => !entry.recycledSections?.includes(block.id));
  const defaults = blocks.map(block => block.id);
  const [saved, setSaved] = useState<string[] | undefined>(entry.layout);
  const [collapsedIds, setCollapsedIds] = useState<string[]>(entry.collapsed ?? []);
  const [arranging, setArranging] = useState(false);
  const [overId, setOverId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragFrom = useRef<string | null>(null);
  // Tapping a section's grip opens its edit / delete menu; it closes on a tap elsewhere or Escape.
  const [menuId, setMenuId] = useState<string | null>(null);
  useEffect(() => {
    if (!menuId) return;
    const close = (e: Event) => { if (!(e.target as Element).closest?.(".cc-grip-menu, .cc-grip")) setMenuId(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuId(null); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [menuId]);

  const order = resolveBlockOrder(saved, defaults);
  const byId = new Map(blocks.map(block => [block.id, block]));
  const ordered = order.map(id => byId.get(id)!);
  const spans = blockSpans(ordered);
  const custom = !sameOrder(order, defaults);

  const notify = useRef(onLayoutChange);
  notify.current = onLayoutChange;
  const latest = useRef<BoardView>({ layout: entry.layout ?? [], collapsed: entry.collapsed ?? [] });
  const pending = useRef<{ timer: number; view: BoardView } | null>(null);
  const flush = () => {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    const { view } = pending.current;
    pending.current = null;
    notify.current?.(entry.id, view);
  };
  // A change made just before leaving the entry, closing the tab or switching apps is still saved.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", onHide); flush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (change: { order?: string[]; collapsed?: string[] }) => {
    const next: BoardView = { layout: change.order ?? latest.current.layout, collapsed: change.collapsed ?? latest.current.collapsed };
    latest.current = next;
    if (change.order) setSaved(change.order);
    if (change.collapsed) setCollapsedIds(change.collapsed);
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { view: next, timer: window.setTimeout(flush, 600) };
  };
  const toggle = (id: string) => commit({ collapsed: collapsedIds.includes(id) ? collapsedIds.filter(other => other !== id) : [...collapsedIds, id] });
  // Jumping to a folded section opens it first.
  const jumpTo = (id: string, anchor: string) => {
    if (!collapsedIds.includes(id)) { scrollToId(anchor, reduced); return; }
    commit({ collapsed: collapsedIds.filter(other => other !== id) });
    window.setTimeout(() => scrollToId(anchor, reduced), 60);
  };

  const moveTo = (from: string, to: string) => {
    if (from !== to) commit({ order: moveBlock(order, order.indexOf(from), order.indexOf(to)) });
  };
  // The moved block can land off screen, so bring it back into view.
  const nudge = (id: string, delta: -1 | 1) => {
    const at = order.indexOf(id);
    commit({ order: moveBlock(order, at, at + delta) });
    window.setTimeout(() => document.querySelector(`[data-block="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" }), 60);
  };
  const endDrag = () => { dragFrom.current = null; setDraggingId(null); setOverId(null); };

  let numbered = 0;
  const jumps = ordered.filter(block => block.jump);
  return <>
    {entry.briefing && <ReadingProgress />}
    {jumps.length > 0 && <nav className="cc-jump" aria-label="Jump to a section">{jumps.map(block => <button type="button" key={block.id} onClick={() => jumpTo(block.id, block.jump!.anchor)}>{block.jump!.label}</button>)}</nav>}
    <div className="cc-board-bar">
      <span className="cc-muted">{arranging ? "Use the arrows to move a section up or down." : "Drag the grip on any section to rearrange this entry."}</span>
      <div className="cc-actions">
        {custom && <button type="button" className="cc-button" data-testid="cc-reset-order" onClick={() => commit({ order: [] })}>Reset order</button>}
        <button type="button" className="cc-button" aria-pressed={arranging} data-testid="cc-rearrange" onClick={() => setArranging(value => !value)}>{arranging ? "Done" : "Rearrange"}</button>
      </div>
    </div>
    <div className={`cc-board-grid cc-board ${arranging ? "arranging" : ""}`}>
      {ordered.map((block, i) => {
        const number = block.numbered ? String(++numbered).padStart(2, "0") : undefined;
        const folded = collapsedIds.includes(block.id);
        return <div key={block.id} data-block={block.id}
          className={`cc-block cc-block-${spans.get(block.id)}${block.narrow ? " cc-block-narrow" : ""} ${folded ? "cc-collapsed" : ""} ${overId === block.id && draggingId !== block.id ? "cc-drop-target" : ""} ${draggingId === block.id ? "cc-dragging" : ""}`}
          onDragOver={e => { if (dragFrom.current) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOverId(block.id); } }}
          onDrop={e => { e.preventDefault(); if (dragFrom.current) moveTo(dragFrom.current, block.id); endDrag(); }}>
          <div className="cc-block-tools">
            {arranging && <>
              <button type="button" aria-label={`Move ${block.label} up`} disabled={i === 0} onClick={() => nudge(block.id, -1)}><ChevronUp size={15} /></button>
              <button type="button" aria-label={`Move ${block.label} down`} disabled={i === ordered.length - 1} onClick={() => nudge(block.id, 1)}><ChevronDown size={15} /></button>
            </>}
            <button type="button" className="cc-fold" aria-expanded={!folded} aria-label={`${folded ? "Expand" : "Collapse"} ${block.label}`} title={folded ? "Expand" : "Collapse"} onClick={() => toggle(block.id)}>
              {folded ? <ChevronsUpDown aria-hidden size={15} /> : <ChevronsDownUp aria-hidden size={15} />}
            </button>
            <button type="button" className="cc-grip" draggable aria-label={`Drag to move ${block.label}`} aria-haspopup="menu" aria-expanded={menuId === block.id} title="Drag to rearrange, tap for edit and delete"
              onClick={() => setMenuId(current => current === block.id ? null : block.id)}
              onDragStart={e => {
                setMenuId(null);
                dragFrom.current = block.id; setDraggingId(block.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", block.id);
                const panel = e.currentTarget.closest("[data-block]");
                if (panel) e.dataTransfer.setDragImage(panel, 24, 24);
              }}
              onDragEnd={endDrag}>
              <GripVertical aria-hidden size={15} /><GripVertical aria-hidden size={15} style={{ marginLeft: -9 }} />
            </button>
            {menuId === block.id && <div className="cc-grip-menu" role="menu">
              <button type="button" role="menuitem" aria-label="Edit entry" title="Edit entry" onClick={() => { setMenuId(null); onEdit(); }}><Pencil aria-hidden size={15} /></button>
              {onRemoveSection && <button type="button" role="menuitem" className="danger" aria-label={`Delete ${block.label}`} title="Delete this section (it goes to Recycled)" onClick={() => { setMenuId(null); onRemoveSection(block.id, block.label); }}><Trash2 aria-hidden size={15} /></button>}
            </div>}
          </div>
          {block.render(number)}
        </div>;
      })}
    </div>
  </>;
}
