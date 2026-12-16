import type { ReactNode } from "react";
import { Activity, ArrowRight, CheckCheck, Compass, GitBranch, Layers3, Lightbulb, Pencil, Repeat2, ScrollText, ShieldCheck, Users, Workflow } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { motion, useReducedMotion, useScroll, useSpring } from "framer-motion";
import type { CommandEntry } from "@shared/command-center";
import {
  CapitalLadder, ConceptGrid, CountUp, DiagnosticFlow, FunnelGraphic, LoopDiagram, PortfolioBoard,
  PrincipleCards, Reveal, SuccessChecks, slug,
} from "./briefing-visuals";

export const allocationColors = ["#61A9BD", "#CED14E", "#44986D", "#DD83C9", "#1F74AD"];

export function Section({ title, number, icon, children, id }: { title: string; number?: string; icon: ReactNode; children: ReactNode; id?: string }) {
  return <section className="cc-panel" id={id}><div className="cc-section-heading">{icon}<h3>{title}</h3>{number && <span className="cc-section-number">{number}</span>}</div>{children}</section>;
}
function List({ items }: { items: string[] }) {
  return <ul className="cc-list">{items.map((text, i) => <li key={i}>{text}</li>)}</ul>;
}
function Flow({ items }: { items: string[] }) {
  return <ol className="cc-flow">{items.map((text, i) => <li key={i}><span className="cc-flow-index">{String(i + 1).padStart(2, "0")}</span><span>{text}</span></li>)}</ol>;
}

export function AttentionAllocation({ entry, onEdit }: { entry: CommandEntry; onEdit: () => void }) {
  const reduced = useReducedMotion();
  const illustrative = !!entry.briefing && entry.allocation.length === 2 && entry.allocation[0].value === 80 && entry.allocation[1].value === 20;
  return <Section title="Attention allocation" number="PARETO" icon={<Compass />} id="cc-attention">
    <p className="cc-kicker">{illustrative ? "Proposed · illustrative 80/20 model" : "Entry’s attention plan"}</p>
    <p className="cc-muted">Share of planned attention—not revenue, actual finances, or measured time.</p>
    {entry.allocation.length > 0 ? <>
      <div className="cc-chart cc-donut" role="img" aria-label={`Attention allocation: ${entry.allocation.map(a => `${a.name}: ${a.value}%`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart><Pie data={entry.allocation} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={62} outerRadius={92} paddingAngle={entry.allocation.length > 1 ? 3 : 0}
            startAngle={90} endAngle={-270} isAnimationActive={!reduced} animationDuration={1200} animationEasing="ease-out" stroke="var(--cc-panel)" strokeWidth={2}>
            {entry.allocation.map((a, i) => <Cell key={a.name + i} fill={allocationColors[i]} />)}
          </Pie><Tooltip formatter={(value: number, name: string) => [`${value}% of planned attention`, name]} contentStyle={{ background: "var(--cc-panel)", border: "1px solid var(--cc-line)", color: "var(--cc-ink)", borderRadius: 5 }} /></PieChart>
        </ResponsiveContainer>
        <div className="cc-donut-center" aria-hidden="true"><strong>{entry.allocation.map(a => a.value).join(" / ")}</strong><span>planned attention</span></div>
      </div>
      <ul aria-label="Attention allocation text alternative">{entry.allocation.map((a, i) => <li key={i} className="cc-legend"><span><i className="cc-swatch" style={{ background: allocationColors[i] }} />{a.name}</span><strong>{a.value}%</strong></li>)}</ul>
    </> : <p className="cc-muted">No allocation defined. Assign attention to up to five priorities.</p>}
    <button className="cc-button" onClick={onEdit} style={{ marginTop: 14 }}>Edit allocation <ArrowRight size={14} /></button>
  </Section>;
}

// The same plan, small: a donut beside its legend, shown under the venture lanes.
export function AllocationSummary({ entry, onEdit }: { entry: CommandEntry; onEdit: () => void }) {
  const reduced = useReducedMotion();
  const illustrative = entry.allocation.length === 2 && entry.allocation[0].value === 80 && entry.allocation[1].value === 20;
  return <div className="cc-allocation">
    <div className="cc-chart" role="img" aria-label={`Attention allocation: ${entry.allocation.map(a => `${a.name}: ${a.value}%`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart><Pie data={entry.allocation} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={34} outerRadius={54} paddingAngle={entry.allocation.length > 1 ? 3 : 0}
          startAngle={90} endAngle={-270} isAnimationActive={!reduced} animationDuration={1000} animationEasing="ease-out" stroke="var(--cc-panel)" strokeWidth={2}>
          {entry.allocation.map((a, i) => <Cell key={a.name + i} fill={allocationColors[i]} />)}
        </Pie><Tooltip formatter={(value: number, name: string) => [`${value}% of planned attention`, name]} contentStyle={{ background: "var(--cc-panel)", border: "1px solid var(--cc-line)", color: "var(--cc-ink)", borderRadius: 5 }} /></PieChart>
      </ResponsiveContainer>
    </div>
    <div className="cc-allocation-body">
      <p className="cc-kicker">{illustrative ? "Attention · illustrative 80/20 model" : "Attention plan"} · share of planned attention, not revenue or measured time</p>
      <ul aria-label="Attention allocation text alternative">{entry.allocation.map((a, i) => <li key={i} className="cc-legend"><span><i className="cc-swatch" style={{ background: allocationColors[i] }} />{a.name}</span><strong>{a.value}%</strong></li>)}</ul>
      <button type="button" className="cc-link" onClick={onEdit}>Edit allocation <ArrowRight size={12} /></button>
    </div>
  </div>;
}

export function ReadingProgress() {
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.4 });
  if (reduced) return null;
  return <motion.div className="cc-progress" style={{ scaleX }} aria-hidden="true" />;
}

// One movable piece of an entry. The board decides where each goes, numbers the numbered ones in the order shown,
// and pairs neighbouring half-width ones into a row.
export type Block = {
  id: string;
  label: string;
  jump?: { anchor: string; label: string };
  half?: boolean;
  numbered?: boolean;
  render: (number?: string) => ReactNode;
};

// Every section of an entry, in the order it shows by default. Sections the entry leaves out are not here.
export function entryBlocks(entry: CommandEntry, onEdit: () => void, reduced: boolean | null): Block[] {
  const b = entry.briefing;
  const blocks: Block[] = [];
  if (b) {
    const { creativeSprint, delegation, capitalLadder, compoundCycle, success } = b;
    const hasCapital = !!capitalLadder?.length, hasLoop = !!compoundCycle?.length, hasSuccess = !!success?.length;
    if (b.northStar || b.objective) blocks.push({ id: "north", label: "Mission directive", render: () => <Reveal><div className="cc-north"><p className="cc-kicker">Mission directive / north star</p>{b.northStar && <h3>{b.northStar}</h3>}{b.objective && <p className="cc-muted">{b.objective}</p>}</div></Reveal> });
    if (b.metrics.length > 0) blocks.push({ id: "metrics", label: "Planning targets", render: () => <><p className="cc-kicker" style={{ marginBottom: 12 }}>Planning targets · not measured results</p><div className="cc-metrics">{b.metrics.map((m, i) => <Reveal className="cc-metric" key={i} delay={i * 0.08}><span className="cc-kicker">{m.label}</span><strong><CountUp text={m.value} /></strong><p>{m.context}</p></Reveal>)}</div></> });
    // With ventures the plan sits inside the venture map; without them it stands alone, and is left out when empty.
    if (b.businesses.length === 0 && entry.allocation.length > 0) blocks.push({ id: "attention", label: "Attention allocation", half: true, jump: { anchor: "cc-attention", label: "Attention" }, render: () => <AttentionAllocation entry={entry} onEdit={onEdit} /> });
    blocks.push({ id: "principles", label: "Operating principles", half: true, numbered: true, jump: { anchor: "cc-principles", label: "Principles" }, render: n => <Section title="Operating principles" number={n} icon={<ShieldCheck />} id="cc-principles"><PrincipleCards items={b.principles} /></Section> });
    if (b.businesses.length > 0) blocks.push({ id: "ventures", label: "Venture command map", numbered: true, jump: { anchor: "cc-ventures", label: "Ventures" }, render: n => <Section title="Venture command map" number={n} icon={<GitBranch />} id="cc-ventures">
      <p className="cc-muted" style={{ marginBottom: 18 }}>Ventures grouped by the job each one does. Select one to jump to its detail.</p>
      <PortfolioBoard businesses={b.businesses} />
      {entry.allocation.length > 0 && <AllocationSummary entry={entry} onEdit={onEdit} />}
      {b.objective && <div className="cc-map-root"><span className="cc-kicker">Strategic objective</span><p>{b.objective}</p></div>}
    </Section> });
    // Each venture is its own block under the map, so it can be folded, moved, edited or deleted on its own.
    const ventureSeen = new Map<string, number>();
    b.businesses.forEach(business => {
      const base = `cc-venture-${slug(business.name)}`;
      const count = (ventureSeen.get(base) ?? 0) + 1;
      ventureSeen.set(base, count);
      const anchor = count > 1 ? `${base}-${count}` : base;
      blocks.push({ id: anchor, label: business.name, render: () => <Section title={business.name} icon={<GitBranch />} id={anchor}>
        <motion.div initial={reduced ? false : { opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          <div className="cc-business-title"><p className="cc-kicker">{business.role}</p><span className="cc-status">{business.status}</span></div>
          <p className="cc-muted">{business.thesis}</p>
          <div className="cc-venture"><div className="cc-two"><div><p className="cc-kicker">Pros / strategic upside</p><List items={business.pros} /></div><div><p className="cc-kicker">Cons / trade-offs</p><List items={business.cons} /></div></div>
            <div className="cc-decision"><b>Decision gate</b>{business.decision}</div>
            <details><summary>Open action sequence · {business.actions.length} steps</summary><Flow items={business.actions} /></details></div>
        </motion.div>
      </Section> });
    });
    const seen = new Map<string, number>();
    (b.logs ?? []).forEach(log => {
      const base = `cc-log-${slug(log.title)}`;
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      const anchor = count > 1 ? `${base}-${count}` : base;
      blocks.push({ id: anchor, label: log.title, numbered: true, jump: { anchor, label: log.label ?? log.title }, render: n => <Section title={log.title} number={n} icon={<ScrollText />} id={anchor}>
        {log.kicker && <p className="cc-kicker">{log.kicker}</p>}
        <p className="cc-muted" style={{ margin: "6px 0 14px" }}>{log.summary}</p>
        <div className="cc-log-groups">{log.groups.map((group, g) => <article className="cc-business" key={g}>
          <div className="cc-business-title"><div>{group.kicker && <p className="cc-kicker">{group.kicker}</p>}<h4>{group.heading}</h4></div></div>
          <List items={group.items} />
        </article>)}</div>
      </Section> });
    });
    if (creativeSprint) blocks.push({ id: "creative", label: "Creative sprint", numbered: true, jump: { anchor: "cc-creative", label: "Creative" }, render: n => <Section title="Creative sprint" number={n} icon={<Lightbulb />} id="cc-creative">
      <div className="cc-decision" style={{ marginTop: 0, marginBottom: 18 }}><b>Planning budget · not spend to date</b>{creativeSprint.budget}</div>
      <p className="cc-kicker" style={{ marginBottom: 8 }}>Deliverables</p><List items={creativeSprint.deliverables} />
      <p className="cc-kicker" style={{ margin: "22px 0 10px" }}>Concepts to explore</p>
      <ConceptGrid concepts={creativeSprint.concepts} avoid={creativeSprint.avoid} />
    </Section> });
    if (b.funnel.length > 0) blocks.push({ id: "funnel", label: "Conversion pathway", half: true, numbered: true, jump: { anchor: "cc-funnel", label: "Funnel" }, render: n => <Section title="Conversion pathway" number={n} icon={<Workflow />} id="cc-funnel"><p className="cc-muted" style={{ marginBottom: 18 }}>Decision sequence—not historical conversion measurements.</p><FunnelGraphic stages={b.funnel} /></Section> });
    if (b.diagnostics.length > 0) blocks.push({ id: "diagnostics", label: "Signal → response", half: true, numbered: true, render: n => <Section title="Signal → response" number={n} icon={<Activity />}><DiagnosticFlow items={b.diagnostics} /></Section> });
    if (delegation) blocks.push({ id: "delegation", label: "Founder’s responsibility matrix", numbered: true, jump: { anchor: "cc-delegation", label: "Delegation" }, render: n => <Section title="Founder’s responsibility matrix" number={n} icon={<Users />} id="cc-delegation"><div className="cc-two"><div><p className="cc-kicker">Own / highest leverage</p><List items={delegation.own} /></div><div><p className="cc-kicker">Delegate / release bandwidth</p><List items={delegation.delegate} /></div></div><div className="cc-two" style={{ marginTop: 22 }}><div><p className="cc-kicker">Learn / build judgment</p><List items={delegation.learn} /></div><div><p className="cc-kicker">Screening / decision criteria</p><List items={delegation.screening} /></div></div></Section> });
    // One "Capital" jump link serves the pair, so it points at whichever of the two is there first.
    if (hasCapital) blocks.push({ id: "capital", label: "Capital ladder", half: true, numbered: true, jump: { anchor: "cc-capital", label: "Capital" }, render: n => <Section title="Capital ladder" number={n} icon={<Layers3 />} id="cc-capital"><CapitalLadder steps={capitalLadder!} /></Section> });
    if (hasLoop) blocks.push({ id: "loop", label: "Compounding loop", half: true, numbered: true, jump: hasCapital ? undefined : { anchor: "cc-capital", label: "Capital" }, render: n => <Section title="Compounding loop" number={n} icon={<Repeat2 />} id={hasCapital ? undefined : "cc-capital"}><LoopDiagram steps={compoundCycle!} /><Flow items={compoundCycle!} /><div className="cc-decision"><b>Loop, not a one-off</b>Return to the first step with the lessons from the last.</div></Section> });
    if (hasSuccess) blocks.push({ id: "success", label: "Definition of success", numbered: true, jump: { anchor: "cc-success", label: "Success" }, render: n => <Section title="Definition of success" number={n} icon={<CheckCheck />} id="cc-success"><SuccessChecks items={success!} /></Section> });
  } else if (entry.allocation.length > 0) {
    blocks.push({ id: "attention", label: "Attention allocation", render: () => <AttentionAllocation entry={entry} onEdit={onEdit} /> });
  }
  if (entry.notes.trim()) blocks.push({ id: "notes", label: "Private field notes", render: () => <Section title="Private field notes" icon={<Pencil />}><p className="cc-notes">{entry.notes}</p></Section> });
  return blocks;
}
