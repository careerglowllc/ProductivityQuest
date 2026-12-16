import { useState } from "react";
import { LayoutGrid, Pencil } from "lucide-react";
import { dayOverviewInput, type CommandEntry, type DayOverview, type DayOverviewInput } from "@shared/command-center";
import { dayGoals, evenWeights, hoursLabel, priorityBars, totalWeights, WORKING_HOURS_PER_DAY, type Weights } from "@/lib/command-overview";
import { allocationColors } from "./briefing";
import { categories } from "./categories";

type Category = CommandEntry["category"];
const colorOf = (category: Category) => allocationColors[categories.findIndex(c => c.id === category)];
const formatDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

// One date at a glance: each category's main goal in a 2x2 grid, and how that date's attention is weighted across them.
export function DayOverviewPanel({ date, entries, overview, saving, error, onSave, onOpen }: {
  date: string; entries: readonly CommandEntry[]; overview?: DayOverview; saving?: boolean; error?: string;
  onSave: (input: DayOverviewInput) => Promise<void>; onOpen: (category: Category) => void;
}) {
  const goals = dayGoals(entries, date, overview);
  const [editing, setEditing] = useState(false);
  const [weights, setWeights] = useState<Weights>(overview?.weights ?? evenWeights());
  const [text, setText] = useState<Record<Category, string>>(() => Object.fromEntries(categories.map(c => [c.id, overview?.goals?.[c.id] ?? ""])) as Record<Category, string>);
  const [problem, setProblem] = useState("");
  const total = totalWeights(weights);

  const startEditing = () => {
    setWeights(overview?.weights ?? evenWeights());
    setText(Object.fromEntries(categories.map(c => [c.id, overview?.goals?.[c.id] ?? ""])) as Record<Category, string>);
    setProblem(""); setEditing(true);
  };
  const submit = async () => {
    const parsed = dayOverviewInput.safeParse({ weights, goals: text });
    if (!parsed.success) { setProblem(parsed.error.issues[0].message); return; }
    setProblem("");
    try { await onSave(parsed.data); setEditing(false); } catch { /* the error is shown below */ }
  };

  return <section className="cc-panel cc-overview" aria-labelledby="cc-overview-title">
    <div className="cc-section-heading"><LayoutGrid /><h3 id="cc-overview-title">Overview</h3><span className="cc-section-number">{formatDate(date)}</span></div>
    <p className="cc-kicker">Main goals</p>
    <div className="cc-overview-grid">{categories.map(c => {
      const goal = goals[c.id];
      return <button type="button" key={c.id} className="cc-overview-card" onClick={() => onOpen(c.id)} aria-label={`${c.label}: ${goal?.text ?? "nothing logged"}. Open ${c.label}.`}>
        <span className="cc-overview-card-head"><c.icon aria-hidden size={16} strokeWidth={1.6} /><b>{c.label}</b><small>{c.code}</small></span>
        {goal ? <p>{goal.text}</p> : <p className="cc-muted">Nothing logged for this date.</p>}
      </button>;
    })}</div>

    <p className="cc-kicker" style={{ marginTop: 22 }}>Priority weighting</p>
    {editing ? <form className="cc-overview-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <fieldset disabled={saving} className="cc-form">
        {categories.map(c => <div className="cc-overview-row" key={c.id}>
          <label>{c.label} (%)<input type="number" min={0} max={100} step="1" value={weights[c.id]} onChange={e => setWeights({ ...weights, [c.id]: e.target.value === "" ? 0 : Number(e.target.value) })} /></label>
          <label>Main goal<input maxLength={300} value={text[c.id]} placeholder={goals[c.id]?.fromOverview ? "" : (goals[c.id]?.text ?? "Taken from that day's entry")} onChange={e => setText({ ...text, [c.id]: e.target.value })} /></label>
        </div>)}
        <p className={`cc-muted cc-overview-total ${Math.abs(total - 100) < 0.01 ? "" : "off"}`} role="status">Total {total}% {Math.abs(total - 100) < 0.01 ? "" : "· must be 100%"}</p>
        {(problem || error) && <p role="alert" className="cc-overview-problem">{problem || error}</p>}
        <div className="cc-actions"><button type="submit" className="cc-button primary" disabled={saving}>{saving ? "Saving…" : "Save overview"}</button><button type="button" className="cc-button" onClick={() => setEditing(false)}>Cancel</button></div>
      </fieldset>
    </form> : <>
      {overview ? <ul className="cc-priority-bars" aria-label="Priority weighting">{priorityBars(overview.weights).map(({ category, percent }) => {
        const c = categories.find(item => item.id === category)!;
        return <li key={category} aria-label={`${c.label}: ${percent}%, ${hoursLabel(percent)} of a ${WORKING_HOURS_PER_DAY}-hour day`}>
          <span className="cc-priority-label"><c.icon aria-hidden size={14} strokeWidth={1.6} />{c.label}</span>
          <span className="cc-priority-track" aria-hidden="true"><i style={{ width: `${percent}%`, background: colorOf(category) }} /></span>
          <strong>{percent}%<small>{hoursLabel(percent)}</small></strong>
        </li>;
      })}</ul> : <p className="cc-muted">No priorities set for this date yet.</p>}
      <button type="button" className="cc-button" style={{ marginTop: 14 }} onClick={startEditing}><Pencil size={13} />{overview ? "Edit priorities and goals" : "Set priorities"}</button>
    </>}
  </section>;
}
