import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, Radar } from "lucide-react";
import type { CommandEntry, DayOverview } from "@shared/command-center";
import { entryDates } from "@/lib/command-center-days";
import { dayGoals, hoursLabel, priorityBars } from "@/lib/command-overview";
import { allocationColors } from "./briefing";
import { categories } from "./categories";

const formatDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
const label = (id: CommandEntry["category"]) => categories.find(c => c.id === id)!.label;

/** The Overview of the newest date that has entries: its priority bars and one goal per category. */
export function OverviewSummary({ entries, overview }: { entries: readonly CommandEntry[]; overview?: DayOverview }) {
  const [date] = entryDates(entries);
  if (!date) return null;
  const goals = dayGoals(entries, date, overview);
  return <section aria-label="Command Center overview" data-testid="dash-command-overview" className="mb-4 rounded-[10px] border border-[var(--dash-line)] bg-[var(--dash-surface)] p-[18px]">
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--dash-muted-2)]"><Radar aria-hidden className="h-3.5 w-3.5 text-[var(--dash-violet)]" />Command Center · Overview</p>
        <h2 className="truncate text-sm font-semibold text-[var(--dash-ink)]">{formatDate(date)}</h2>
      </div>
      <Link href={`/command-center?date=${date}`}>
        <a className="dash-focus inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[var(--dash-line)] px-3 text-xs font-semibold text-[var(--dash-ink)] hover:border-[var(--dash-violet)]" aria-label={`Open the full Command Center overview for ${formatDate(date)}`}>
          Full overview<ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </a>
      </Link>
    </div>
    <div className="grid gap-3 md:grid-cols-2">
      {overview && <ul aria-label="Priority weighting" className="space-y-2">{priorityBars(overview.weights).map(({ category, percent }) => <li key={category}>
        <div className="flex justify-between text-xs text-[var(--dash-ink)]"><span>{label(category)}</span><span>{Math.round(percent * 10) / 10}% · {hoursLabel(percent)}</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-[var(--dash-line)]"><div className="h-full rounded-full" style={{ width: `${percent}%`, background: allocationColors[categories.findIndex(c => c.id === category)] }} /></div>
      </li>)}</ul>}
      <ul aria-label="Main goals" className="space-y-2 text-xs">{categories.map(c => goals[c.id] && <li key={c.id}>
        <span className="font-semibold text-[var(--dash-ink)]">{c.label}: </span><span className="text-[var(--dash-muted-2)]">{goals[c.id]!.text}</span>
      </li>)}</ul>
    </div>
  </section>;
}

/** Shown on the dashboard only once the account has Command Center entries. */
export function DashboardOverviewWidget() {
  const entries = useQuery<CommandEntry[]>({ queryKey: ["/api/command-center"], staleTime: 60_000 });
  const overviews = useQuery<Record<string, DayOverview>>({ queryKey: ["/api/command-center/overviews"], staleTime: 60_000 });
  if (!entries.data?.length) return null;
  const [date] = entryDates(entries.data);
  return <OverviewSummary entries={entries.data} overview={overviews.data?.[date]} />;
}
