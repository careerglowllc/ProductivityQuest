import { useMemo, useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  HeartHandshake, Plus, Pencil, Trash2, X, Check, Heart, Waves, Sparkle,
  Undo2, Redo2, Download, Search, Paperclip, ArrowRightLeft, ArrowLeft,
} from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { subscribeUserDataRefresh } from "@/lib/synced-storage";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { AttachmentArea } from "@/components/attachment-area";
import type { QuestAttachment } from "@/lib/attachments";
import { rowsToCSV, downloadCSV, type CSVExport } from "@/lib/csv-export";
import { useSwipeDownToClose } from "@/hooks/use-swipe-down-to-close";
import { Link } from "wouter";
import { RelatedJournalNav } from "@/components/journal-ui";
import "@/components/command-center/command-center.css";
import { GlewDoneToday } from "@/components/glew-done-today";

// "journal-" prefix so this rides the existing localStorage → server sync (see synced-storage.ts).
const STORAGE_KEY = "journal-daily-gews-v1";

type GlewCategory = "gratitudes" | "wins" | "exciteds" | "sadnesses";

type GlewLine = { text: string; attachments?: QuestAttachment[] };

type GlewEntry = {
  date: string; // YYYY-MM-DD
  gratitudes: GlewLine[];
  wins: GlewLine[];
  exciteds: GlewLine[];
  sadnesses: GlewLine[];
  updatedAt: string;
};

// Colors/icons match the Life OS reference: blue for Lessons, ochre for Gratitudes,
// sage for Wins, terracotta for Exciteds. Category meaning is always also a label, never color-only.
const CATEGORY_META: Record<GlewCategory, { label: string; tag: string; icon: typeof Heart; color: string; prompt: string; placeholder: string; description: string }> = {
  sadnesses: { label: "Lessons", tag: "01 / LEARN", icon: Waves, color: "#768fc0", prompt: "What is weighing on you today?", placeholder: "Something that's weighing on you…", description: "Mistakes made or ways you didn't live up to what you wanted — what's the lesson, and what actionable advice will you take from this going forward?" },
  gratitudes: { label: "Gratitudes", tag: "02 / THANKS", icon: Heart, color: "#c28b43", prompt: "What are you grateful for today?", placeholder: "Something you're grateful for…", description: "Self-explanatory — things you're grateful for." },
  wins: { label: "Wins", tag: "03 / PROUD", icon: Check, color: "#5d9279", prompt: "What went well today?", placeholder: "Something that went well…", description: "Things that went well, that you're proud of, or that you did." },
  exciteds: { label: "Exciteds", tag: "04 / AHEAD", icon: Sparkle, color: "#b77463", prompt: "What are you looking forward to?", placeholder: "Something you're excited about…", description: "What are you excited for — tomorrow, the future, things like that?" },
};
const CATEGORY_ORDER: GlewCategory[] = ["sadnesses", "gratitudes", "wins", "exciteds"];

function todayStr(): string {
  const d = new Date();
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function emptyEntry(date: string): GlewEntry {
  return { date, gratitudes: [], wins: [], exciteds: [], sadnesses: [], updatedAt: "" };
}

function fmtDateFull(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

function fmtDateLong(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

function fmtTime(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function loadEntries(): GlewEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return (JSON.parse(raw) as any[]).map(normalizeEntry);
  } catch { /* ignore */ }
  return [];
}

// Migrates older entries (lines stored as plain strings) into the { text, attachments } shape.
function normalizeLine(item: string | GlewLine): GlewLine {
  return typeof item === "string" ? { text: item } : item;
}

function normalizeEntry(e: any): GlewEntry {
  return {
    date: e.date,
    gratitudes: (e.gratitudes || []).map(normalizeLine),
    wins: (e.wins || []).map(normalizeLine),
    exciteds: (e.exciteds || []).map(normalizeLine),
    sadnesses: (e.sadnesses || []).map(normalizeLine),
    updatedAt: e.updatedAt || "",
  };
}

// Pure builder (no side effects) so the Settings page's "Export All" master export can reuse it.
// One row per logged line (across all days), since a day can have several lines per category.
export function buildDailyGlewCSVExport(): CSVExport {
  const entries = loadEntries();
  const headers = ["Date", "Category", "Entry", "Attachments"];
  const rows: string[][] = [];
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  for (const e of sorted) {
    for (const cat of CATEGORY_ORDER) {
      for (const line of e[cat]) {
        rows.push([
          fmtDateFull(e.date),
          CATEGORY_META[cat].label,
          line.text,
          line.attachments && line.attachments.length > 0 ? `${line.attachments.length} file(s)` : "",
        ]);
      }
    }
  }
  return { folder: "Journal", filename: "daily-gews.csv", content: rowsToCSV(headers, rows) };
}

// Category picker: a colored icon trigger that opens a small labeled list — used both as the
// composer's category selector (bordered box) and as a per-reflection "recategorize" action
// (bare icon-button, matching the neighboring edit/delete buttons).
function GlewCategoryPicker({
  value, onChange, size = "md", bare = false, title,
}: { value: GlewCategory; onChange: (cat: GlewCategory) => void; size?: "sm" | "md"; bare?: boolean; title?: string }) {
  const [open, setOpen] = useState(false);
  const meta = CATEGORY_META[value];
  const Icon = meta.icon;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {bare ? (
          <button
            type="button"
            title={title || "Recategorize reflection"}
            aria-label={title || `Recategorize reflection (currently ${meta.label})`}
            className="cc-glew-tool"
          >
            <ArrowRightLeft aria-hidden size={14} />
          </button>
        ) : (
          <button
            type="button"
            title={`Category: ${meta.label}`}
            aria-label={`Category: ${meta.label}. Click to change.`}
            className={`cc-glew-cat ${size === "sm" ? "sm" : ""}`}
            style={{ color: meta.color }}
          >
            <Icon aria-hidden size={size === "sm" ? 14 : 20} />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="cc-dialog cc-glew-menu w-[210px] p-1.5">
        <div role="listbox" aria-label="Reflection category">
          {CATEGORY_ORDER.map((cat) => {
            const m = CATEGORY_META[cat];
            const CatIcon = m.icon;
            const active = cat === value;
            return (
              <button
                key={cat}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => { onChange(cat); setOpen(false); }}
                className={`cc-glew-option ${active ? "active" : ""}`}
              >
                <CatIcon aria-hidden size={16} style={{ color: m.color }} />
                {m.label}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function JournalDailyGlewPage() {
  const isMobile = useIsMobile();
  const { toast, dismiss } = useToast();
  const [entries, setEntries] = useState<GlewEntry[]>(loadEntries);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [originalDate, setOriginalDate] = useState<string | null>(null);
  const [form, setForm] = useState<GlewEntry>(emptyEntry(todayStr()));
  const [drafts, setDrafts] = useState<Record<GlewCategory, string>>({ gratitudes: "", wins: "", exciteds: "", sadnesses: "" });
  const [draftAttachments, setDraftAttachments] = useState<Record<GlewCategory, QuestAttachment[]>>({ gratitudes: [], wins: [], exciteds: [], sadnesses: [] });
  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);
  const [editingLine, setEditingLine] = useState<{ cat: GlewCategory; idx: number } | null>(null);
  const [editingLineText, setEditingLineText] = useState("");
  const [lastUndo, setLastUndo] = useState<{ label: string; undo: () => void } | null>(null);
  const [lastRedo, setLastRedo] = useState<{ label: string; redo: () => void } | null>(null);
  const { swipeCallbackRef } = useSwipeDownToClose(dialogOpen, setDialogOpen, isMobile, "translate(-50%, -50%)");

  // Composer — the primary capture path: one category, one reflection at a time, appended to today.
  const [composerCategory, setComposerCategory] = useState<GlewCategory>("wins");
  const [composerDraft, setComposerDraft] = useState("");
  const [composerAttachments, setComposerAttachments] = useState<QuestAttachment[]>([]);
  const [search, setSearch] = useState("");
  // The log on the left picks a date (or "all"); the category tabs filter what is shown.
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<GlewCategory | "all">("all");

  // Inline per-reflection edit in the main history list (separate from the complete-day dialog's editor).
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  // Pick up entries added on another device (e.g. mobile) without needing a manual refresh.
  useEffect(() => subscribeUserDataRefresh(() => setEntries(loadEntries())), []);

  function persist(next: GlewEntry[]) {
    setEntries(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  }

  // Snapshot the current list before a mutation so it can be restored via the Undo button/toast,
  // and re-applied via the Redo button if that undo is triggered.
  function persistWithUndo(next: GlewEntry[], label: string) {
    const previous = entries;
    persist(next);
    setLastRedo(null); // a fresh change invalidates any pending redo
    const undo = () => {
      persist(previous);
      setLastUndo(null);
      const redo = () => {
        persist(next);
        setLastRedo(null);
        setLastUndo({ label, undo });
        toast({ title: "Change redone", duration: 2000 });
      };
      setLastRedo({ label, redo });
      toast({ title: "Change undone", duration: 2000 });
    };
    setLastUndo({ label, undo });
    return undo;
  }

  const sortedDesc = useMemo(() => [...entries].sort((a, b) => b.date.localeCompare(a.date)), [entries]);
  const totalLines = useMemo(
    () => entries.reduce((n, e) => n + CATEGORY_ORDER.reduce((m, c) => m + e[c].length, 0), 0),
    [entries],
  );

  function openAdd() {
    // If today already has an entry, open it for editing instead of a blank form —
    // otherwise saving would silently wipe out whatever was already logged today.
    const today = todayStr();
    const existing = entries.find((e) => e.date === today);
    if (existing) {
      openEdit(existing);
      return;
    }
    setForm(emptyEntry(today));
    setDrafts({ gratitudes: "", wins: "", exciteds: "", sadnesses: "" });
    setDraftAttachments({ gratitudes: [], wins: [], exciteds: [], sadnesses: [] });
    setOriginalDate(null);
    setEditingLine(null);
    setDialogOpen(true);
  }

  function openEdit(e: GlewEntry) {
    setForm({ ...e });
    setDrafts({ gratitudes: "", wins: "", exciteds: "", sadnesses: "" });
    setDraftAttachments({ gratitudes: [], wins: [], exciteds: [], sadnesses: [] });
    setOriginalDate(e.date);
    setEditingLine(null);
    setDialogOpen(true);
  }

  function addItem(cat: GlewCategory) {
    const val = drafts[cat].trim();
    if (!val) return;
    setForm({ ...form, [cat]: [...form[cat], { text: val, attachments: draftAttachments[cat] }] });
    setDrafts({ ...drafts, [cat]: "" });
    setDraftAttachments({ ...draftAttachments, [cat]: [] });
  }

  function removeItem(cat: GlewCategory, idx: number) {
    setForm({ ...form, [cat]: form[cat].filter((_, i) => i !== idx) });
  }

  function startLineEdit(cat: GlewCategory, idx: number) {
    setEditingLine({ cat, idx });
    setEditingLineText(form[cat][idx].text);
  }

  function cancelLineEdit() {
    setEditingLine(null);
    setEditingLineText("");
  }

  function saveLineEdit() {
    if (!editingLine) return;
    const text = editingLineText.trim();
    if (!text) { cancelLineEdit(); return; }
    const { cat, idx } = editingLine;
    setForm({ ...form, [cat]: form[cat].map((line, i) => (i === idx ? { ...line, text } : line)) });
    cancelLineEdit();
  }

  function save() {
    if (!form.date) return;
    const now = new Date().toISOString();
    // Auto-commit any typed-but-not-yet-added drafts so closing right after typing
    // never silently discards them.
    const finalForm: GlewEntry = { ...form };
    for (const cat of CATEGORY_ORDER) {
      const val = drafts[cat].trim();
      if (val) finalForm[cat] = [...finalForm[cat], { text: val, attachments: draftAttachments[cat] }];
    }
    const withoutOld = originalDate ? entries.filter((e) => e.date !== originalDate) : entries;
    const withoutSameDate = withoutOld.filter((e) => e.date !== finalForm.date);
    const undo = persistWithUndo([{ ...finalForm, updatedAt: now }, ...withoutSameDate], `${originalDate ? "Edited" : "Added"} entry for ${fmtDateFull(finalForm.date)}`);
    setDialogOpen(false);
    setOriginalDate(null);
    setPickedDate(finalForm.date);
    toast({
      title: "Changes saved",
      duration: 5000,
      action: <ToastAction altText="Undo" onClick={() => { dismiss(); undo(); }}>Undo</ToastAction>,
    });
  }

  function remove(date: string) {
    const undo = persistWithUndo(entries.filter((e) => e.date !== date), `Deleted entry for ${fmtDateFull(date)}`);
    setConfirmDeleteDate(null);
    toast({
      title: "Entry deleted",
      duration: 5000,
      action: <ToastAction altText="Undo" onClick={() => { dismiss(); undo(); }}>Undo</ToastAction>,
    });
  }

  function handleExport() {
    const { filename, content } = buildDailyGlewCSVExport();
    downloadCSV(filename.replace(/\.csv$/, `_${new Date().toISOString().slice(0, 10)}.csv`), content);
  }

  // Primary capture path: append one reflection to today's entry (creating it if needed), in the
  // selected category. The category stays selected so several of the same kind can be logged in a row.
  function addReflection() {
    const text = composerDraft.trim();
    if (!text) return;
    const today = todayStr();
    const existing = entries.find((e) => e.date === today);
    const base = existing ? { ...existing } : emptyEntry(today);
    const updated: GlewEntry = {
      ...base,
      [composerCategory]: [...base[composerCategory], { text, attachments: composerAttachments }],
      updatedAt: new Date().toISOString(),
    };
    persistWithUndo([updated, ...entries.filter((e) => e.date !== today)], "Reflection added");
    setPickedDate(today);
    setComposerDraft("");
    setComposerAttachments([]);
  }

  function lineKey(date: string, cat: GlewCategory, idx: number) {
    return `${date}:${cat}:${idx}`;
  }

  function startInlineEdit(date: string, cat: GlewCategory, idx: number, text: string) {
    setEditingKey(lineKey(date, cat, idx));
    setEditingText(text);
  }

  function cancelInlineEdit() {
    setEditingKey(null);
    setEditingText("");
  }

  function saveInlineEdit(date: string, cat: GlewCategory, idx: number) {
    const text = editingText.trim();
    if (!text) { cancelInlineEdit(); return; }
    const next = entries.map((e) =>
      e.date !== date ? e : { ...e, [cat]: e[cat].map((l, i) => (i === idx ? { ...l, text } : l)), updatedAt: new Date().toISOString() },
    );
    persistWithUndo(next, "Reflection edited");
    cancelInlineEdit();
  }

  function recategorizeLine(date: string, cat: GlewCategory, idx: number, newCat: GlewCategory) {
    if (newCat === cat) return;
    const next = entries.map((e) => {
      if (e.date !== date) return e;
      const line = e[cat][idx];
      return { ...e, [cat]: e[cat].filter((_, i) => i !== idx), [newCat]: [...e[newCat], line], updatedAt: new Date().toISOString() };
    });
    persistWithUndo(next, "Reflection recategorized");
  }

  function deleteLine(date: string, cat: GlewCategory, idx: number) {
    const next = entries.map((e) =>
      e.date !== date ? e : { ...e, [cat]: e[cat].filter((_, i) => i !== idx), updatedAt: new Date().toISOString() },
    );
    persistWithUndo(next, "Reflection deleted");
  }

  const q = search.trim().toLowerCase();
  const catOn = (cat: GlewCategory) => filterCat === "all" || cat === filterCat;
  const linesOf = (e: GlewEntry, onlyFilter = true) => CATEGORY_ORDER
    .flatMap((cat) => e[cat].map((line, idx) => ({ cat, idx, line })))
    .filter(({ cat, line }) => (!onlyFilter || catOn(cat)) && (!q || line.text.toLowerCase().includes(q)));
  // The log on the left picks one date, or every date at once; the tabs filter what is shown by category.
  const view = pickedDate === "all" ? "all" : pickedDate && sortedDesc.some((e) => e.date === pickedDate) ? pickedDate : (sortedDesc[0]?.date ?? "all");
  const viewEntry = view === "all" ? undefined : sortedDesc.find((e) => e.date === view);
  const logDays = q ? sortedDesc.filter((e) => linesOf(e, false).length > 0) : sortedDesc;
  const tabCounts = Object.fromEntries(CATEGORY_ORDER.map((cat) => [cat, (viewEntry ? [viewEntry] : sortedDesc).reduce((n, e) => n + e[cat].length, 0)])) as Record<GlewCategory, number>;
  const tabTotal = CATEGORY_ORDER.reduce((n, cat) => n + tabCounts[cat], 0);
  const scopeLabel = viewEntry ? fmtDateLong(viewEntry.date) : "Every date";

  const renderLine = (date: string, cat: GlewCategory, idx: number, line: GlewLine, showCategory: boolean) => {
    const meta = CATEGORY_META[cat];
    const Icon = meta.icon;
    const key = lineKey(date, cat, idx);
    const isEditing = editingKey === key;
    return (
      <div key={key} className="cc-glew-line">
        <span className="cc-glew-dot" style={{ background: `${meta.color}26`, color: meta.color }}><Icon aria-hidden size={14} /></span>
        <div className="cc-glew-body">
          {showCategory && <span className="cc-kicker" style={{ color: meta.color }}>{meta.label}</span>}
          {isEditing ? (
            <div className="cc-glew-edit">
              <Textarea
                value={editingText}
                onChange={(ev) => setEditingText(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); saveInlineEdit(date, cat, idx); }
                  if (ev.key === "Escape") { ev.preventDefault(); cancelInlineEdit(); }
                }}
                autoFocus
                rows={3}
                className="cc-glew-textarea min-h-[76px] flex-1 resize-y text-[13px]"
              />
              <button type="button" className="cc-glew-tool" onClick={() => saveInlineEdit(date, cat, idx)} title="Save" aria-label="Save reflection"><Check size={15} /></button>
              <button type="button" className="cc-glew-tool" onClick={cancelInlineEdit} title="Cancel" aria-label="Cancel editing"><X size={15} /></button>
            </div>
          ) : (
            <>
              <p className="cc-glew-text">{line.text}</p>
              {line.attachments && line.attachments.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <AttachmentArea attachments={line.attachments} onChange={() => {}} disabled showHint={false}>{null}</AttachmentArea>
                </div>
              )}
            </>
          )}
        </div>
        {!isEditing && (
          <div className="cc-glew-actions">
            <button type="button" className="cc-glew-tool" onClick={() => startInlineEdit(date, cat, idx, line.text)} title="Edit reflection" aria-label="Edit reflection"><Pencil size={14} /></button>
            <GlewCategoryPicker value={cat} onChange={(newCat) => recategorizeLine(date, cat, idx, newCat)} size="sm" bare />
            <button type="button" className="cc-glew-tool danger" onClick={() => deleteLine(date, cat, idx)} title="Delete reflection" aria-label="Delete reflection"><Trash2 size={14} /></button>
          </div>
        )}
      </div>
    );
  };

  // One panel per category for a single date, or one per date when every date is shown.
  const renderBody = () => {
    if (sortedDesc.length === 0) {
      return (
        <div className="cc-empty">
          <HeartHandshake size={36} strokeWidth={1.3} />
          <p className="cc-kicker">Daily GLEW</p>
          <h2>Make room for the first check-in.</h2>
          <p className="cc-muted">Four honest lines can change the shape of a day. Write your first reflection above and choose its category.</p>
        </div>
      );
    }
    if (viewEntry) {
      const groups = CATEGORY_ORDER.filter(catOn).map((cat) => ({ cat, lines: linesOf(viewEntry).filter((l) => l.cat === cat) })).filter((g) => g.lines.length > 0);
      const total = CATEGORY_ORDER.reduce((n, cat) => n + viewEntry[cat].length, 0);
      return (
        <article>
          <header className="cc-brief-header">
            <p className="cc-kicker">{filterCat === "all" ? "All categories" : CATEGORY_META[filterCat].label} / daily reflection</p>
            <h2>{fmtDateFull(viewEntry.date)}</h2>
            <div className="cc-form-footer">
              <span className="cc-muted">{total} reflection{total === 1 ? "" : "s"}{viewEntry.updatedAt && ` · saved ${fmtTime(viewEntry.updatedAt)}`}</span>
              <div className="cc-actions">
                <button type="button" className="cc-button" onClick={() => openEdit(viewEntry)}><Pencil size={13} />Edit day</button>
                <button type="button" className="cc-button danger" onClick={() => setConfirmDeleteDate(viewEntry.date)}><Trash2 size={13} />Delete day</button>
              </div>
            </div>
          </header>
          {groups.length === 0 ? (
            <div className="cc-empty">
              <Search size={32} strokeWidth={1.3} />
              <h2>{q ? "Nothing found here." : `No ${filterCat === "all" ? "reflections" : CATEGORY_META[filterCat].label.toLowerCase()} on this date.`}</h2>
              <p className="cc-muted">{q ? "Try another word or clear your search." : "Add one above, or pick another category."}</p>
            </div>
          ) : groups.map(({ cat, lines }) => {
            const meta = CATEGORY_META[cat];
            const Icon = meta.icon;
            return (
              <section key={cat} className="cc-panel cc-glew-group" aria-label={meta.label}>
                <div className="cc-section-heading"><Icon style={{ color: meta.color }} /><h3>{meta.label}</h3><span className="cc-section-number">{lines.length}</span></div>
                {filterCat !== "all" && <p className="cc-muted" style={{ margin: "-6px 0 12px" }}>{meta.description}</p>}
                <div className="cc-glew-lines">{lines.map(({ idx, line }) => renderLine(viewEntry.date, cat, idx, line, false))}</div>
              </section>
            );
          })}
        </article>
      );
    }
    const shown = sortedDesc.map((e) => ({ e, lines: linesOf(e) })).filter((d) => d.lines.length > 0);
    if (shown.length === 0) {
      return (
        <div className="cc-empty">
          <Search size={32} strokeWidth={1.3} />
          <h2>Nothing found here.</h2>
          <p className="cc-muted">{q ? "Try another word or clear your search." : "No reflections in this category yet."}</p>
        </div>
      );
    }
    return (
      <div>
        {shown.map(({ e, lines }) => (
          <section key={e.date} className="cc-panel cc-glew-group" aria-label={fmtDateFull(e.date)}>
            <div className="cc-section-heading">
              <button type="button" className="cc-glew-datelink" onClick={() => setPickedDate(e.date)} title="Open this date"><h3>{fmtDateFull(e.date)}</h3></button>
              <span className="cc-section-number">{lines.length}</span>
            </div>
            <div className="cc-glew-lines">{lines.map(({ cat, idx, line }) => renderLine(e.date, cat, idx, line, true))}</div>
          </section>
        ))}
      </div>
    );
  };

  return (
    <div className="command-center cc-glew">
      <main className="cc-wrap">
        <div className="cc-topline cc-kicker">
          <span><Link href="/journal" className="cc-glew-back"><ArrowLeft aria-hidden size={13} />Back to Journal</Link></span>
          <span><HeartHandshake size={13} /><span className="cc-secondary-label">Daily check-in</span></span>
        </div>
        <header className="cc-hero">
          <div>
            <p className="cc-kicker">Gratitudes · Wins · Exciteds · Lessons</p>
            <h1>Daily GLEW</h1>
            <span className="cc-tag" data-testid="glew-tag"><HeartHandshake aria-hidden size={12} />{sortedDesc.length} {sortedDesc.length === 1 ? "day" : "days"} · {totalLines} reflection{totalLines === 1 ? "" : "s"} kept</span>
            <p className="cc-muted">A short daily check-in: what you're grateful for, what went well, what you're excited about, and what's weighing on you.</p>
          </div>
          <div className="cc-actions">
            <button type="button" className="cc-button" disabled={!lastUndo} onClick={() => lastUndo?.undo()} title={lastUndo?.label || "No changes to undo"}><Undo2 size={14} />Undo</button>
            <button type="button" className="cc-button" disabled={!lastRedo} onClick={() => lastRedo?.redo()} title={lastRedo?.label ? `Redo: ${lastRedo.label}` : "No changes to redo"}><Redo2 size={14} />Redo</button>
            <button type="button" className="cc-button" disabled={entries.length === 0} onClick={handleExport}><Download size={14} />Export CSV</button>
          </div>
        </header>
        <div className="cc-glew-related"><RelatedJournalNav /></div>

        <div className="cc-workspace">
          <aside className="cc-log">
            <div className="cc-log-heading"><span className="cc-kicker">Reflection log</span><span className="cc-kicker">{String(sortedDesc.length).padStart(2, "0")}</span></div>
            <div className="cc-entry-list">
              <button type="button" className={`cc-entry-link ${view === "all" ? "active" : ""}`} aria-pressed={view === "all"} onClick={() => setPickedDate("all")}>
                <time>All dates</time>
                <span className="cc-day-marks">{totalLines} reflection{totalLines === 1 ? "" : "s"}</span>
              </button>
              {logDays.map((e) => {
                const marks = CATEGORY_ORDER.filter((cat) => e[cat].length > 0);
                return (
                  <button type="button" key={e.date} className={`cc-entry-link ${e.date === view ? "active" : ""}`} aria-pressed={e.date === view} onClick={() => setPickedDate(e.date)}>
                    <time dateTime={e.date}>{fmtDateLong(e.date)}</time>
                    <span className="cc-day-marks" title={marks.map((cat) => CATEGORY_META[cat].label).join(", ")}>{marks.map((cat) => { const MarkIcon = CATEGORY_META[cat].icon; return <MarkIcon key={cat} aria-hidden size={12} />; })}</span>
                  </button>
                );
              })}
            </div>
            {q && logDays.length === 0 && <p className="cc-muted">No date matches “{search.trim()}”.</p>}
            <p className="cc-muted" style={{ marginTop: 20, fontSize: 11 }}>Four honest lines<br />can change the shape of a day.</p>
          </aside>

          <div style={{ minWidth: 0 }}>
            <GlewDoneToday />

            {/* Composer — one category, one reflection at a time */}
            <section className="cc-panel cc-glew-composer" aria-label="Add a reflection">
              <div className="cc-section-heading">
                <Plus />
                <h3>{CATEGORY_META[composerCategory].prompt}</h3>
                <span className="cc-section-number">Enter to add · Shift+Enter for a new line</span>
              </div>
              <div className="cc-glew-compose-row">
                <GlewCategoryPicker value={composerCategory} onChange={setComposerCategory} size="md" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <AttachmentArea attachments={composerAttachments} onChange={setComposerAttachments} showHint={false}>
                    <Textarea
                      value={composerDraft}
                      onChange={(e) => setComposerDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addReflection(); }
                      }}
                      placeholder={CATEGORY_META[composerCategory].prompt}
                      rows={1}
                      className="cc-glew-textarea min-h-[44px] max-h-[130px] resize-y pr-10"
                    />
                  </AttachmentArea>
                </div>
              </div>
              <div className="cc-form-footer" style={{ marginTop: 14 }}>
                <span className="cc-muted cc-glew-attach"><Paperclip aria-hidden size={13} /> Attach a file</span>
                <button type="button" className="cc-button primary" onClick={addReflection}><Plus size={14} />Add reflection</button>
              </div>
            </section>

            <div className="cc-sticky-head">
              <button type="button" className={`cc-overview-button ${filterCat === "all" ? "active" : ""}`} aria-pressed={filterCat === "all"} onClick={() => setFilterCat("all")}>
                <HeartHandshake aria-hidden size={18} strokeWidth={1.6} />
                <span>All reflections<small>{tabTotal} on {scopeLabel}</small></span>
              </button>
              <nav className="cc-categories cc-day-tabs" aria-label="Filter reflections by category">
                {CATEGORY_ORDER.map((cat) => {
                  const meta = CATEGORY_META[cat];
                  const Icon = meta.icon;
                  const active = filterCat === cat;
                  return (
                    <button type="button" key={cat} className={`cc-category ${active ? "active" : ""} ${tabCounts[cat] ? "" : "empty"}`} aria-pressed={active} onClick={() => setFilterCat(active ? "all" : cat)}>
                      <Icon size={20} strokeWidth={1.5} style={{ color: meta.color }} />
                      <span>{meta.label}<small>{meta.tag}</small></span>
                      {tabCounts[cat] > 0 && <b className="cc-category-count">{tabCounts[cat]}</b>}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="cc-glew-search">
              <Search aria-hidden size={14} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search your reflections…"
                aria-label="Search daily reflections"
              />
              {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search"><X size={14} /></button>}
            </div>

            {renderBody()}
          </div>
        </div>

      {/* Editor dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="cc-dialog bg-[var(--jrnl-paper)] border border-[var(--jrnl-line)] text-[var(--jrnl-ink)] max-w-2xl max-h-[90vh] overflow-y-auto">
          <div ref={isMobile ? swipeCallbackRef : undefined} className="contents">
          {isMobile && (
            <div className="flex justify-center pb-2 -mt-1">
              <div className="w-12 h-1.5 rounded-full bg-[var(--jrnl-line)]" />
            </div>
          )}
          <DialogHeader>
            <DialogTitle className="jrnl-display text-xl text-[var(--jrnl-ink)] flex items-center gap-2">
              <HeartHandshake className="h-5 w-5 text-[var(--jrnl-rose)]" />
              {originalDate ? "Edit Daily GLEW Entry" : "New Daily GLEW Entry"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="glew-date">Date</Label>
              <Input
                id="glew-date"
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="bg-[var(--jrnl-paper-2)] border-[var(--jrnl-line)] text-[var(--jrnl-ink)] max-w-[200px]"
              />
            </div>

            {CATEGORY_ORDER.map((cat) => {
              const meta = CATEGORY_META[cat];
              const Icon = meta.icon;
              return (
                <div key={cat} className="space-y-2 border-t border-[var(--jrnl-line)] pt-3">
                  <Label className="flex items-center gap-1.5" style={{ color: meta.color }}>
                    <Icon className="h-4 w-4" /> {meta.label}
                  </Label>
                  {form[cat].length > 0 && (
                    <ul className="space-y-1">
                      {form[cat].map((item, idx) => {
                        const isEditingLine = editingLine?.cat === cat && editingLine.idx === idx;
                        return (
                          <li key={idx} className="flex items-start justify-between gap-2 bg-[var(--jrnl-paper-2)] border border-[var(--jrnl-line)] rounded-lg px-3 py-1.5 text-sm text-[var(--jrnl-ink)]">
                            {isEditingLine ? (
                              <>
                                <Textarea
                                  value={editingLineText}
                                  onChange={(e) => setEditingLineText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveLineEdit(); }
                                    if (e.key === "Escape") { e.preventDefault(); cancelLineEdit(); }
                                  }}
                                  autoFocus
                                  rows={3}
                                  className="flex-1 min-h-[76px] resize-y bg-[var(--jrnl-paper)] border-[var(--jrnl-line)] text-sm text-[var(--jrnl-ink)]"
                                />
                                <div className="flex items-center gap-1 shrink-0">
                                  <button onClick={saveLineEdit} title="Save" className="text-emerald-400 hover:text-emerald-300">
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                  <button onClick={cancelLineEdit} title="Cancel" className="text-[var(--jrnl-muted)] hover:text-red-400">
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="flex-1 min-w-0">
                                  <span>{item.text}</span>
                                  {item.attachments && item.attachments.length > 0 && (
                                    <div className="mt-1.5">
                                      <AttachmentArea attachments={item.attachments} onChange={() => {}} disabled showHint={false}>
                                        {null}
                                      </AttachmentArea>
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button onClick={() => startLineEdit(cat, idx)} title="Edit" className="text-[var(--jrnl-muted)] hover:text-[var(--jrnl-rose)]">
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button onClick={() => removeItem(cat, idx)} title="Remove" className="text-[var(--jrnl-muted)] hover:text-red-400">
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="flex gap-2 items-start">
                    <AttachmentArea
                      attachments={draftAttachments[cat]}
                      onChange={(next) => setDraftAttachments({ ...draftAttachments, [cat]: next })}
                      showHint={false}
                      className="flex-1"
                    >
                      <Input
                        value={drafts[cat]}
                        onChange={(e) => setDrafts({ ...drafts, [cat]: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItem(cat); } }}
                        onBlur={() => addItem(cat)}
                        placeholder={meta.placeholder}
                        className="bg-[var(--jrnl-paper-2)] border-[var(--jrnl-line)] text-[var(--jrnl-ink)] placeholder:text-[var(--jrnl-muted)] pr-10"
                      />
                    </AttachmentArea>
                    <Button type="button" variant="outline" onClick={() => addItem(cat)} className="shrink-0">
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={save} className="bg-[var(--jrnl-sage)] hover:bg-[var(--jrnl-sage-deep)] text-white" disabled={!form.date}>
              {originalDate ? "Save Changes" : "Add Entry"}
            </Button>
          </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!confirmDeleteDate} onOpenChange={(o) => !o && setConfirmDeleteDate(null)}>
        <DialogContent className="cc-dialog bg-[var(--jrnl-paper)] border border-[var(--jrnl-line)] text-[var(--jrnl-ink)] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this entry?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-[var(--jrnl-muted)]">
            {confirmDeleteDate && `This will remove the Daily GLEW entry for ${fmtDateFull(confirmDeleteDate)}.`}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeleteDate(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => confirmDeleteDate && remove(confirmDeleteDate)}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </main>
    </div>
  );
}
