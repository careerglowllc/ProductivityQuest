import { RotateCcw, Trash2 } from "lucide-react";
import { COMMAND_RECYCLE_CAP, commandCategoryLabels, type RecycledItem } from "@shared/command-center";

const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Deleted entries and sections, newest first. Restoring puts one back where it was.
export function RecycleBin({ items, loading, error, restoringId, onRestore, onClose }: {
  items: RecycledItem[]; loading?: boolean; error?: boolean; restoringId?: number | null;
  onRestore: (item: RecycledItem) => void; onClose: () => void;
}) {
  return <section className="cc-panel cc-bin" aria-labelledby="cc-bin-title">
    <div className="cc-section-heading"><Trash2 /><h3 id="cc-bin-title">Recycled</h3><span className="cc-section-number">{items.length.toLocaleString()} / {COMMAND_RECYCLE_CAP.toLocaleString()}</span></div>
    <p className="cc-muted" style={{ marginBottom: 16 }}>Deleted entries and sections wait here, newest first, up to {COMMAND_RECYCLE_CAP.toLocaleString()}; past that the oldest go. Restore puts one back where it was.</p>
    {loading ? <p className="cc-muted">Loading…</p> : error ? <p className="cc-muted" role="alert">The Recycled bin could not be loaded. Please try again.</p> : items.length === 0 ? <p className="cc-muted">Nothing recycled.</p> :
      <ul className="cc-bin-list">{items.map(item => <li key={item.id} className="cc-bin-item">
        <div className="cc-bin-text">
          <p className="cc-kicker">{item.kind === "entry" ? "Entry" : "Section"} · {commandCategoryLabels[item.category] ?? item.category} · {day(item.entryDate)}</p>
          <strong>{item.label}</strong>
          <small>{item.kind === "section" ? `From “${item.entryTitle}” · ` : ""}Deleted {when(item.deletedAt)}</small>
        </div>
        <button type="button" className="cc-button" disabled={restoringId === item.id} aria-label={`Restore ${item.label}`} onClick={() => onRestore(item)}><RotateCcw size={13} />{restoringId === item.id ? "Restoring…" : "Restore"}</button>
      </li>)}</ul>}
    <div className="cc-footer"><span className="cc-kicker">Recycled / {items.length.toLocaleString()} items</span><button type="button" className="cc-button" onClick={onClose}>Back to entries</button></div>
  </section>;
}
