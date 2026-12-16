import { ChevronDown, Download } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { downloadCSV } from "@/lib/csv-export";
import { commandAllFilename, commandEntriesToCSV, commandEntryFilename } from "@/lib/command-center-csv";
import { commandCategoryLabels, type CommandEntry } from "@shared/command-center";

// Top-right export: the entry on screen, or everything in every category. Both download a CSV.
export function ExportMenu({ entries, selected }: { entries: readonly CommandEntry[]; selected?: CommandEntry }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="cc-button" data-testid="cc-export"><Download size={14} />Export<ChevronDown size={13} /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="cc-dialog cc-export-menu">
        <DropdownMenuItem disabled={!selected} data-testid="cc-export-page"
          onSelect={() => { if (selected) downloadCSV(commandEntryFilename(selected), commandEntriesToCSV([selected])); }}>
          <span><b>Export this page</b><small>{selected ? `${commandCategoryLabels[selected.category]} · ${selected.title} · CSV` : "Open an entry to export it"}</small></span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!entries.length} data-testid="cc-export-all"
          onSelect={() => downloadCSV(commandAllFilename(), commandEntriesToCSV(entries))}>
          <span><b>Export all</b><small>{entries.length} {entries.length === 1 ? "entry" : "entries"}, every category · CSV</small></span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
