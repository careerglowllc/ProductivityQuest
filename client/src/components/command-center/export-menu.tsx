import { useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { downloadCSV } from "@/lib/csv-export";
import { commandAllFilename, commandEntriesToCSV, commandEntryFilename } from "@/lib/command-center-csv";
import { commandCategoryLabels, type CommandEntry, type DayOverview } from "@shared/command-center";

// Top-right export: the entry on screen, or everything in every category, as a CSV or as PDFs.
export function ExportMenu({ entries, overviews, selected }: { entries: readonly CommandEntry[]; overviews?: Record<string, DayOverview>; selected?: CommandEntry }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (label: string, work: (progress: (done: number, total: number) => void) => Promise<void>) => {
    setBusy(label);
    try {
      await work((done, total) => setBusy(`${label} ${done}/${total}`));
    } catch {
      toast({ title: "Could not export the PDF", description: "Please try again.", variant: "destructive" });
    } finally { setBusy(null); }
  };
  const pagePdf = () => { if (selected) void run("Exporting PDF…", async () => (await import("./pdf-export")).exportEntryPdf(selected)); };
  const allPdfs = () => void run("Drawing PDFs", async progress => (await import("./pdf-export")).exportAllPdfs(entries, overviews, progress));
  const pageInfo = selected ? `${commandCategoryLabels[selected.category]} · ${selected.title}` : "Open an entry to export it";
  const allInfo = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}, every category`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="cc-button" data-testid="cc-export" disabled={!!busy} aria-busy={!!busy}><Download size={14} />{busy ?? "Export"}{!busy && <ChevronDown size={13} />}</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="cc-dialog cc-export-menu">
        <DropdownMenuLabel className="cc-kicker">CSV</DropdownMenuLabel>
        <DropdownMenuItem disabled={!selected} data-testid="cc-export-page"
          onSelect={() => { if (selected) downloadCSV(commandEntryFilename(selected), commandEntriesToCSV([selected])); }}>
          <span><b>Export this page</b><small>{selected ? `${pageInfo} · CSV` : pageInfo}</small></span>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!entries.length} data-testid="cc-export-all"
          onSelect={() => downloadCSV(commandAllFilename(), commandEntriesToCSV(entries))}>
          <span><b>Export all</b><small>{allInfo} · CSV</small></span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="cc-kicker">PDF</DropdownMenuLabel>
        <DropdownMenuItem disabled={!selected} data-testid="cc-export-page-pdf" onSelect={pagePdf}>
          <span><b>Export this page</b><small>{selected ? `${pageInfo} · PDF, every section open` : pageInfo}</small></span>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!entries.length} data-testid="cc-export-all-pdf" onSelect={allPdfs}>
          <span><b>Export all</b><small>{allInfo} · a PDF per category and per date, zipped</small></span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
