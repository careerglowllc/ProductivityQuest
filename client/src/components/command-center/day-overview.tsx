import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, ChevronsDownUp, ChevronsUpDown, GripVertical, LayoutGrid, Lock, Moon, Pencil, Unlock } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { dayOverviewInput, type CommandEntry, type DayOverview, type DayOverviewInput, type OverviewLayout } from "@shared/command-center";
import { dayGoals, evenWeights, formatHours, hoursLabel, HOURS_PER_DAY, periodBreakdown, priorityBars, rebalanceAmounts, totalWeights, weekDates, weightsFromUnit, weightsInUnit, WORKING_HOURS_PER_DAY, type EntryUnit, type Weights } from "@/lib/command-overview";
import { moveBlock, resolveBlockOrder } from "@/lib/command-block-order";
import { allocationColors } from "./briefing";
import { categories } from "./categories";
import { useStill } from "./still";

type Category = CommandEntry["category"];
const colorOf = (category: Category) => allocationColors[categories.findIndex(c => c.id === category)];
const formatDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export const OVERVIEW_WIDGETS = ["bars", "donut"] as const;
const UNIT_LABEL: Record<EntryUnit, string> = { percent: "%", hours: "hours", minutes: "minutes" };
const UNIT_MAX: Record<EntryUnit, number> = { percent: 100, hours: WORKING_HOURS_PER_DAY, minutes: WORKING_HOURS_PER_DAY * 60 };
const UNIT_STEP: Record<EntryUnit, string> = { percent: "any", hours: "any", minutes: "any" };
const round1 = (value: number) => Math.round(value * 10) / 10;
const widgetTitle = { bars: "Priority weighting", donut: "24-hour day" } as const;

// A chart on the Overview that folds down to its heading and can be moved above or below the other, by drag or by its arrows.
function ChartWidget({ id, title, folded, first, last, dragging, over, onFold, onMove, onOver, onDragStart, onDragEnd, onDropOn, children }: {
  id: string; title: string; folded: boolean; first: boolean; last: boolean; dragging: boolean; over: boolean;
  onFold: () => void; onMove: (delta: -1 | 1) => void; onOver: () => void; onDragStart: () => void; onDragEnd: () => void; onDropOn: () => void; children: ReactNode;
}) {
  return <div className={`cc-widget ${folded ? "cc-collapsed" : ""} ${over && !dragging ? "cc-drop-target" : ""} ${dragging ? "cc-dragging" : ""}`} data-widget={id}
    onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; onOver(); }} onDrop={e => { e.preventDefault(); onDropOn(); }}>
    <div className="cc-widget-head">
      <p className="cc-kicker">{title}</p>
      <div className="cc-widget-tools">
        <button type="button" aria-label={`Move ${title} up`} disabled={first} onClick={() => onMove(-1)}><ChevronUp size={14} /></button>
        <button type="button" aria-label={`Move ${title} down`} disabled={last} onClick={() => onMove(1)}><ChevronDown size={14} /></button>
        <button type="button" className="cc-fold" aria-expanded={!folded} aria-label={`${folded ? "Expand" : "Collapse"} ${title}`} title={folded ? "Expand" : "Collapse"} onClick={onFold}>
          {folded ? <ChevronsUpDown aria-hidden size={14} /> : <ChevronsDownUp aria-hidden size={14} />}
        </button>
        <button type="button" className="cc-grip" draggable aria-label={`Drag to move ${title}`} title="Drag to rearrange" onDragStart={e => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); onDragStart(); }} onDragEnd={onDragEnd}><GripVertical aria-hidden size={14} /></button>
      </div>
    </div>
    {!folded && <div className="cc-widget-body">{children}</div>}
  </div>;
}

// The 24-hour day as a donut: the 16 waking hours split by priority, and 8 hours of sleep in a quiet grey.
// The Week view adds up the seven days (24 x 7 = 168 hours); a day without its own priorities counts as the one on screen.
function DayDonut({ weights, weekWeights, weekSet }: { weights: Weights; weekWeights: Weights[]; weekSet: number }) {
  const still = useStill();
  const [period, setPeriod] = useState<"day" | "week">("day");
  const days = period === "week" ? weekWeights : [weights];
  const totalHours = days.length * HOURS_PER_DAY;
  const noun = period === "week" ? "week" : "day";
  const slices = periodBreakdown(days).map(slice => {
    const label = slice.key === "sleep" ? "Sleep" : categories.find(c => c.id === slice.key)!.label;
    return { ...slice, label, fill: slice.key === "sleep" ? "var(--cc-sleep)" : colorOf(slice.key) };
  });
  const described = slices.map(s => `${s.label}: ${formatHours(s.hours)}, ${s.percentOfDay}% of the ${noun}`).join("; ");
  return <div>
    <div className="cc-period-switch" role="group" aria-label="Show the donut for">
      {([["day", "Day · 24h"], ["week", "Week · 168h"]] as const).map(([value, label]) =>
        <button type="button" key={value} className={period === value ? "active" : ""} aria-pressed={period === value} onClick={() => setPeriod(value)}>{label}</button>)}
    </div>
    <div className="cc-day-donut">
      <div className="cc-chart" role="img" aria-label={`${totalHours}-hour ${noun}. ${described}`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart><Pie data={slices} dataKey="hours" nameKey="label" cx="50%" cy="50%" innerRadius={52} outerRadius={82} paddingAngle={2} startAngle={90} endAngle={-270}
            isAnimationActive={!still} animationDuration={1000} animationEasing="ease-out" stroke="var(--cc-panel)" strokeWidth={2}>
            {slices.map(s => <Cell key={s.key} fill={s.fill} />)}
          </Pie><Tooltip formatter={(value: number, name: string) => [`${formatHours(value)} of ${totalHours} hours`, name]} contentStyle={{ background: "var(--cc-panel)", border: "1px solid var(--cc-line)", color: "var(--cc-ink)", borderRadius: 5 }} /></PieChart>
        </ResponsiveContainer>
        <div className="cc-donut-center" aria-hidden="true"><strong>{totalHours}h</strong><span>one {noun}</span></div>
      </div>
      <ul className="cc-day-legend" aria-label={`${totalHours}-hour ${noun} legend`}>{slices.map(s => <li key={s.key} className={s.key === "sleep" ? "sleep" : ""}>
        <i className="cc-swatch" style={{ background: s.fill }} /><span className="cc-day-legend-name">{s.key === "sleep" && <Moon aria-hidden size={12} />}{s.label}</span>
        <strong>{formatHours(s.hours)}</strong><small>{s.percentOfDay}%</small>
      </li>)}</ul>
    </div>
    {period === "week" && <p className="cc-muted cc-week-note">{weekSet} of 7 days have their own priorities; the rest count as this day’s.</p>}
  </div>;
}

// One date at a glance: each category's main goal in a 2x2 grid, and how that date's attention is weighted across them.
export function DayOverviewPanel({ date, entries, overview, overviews, saving, error, onSave, onOpen, layout, onLayoutChange }: {
  date: string; entries: readonly CommandEntry[]; overview?: DayOverview; saving?: boolean; error?: string;
  // Every date's priorities, for the donut's week view.
  overviews?: Record<string, DayOverview>;
  onSave: (input: DayOverviewInput) => Promise<void>; onOpen: (category: Category) => void;
  // How the chart widgets are arranged; without a way to save it the arrangement just lasts while this is on screen.
  layout?: OverviewLayout; onLayoutChange?: (layout: OverviewLayout) => void;
}) {
  const goals = dayGoals(entries, date, overview);
  const [editing, setEditing] = useState(false);
  const [localLayout, setLocalLayout] = useState<OverviewLayout | undefined>(layout);
  const arrangement = onLayoutChange ? layout : localLayout;
  const order = resolveBlockOrder(arrangement?.order, OVERVIEW_WIDGETS);
  const folded = arrangement?.collapsed ?? [];
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const arrange = (next: OverviewLayout) => { setLocalLayout(next); onLayoutChange?.(next); };
  const moveTo = (from: string, to: string) => { if (from !== to) arrange({ order: moveBlock(order, order.indexOf(from), order.indexOf(to)), collapsed: folded }); };
  const fold = (id: string) => arrange({ order, collapsed: folded.includes(id) ? folded.filter(other => other !== id) : [...folded, id] });
  const [amounts, setAmounts] = useState<Weights>(overview?.weights ?? evenWeights());
  const [unit, setUnit] = useState<EntryUnit>("percent");
  // Rows held in place while another is edited, and the amounts as they were when the edited box got focus, so typing a number digit by digit never drifts the others.
  const [locked, setLocked] = useState<Category[]>([]);
  const focusBase = useRef<Weights | null>(null);
  const [blank, setBlank] = useState<Category | null>(null);
  const [text, setText] = useState<Record<Category, string>>(() => Object.fromEntries(categories.map(c => [c.id, overview?.goals?.[c.id] ?? ""])) as Record<Category, string>);
  const [problem, setProblem] = useState("");
  // Whatever the unit, the weights are percents of the 16 waking hours; they and their total follow what is typed.
  const weights = weightsFromUnit(amounts, unit);
  const total = totalWeights(weights);
  const balanced = Math.abs(total - 100) < 0.01;
  const changeUnit = (next: EntryUnit) => { setAmounts(weightsInUnit(weights, next)); setUnit(next); };

  const startEditing = () => {
    setAmounts(overview?.weights ?? evenWeights()); setUnit("percent"); setLocked([]);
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

    {(editing || !overview) && <p className="cc-kicker" style={{ marginTop: 22 }}>Priority weighting</p>}
    {editing ? <form className="cc-overview-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <fieldset disabled={saving} className="cc-form">
        <div className="cc-unit-switch" role="group" aria-label="Enter priorities as">
          <span className="cc-muted">Enter as</span>
          {([["percent", "Percent"], ["hours", "Hours"], ["minutes", "Minutes"]] as const).map(([value, label]) =>
            <button type="button" key={value} className={unit === value ? "active" : ""} aria-pressed={unit === value} onClick={() => changeUnit(value)}>{label}</button>)}
        </div>
        <p className="cc-muted cc-lock-hint">Change one amount and the unlocked ones adjust to keep the total whole. Lock a row to keep it as it is.</p>
        {categories.map(c => <div className="cc-overview-row" key={c.id}>
          <div className="cc-amount-field">
            <label htmlFor={`cc-amount-${c.id}`}>{c.label} ({UNIT_LABEL[unit]})</label>
            <div className="cc-amount">
              <input id={`cc-amount-${c.id}`} type="number" min={0} max={UNIT_MAX[unit]} step={UNIT_STEP[unit]} value={blank === c.id ? "" : amounts[c.id]}
                onFocus={() => { focusBase.current = amounts; }} onBlur={() => { focusBase.current = null; setBlank(null); }}
                onChange={e => { setBlank(e.target.value === "" ? c.id : null); setAmounts(rebalanceAmounts(focusBase.current ?? amounts, c.id, e.target.value === "" ? 0 : Number(e.target.value), locked, unit)); }} />
              <button type="button" className={`cc-lock ${locked.includes(c.id) ? "active" : ""}`} aria-pressed={locked.includes(c.id)} title={locked.includes(c.id) ? "Locked: the others will not give or take its time" : "Lock so the others do not give or take its time"}
                aria-label={`${locked.includes(c.id) ? "Unlock" : "Lock"} ${c.label}`} onClick={() => { focusBase.current = null; setLocked(list => list.includes(c.id) ? list.filter(id => id !== c.id) : [...list, c.id]); }}>
                {locked.includes(c.id) ? <Lock aria-hidden size={14} /> : <Unlock aria-hidden size={14} />}
              </button>
            </div>
            <small className="cc-muted cc-unit-equiv">= {unit === "percent" ? hoursLabel(weights[c.id]) : `${weights[c.id]}% \u00b7 ${hoursLabel(weights[c.id])}`}</small>
          </div>
          <label>Main goal<input maxLength={300} value={text[c.id]} placeholder={goals[c.id]?.fromOverview ? "" : (goals[c.id]?.text ?? "Taken from that day's entry")} onChange={e => setText({ ...text, [c.id]: e.target.value })} /></label>
        </div>)}
        <p className={`cc-muted cc-overview-total ${balanced ? "" : "off"}`} role="status">{unit === "percent"
          ? <>Total {total}% {balanced ? "" : `· must be 100% (${total < 100 ? `${round1(100 - total)}% left` : `${round1(total - 100)}% over`})`}</>
          : <>Total {formatHours(total / 100 * WORKING_HOURS_PER_DAY)} of {WORKING_HOURS_PER_DAY}h = {total}% {balanced ? "" : `· must be ${WORKING_HOURS_PER_DAY}h (${total < 100 ? `${formatHours((100 - total) / 100 * WORKING_HOURS_PER_DAY)} left` : `${formatHours((total - 100) / 100 * WORKING_HOURS_PER_DAY)} over`})`}</>}</p>
        {(problem || error) && <p role="alert" className="cc-overview-problem">{problem || error}</p>}
        <div className="cc-actions"><button type="submit" className="cc-button primary" disabled={saving}>{saving ? "Saving…" : "Save overview"}</button><button type="button" className="cc-button" onClick={() => setEditing(false)}>Cancel</button></div>
      </fieldset>
    </form> : <>
      {overview ? <div className="cc-widgets">{order.map((id, i) => <ChartWidget key={id} id={id} title={widgetTitle[id as keyof typeof widgetTitle]} folded={folded.includes(id)} first={i === 0} last={i === order.length - 1}
        dragging={dragId === id} over={overId === id} onFold={() => fold(id)} onMove={delta => moveTo(id, order[i + delta])} onOver={() => setOverId(id)}
        onDragStart={() => setDragId(id)} onDragEnd={() => { setDragId(null); setOverId(null); }} onDropOn={() => { if (dragId) moveTo(dragId, id); setDragId(null); setOverId(null); }}>
        {id === "donut" ? <DayDonut weights={overview.weights} weekWeights={weekDates(date).map(d => d === date ? overview.weights : overviews?.[d]?.weights ?? overview.weights)} weekSet={weekDates(date).filter(d => d === date || overviews?.[d]).length} /> : <ul className="cc-priority-bars" aria-label="Priority weighting">{priorityBars(overview.weights).map(({ category, percent }) => {
          const c = categories.find(item => item.id === category)!;
          return <li key={category} aria-label={`${c.label}: ${percent}%, ${hoursLabel(percent)} of a ${WORKING_HOURS_PER_DAY}-hour day`}>
            <span className="cc-priority-label"><c.icon aria-hidden size={14} strokeWidth={1.6} />{c.label}</span>
            <span className="cc-priority-track" aria-hidden="true"><i style={{ width: `${percent}%`, background: colorOf(category) }} /></span>
            <strong>{percent}%<small>{hoursLabel(percent)}</small></strong>
          </li>;
        })}</ul>}
      </ChartWidget>)}</div> : <p className="cc-muted">No priorities set for this date yet.</p>}
      <button type="button" className="cc-button" style={{ marginTop: 14 }} onClick={startEditing}><Pencil size={13} />{overview ? "Edit priorities and goals" : "Set priorities"}</button>
    </>}
  </section>;
}
