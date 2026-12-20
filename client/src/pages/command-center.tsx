import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Compass, LayoutGrid, LockKeyhole, NotebookPen, Pencil, Plus, Radar, RefreshCw, Trash2 } from "lucide-react";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { serverMessage, useCommandEntries } from "@/components/command-center/use-command-entries";
import { RecycleBin } from "@/components/command-center/recycle-bin";
import { DayOverviewPanel } from "@/components/command-center/day-overview";
import { useOverviewLayout } from "@/components/command-center/use-overview-layout";
import { categories } from "@/components/command-center/categories";
import { EntryBoard } from "@/components/command-center/entry-board";
import { EntryForm } from "@/components/command-center/entry-form";
import { ImportBriefing } from "@/components/command-center/import-briefing";
import { ExportMenu } from "@/components/command-center/export-menu";
import type { CommandEntry, CommandEntryInput, RecycledItem } from "@shared/command-center";
import { categoryCounts, categoryFor, dayEntries, entryDates } from "@/lib/command-center-days";
import "@/components/command-center/command-center.css";

function formatDate(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

export default function CommandCenter() {
  const { entries, recycled, overviews, saveOverview, save, remove, removeSection, restoreRecycled, restore, layout } = useCommandEntries();
  const { toast, dismiss } = useToast();
  const overviewLayout = useOverviewLayout();
  const reduced = useReducedMotion();
  const [pickedCategory, setCategory] = useState<CommandEntryInput["category"] | null>(null);
  // The dashboard links here with ?date= to open that date's overview.
  const [date, setDate] = useState<string | null>(() => new URLSearchParams(window.location.search).get("date"));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ entry?: CommandEntry; date?: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [binOpen, setBinOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(true);
  // The log is the dates that have entries; a date holds up to four categories, one tab each.
  const all = entries.data ?? [];
  const dates = entryDates(all);
  const activeDate = date && dates.includes(date) ? date : dates[0];
  const counts = categoryCounts(all, activeDate);
  const category = pickedCategory ?? categoryFor(all, activeDate, "finance");
  const inDay = dayEntries(all, activeDate, category);
  const selected = inDay.find(e => e.id === selectedId) || inDay[0];
  const categoryLabel = categories.find(c => c.id === category)!.label;
  const openEditor = (entry?: CommandEntry, forDate?: string) => { save.reset(); setNotice(""); setBinOpen(false); setOverviewOpen(false); setEditor({ entry, date: forDate }); };
  const pickDate = (next: string) => { setDate(next); setCategory(categoryFor(all, next, category)); setSelectedId(null); setEditor(null); setBinOpen(false); setNotice(""); };
  const pickCategory = (next: CommandEntryInput["category"]) => { setCategory(next); setSelectedId(null); setEditor(null); setOverviewOpen(false); setNotice(""); };
  const show = (entry: CommandEntry) => { setDate(entry.date); setCategory(entry.category); setSelectedId(entry.id); setEditor(null); setBinOpen(false); setOverviewOpen(false); };
  // Runs an undo, then shows the entry it put back.
  const undoWith = async (run: () => Promise<CommandEntry>) => {
    dismiss();
    try {
      show(await run());
      setNotice("Change undone.");
    } catch (error) {
      toast({ title: "Could not undo", description: serverMessage(error) ?? "Please try again.", variant: "destructive" });
    }
  };
  // An edit is undone by writing the entry back as it was; section order, folds and deleted sections stay as they are now.
  const undoEdit = (previous: CommandEntry) => async () => {
    const current = entries.data?.find(entry => entry.id === previous.id);
    const entry = current ? { ...previous, layout: current.layout, collapsed: current.collapsed, recycledSections: current.recycledSections } : previous;
    await restore.mutateAsync(entry);
    return previous;
  };
  // A delete is undone by restoring it from the Recycled bin, so it also leaves the bin.
  const undoDelete = (recycledId: number) => async () => (await restoreRecycled.mutateAsync(recycledId)).entry;
  const offerUndo = (title: string, run: () => Promise<CommandEntry>) => {
    setNotice("");
    toast({ title, description: "It is in Recycled if you need it later.", duration: 15000, action: <ToastAction altText="Undo" onClick={() => void undoWith(run)}>Undo</ToastAction> });
  };
  const saveEntry = async (input: CommandEntryInput) => {
    const before = editor?.entry;
    try {
      const result = await save.mutateAsync({ id: before?.id, input });
      setDate(result.date); setCategory(result.category); setSelectedId(result.id); setEditor(null);
      if (before) toast({ title: "Entry updated", duration: 15000, action: <ToastAction altText="Undo" onClick={() => void undoWith(undoEdit(before))}>Undo</ToastAction> });
      else setNotice("Strategy entry saved.");
    } catch { /* mutation error is rendered in the editor */ }
  };
  const deleteEntry = async (entry: CommandEntry) => {
    try {
      const { recycledId } = await remove.mutateAsync(entry.id);
      setSelectedId(null);
      // Deleting a date's last entry removes it from the log, so show the newest date again.
      if (!all.some(other => other.id !== entry.id && other.date === entry.date)) { setDate(null); setCategory(null); }
      offerUndo("Entry deleted", undoDelete(recycledId));
    } catch {
      toast({ title: "Could not delete the entry", description: "It is still here. Please try again.", variant: "destructive" });
    }
  };
  // The grip menu's trash deletes one section of the entry, never the whole entry.
  const deleteSection = async (entry: CommandEntry, blockId: string, label: string) => {
    try {
      const { recycledId } = await removeSection.mutateAsync({ id: entry.id, blockId, label });
      offerUndo(`“${label}” deleted`, undoDelete(recycledId));
    } catch {
      toast({ title: "Could not delete that section", description: "It is still here. Please try again.", variant: "destructive" });
    }
  };
  const restoreItem = async (item: RecycledItem) => {
    try {
      show((await restoreRecycled.mutateAsync(item.id)).entry);
      setNotice(`Restored “${item.label}”.`);
    } catch (error) {
      toast({ title: "Could not restore", description: serverMessage(error) ?? "Please try again.", variant: "destructive" });
    }
  };
  return <div className="command-center"><main className="cc-wrap">
    <div className="cc-topline cc-kicker"><span><Radar size={15} />Star command / personal strategy</span><span><LockKeyhole size={12} /><span className="cc-secondary-label">Private strategy journal</span></span></div>
    <header className="cc-hero"><div><p className="cc-kicker">Your attention is the scarce resource.</p><h1>Command Center</h1><span className="cc-tag" data-testid="cc-tag"><NotebookPen aria-hidden size={12} />Strategic planning journal</span><p className="cc-muted">Step above the day-to-day. Debrief the decisions, trade-offs, and next moves that shape your macro goals.</p></div><div className="cc-actions"><ExportMenu entries={entries.data ?? []} overviews={overviews.data} selected={editor ? undefined : selected} /><button className="cc-button primary" onClick={() => openEditor()}><Plus size={16} />New strategy entry</button></div></header>
    <div className="cc-actions" style={{ marginBottom: 20 }}><ImportBriefing onImported={entry => { setDate(entry.date); setCategory(entry.category); setSelectedId(entry.id); setEditor(null); setNotice("Private briefing imported."); }} /></div>
    {notice && <div className="cc-toast" role="status"><Check size={14} style={{ display: "inline", marginRight: 8 }} />{notice}</div>}
    {entries.isLoading ? <div aria-label="Loading strategy entries" aria-busy="true"><div className="cc-skeleton" style={{ height: 70 }} /><div className="cc-skeleton" style={{ height: 250 }} /><div className="cc-skeleton" /></div> : entries.isError ? <div className="cc-empty" role="alert"><Radar size={34} /><h2>Debrief unavailable</h2><p className="cc-muted">Your strategy entries could not be loaded. Check your connection and try again.</p><button className="cc-button" disabled={entries.isFetching} onClick={() => entries.refetch()}><RefreshCw size={14} />{entries.isFetching ? "Retrying…" : "Retry"}</button></div> :
      <div className="cc-workspace"><aside className="cc-log"><div className="cc-log-heading"><span className="cc-kicker">Strategy log</span><span className="cc-kicker">{String(dates.length).padStart(2, "0")}</span></div><div className="cc-entry-list">{dates.map(d => { const marks = categories.filter(c => categoryCounts(all, d)[c.id] > 0); return <button key={d} className={`cc-entry-link ${d === activeDate && !editor && !binOpen ? "active" : ""}`} aria-pressed={d === activeDate && !editor && !binOpen} onClick={() => pickDate(d)}><time dateTime={d}>{formatDate(d)}</time><span className="cc-day-marks" title={marks.map(c => c.label).join(", ")}>{marks.map(c => <c.icon key={c.id} aria-hidden size={12} />)}</span></button>; })}</div>{!dates.length && <p className="cc-muted">No entries yet.</p>}<button type="button" className={`cc-bin-button ${binOpen ? "active" : ""}`} aria-pressed={binOpen} onClick={() => { setBinOpen(open => !open); setEditor(null); setOverviewOpen(false); setNotice(""); }}><Trash2 aria-hidden size={14} />Recycled{(recycled.data?.length ?? 0) > 0 && <b className="cc-category-count">{recycled.data!.length.toLocaleString()}</b>}</button><p className="cc-muted" style={{ marginTop: 20, fontSize: 11 }}>Decisions over distractions.<br />A record of where you choose to focus.</p></aside>
      <div style={{ minWidth: 0 }}>{binOpen ? <RecycleBin items={recycled.data ?? []} loading={recycled.isLoading} error={recycled.isError} restoringId={restoreRecycled.isPending ? restoreRecycled.variables : null} onRestore={item => void restoreItem(item)} onClose={() => setBinOpen(false)} /> : <>{activeDate && <div className="cc-sticky-head"><button type="button" className={`cc-overview-button ${overviewOpen && !editor ? "active" : ""}`} aria-pressed={overviewOpen && !editor} onClick={() => { setOverviewOpen(true); setEditor(null); setNotice(""); }}><LayoutGrid aria-hidden size={18} strokeWidth={1.6} /><span>Overview<small>All four categories on {formatDate(activeDate)}</small></span></button><nav className="cc-categories cc-day-tabs" aria-label={`Categories for ${formatDate(activeDate)}`}>{categories.map(c => <button key={c.id} className={`cc-category ${category === c.id && !overviewOpen ? "active" : ""} ${counts[c.id] ? "" : "empty"}`} aria-pressed={category === c.id && !overviewOpen} onClick={() => pickCategory(c.id)}><c.icon size={20} strokeWidth={1.5} /><span>{c.label}<small>{c.code}</small></span>{counts[c.id] > 0 && <b className="cc-category-count">{counts[c.id]}</b>}</button>)}</nav></div>}
      {overviewOpen && activeDate && !editor ? <DayOverviewPanel key={activeDate} date={activeDate} entries={all} overview={overviews.data?.[activeDate]} overviews={overviews.data} saving={saveOverview.isPending} error={saveOverview.isError ? "Could not save the overview. Please try again." : undefined} onSave={async input => { await saveOverview.mutateAsync({ date: activeDate, input }); }} onOpen={pickCategory} layout={overviewLayout.layout} onLayoutChange={overviewLayout.save} /> : <>
      {!editor && inDay.length > 1 && <div className="cc-day-switch" role="group" aria-label="Entries in this category on this date">{inDay.map(e => <button key={e.id} type="button" className={e.id === selected?.id ? "active" : ""} aria-pressed={e.id === selected?.id} onClick={() => setSelectedId(e.id)}>{e.title}</button>)}</div>}
      {editor ? <EntryForm key={editor.entry?.id || `new-${category}-${editor.date ?? ""}`} entry={editor.entry} category={category} date={editor.date} onSave={saveEntry} onCancel={() => setEditor(null)} pending={save.isPending} error={save.isError ? "Could not save your entry. Your edits are still here; please try again." : undefined} /> : selected ?
        <motion.article key={selected.id} initial={reduced ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .25 }}>
          <header className="cc-brief-header"><p className="cc-kicker">{categoryLabel} / strategy debrief</p><h2>{selected.title}</h2><div className="cc-form-footer"><time className="cc-muted" dateTime={selected.date}>{formatDate(selected.date)}</time><div className="cc-actions"><button className="cc-button" onClick={() => openEditor(selected)}><Pencil size={13} />Edit entry</button><button className="cc-button danger" disabled={remove.isPending} onClick={() => void deleteEntry(selected)}><Trash2 size={13} />Delete entry</button></div></div></header>
          <EntryBoard entry={selected} onEdit={() => openEditor(selected)} onRemoveSection={(blockId, label) => void deleteSection(selected, blockId, label)} onLayoutChange={(id, view) => layout.mutate({ id, ...view })} />
          <div className="cc-footer"><span className="cc-kicker">End of debrief / {categoryLabel}</span><button className="cc-button" onClick={() => openEditor()}><Plus size={13} />Next strategy entry</button></div>
        </motion.article> : activeDate ? <div className="cc-empty"><Compass size={36} strokeWidth={1.3} /><p className="cc-kicker">{categoryLabel} / {formatDate(activeDate)}</p><h2>Nothing logged here yet.</h2><p className="cc-muted">There is no {categoryLabel.toLowerCase()} entry for this date. Add one, or pick another category above.</p><button className="cc-button primary" onClick={() => openEditor(undefined, activeDate)}><Plus size={14} />Add {categoryLabel.toLowerCase()} entry for this date</button></div> : <div className="cc-empty"><Compass size={36} strokeWidth={1.3} /><p className="cc-kicker">{categoryLabel}</p><h2>Set the next direction.</h2><p className="cc-muted">Name the goal, consider the trade-offs, and decide where your attention belongs. Your first strategy entry starts here.</p><button className="cc-button primary" onClick={() => openEditor()}><Plus size={14} />Create first entry</button></div>}</>}</>}</div></div>}
  </main></div>;
}
