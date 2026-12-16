import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { CommandEntry, DayOverview } from "@shared/command-center";
import { commandEntryPdfFilename, commandPdfBundleFilename, pageSlices, pdfBundle, type Span } from "@/lib/command-center-pdf";
import { categories } from "./categories";
import { DayOverviewPanel } from "./day-overview";
import { EntryBoard } from "./entry-board";
import { StillContext } from "./still";

// Drawn 800px wide (about the width the board has on screen), onto US Letter with 30pt margins, at 2x for sharp text.
const WIDTH = 800, SCALE = 2, PAGE_W = 612, PAGE_H = 792, MARGIN = 30;
const PT_PER_PX = (PAGE_W - MARGIN * 2) / WIDTH;
const PAGE_PX = Math.floor((PAGE_H - MARGIN * 2) / PT_PER_PX);
const BLOCKS = "[data-block], .cc-brief-header, .cc-footer, .cc-overview";
const CARDS = ".cc-business, .cc-metric, .cc-two > div, .cc-decision, .cc-lane, .cc-allocation, .cc-overview-card, .cc-map-root, .cc-north, li, h2, h3, h4";

type Page = { image: string; height: number };
type Progress = (done: number, total: number) => void;

const formatDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

function PdfEntry({ entry }: { entry: CommandEntry }) {
  const label = categories.find(c => c.id === entry.category)!.label;
  return <article>
    <header className="cc-brief-header"><p className="cc-kicker">{label} / strategy debrief</p><h2>{entry.title}</h2><time className="cc-muted" dateTime={entry.date}>{formatDate(entry.date)}</time></header>
    {/* Every section open, in the order it was arranged. */}
    <EntryBoard entry={{ ...entry, collapsed: [] }} onEdit={() => {}} />
    <div className="cc-footer"><span className="cc-kicker">End of debrief / {label}</span></div>
  </article>;
}

// Renders off screen, at rest, and returns the element once charts have measured themselves and fonts are in.
async function renderStill(content: ReactNode) {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${WIDTH}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(<StillContext.Provider value={true}><div className="command-center cc-pdf">{content}</div></StillContext.Provider>));
  const element = host.firstElementChild as HTMLElement;
  element.querySelectorAll("details").forEach(details => { details.open = true; });
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await new Promise(resolve => setTimeout(resolve, 300));
  return { element, dispose: () => { root.unmount(); host.remove(); } };
}

function spansOf(element: HTMLElement) {
  const origin = element.getBoundingClientRect().top;
  const span = (r: DOMRect): Span => ({ top: r.top - origin, bottom: r.bottom - origin });
  const boxes = (selector: string) => Array.from(element.querySelectorAll(selector), el => span(el.getBoundingClientRect())).filter(s => s.bottom > s.top);
  const lines: Span[] = boxes("svg, img, canvas");
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) if (rect.height > 0) lines.push(span(rect));
  }
  return { blocks: boxes(BLOCKS), cards: boxes(CARDS), lines };
}

async function capture(content: ReactNode): Promise<Page[]> {
  const { createContext, destroyContext, domToCanvas } = await import("modern-screenshot");
  const { element, dispose } = await renderStill(content);
  try {
    const slices = pageSlices(element.getBoundingClientRect().height, PAGE_PX, spansOf(element));
    const context = await createContext(element, { width: WIDTH, height: slices[0].end - slices[0].start, scale: SCALE, backgroundColor: getComputedStyle(element).backgroundColor });
    try {
      const pages: Page[] = [];
      // One capture per page, shifted up to that page's slice, so no canvas grows past what a browser allows.
      for (const { start, end } of slices) {
        context.height = end - start;
        context.style = { transform: `translateY(${-start}px)` };
        const canvas = await domToCanvas(context);
        pages.push({ image: canvas.toDataURL("image/jpeg", 0.92), height: end - start });
      }
      return pages;
    } finally { destroyContext(context); }
  } finally { dispose(); }
}

async function toPdf(sections: Page[][], title: string) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "letter", compress: true });
  pdf.setProperties({ title, creator: "ProductivityQuest Command Center" });
  const probe = document.createElement("div");
  probe.className = "command-center";
  document.body.appendChild(probe);
  const [r, g, b] = (getComputedStyle(probe).backgroundColor.match(/\d+/g) ?? ["255", "255", "255"]).map(Number);
  probe.remove();
  let first = true;
  // Each entry starts on a fresh page.
  for (const pages of sections) for (const page of pages) {
    if (!first) pdf.addPage();
    first = false;
    pdf.setFillColor(r, g, b);
    pdf.rect(0, 0, PAGE_W, PAGE_H, "F");
    pdf.addImage(page.image, "JPEG", MARGIN, MARGIN, PAGE_W - MARGIN * 2, page.height * PT_PER_PX);
  }
  return pdf;
}

export async function exportEntryPdf(entry: CommandEntry) {
  const pdf = await toPdf([await capture(<PdfEntry entry={entry} />)], entry.title);
  pdf.save(commandEntryPdfFilename(entry));
}

// Every entry and every date's Overview is drawn once, then shared by the category and date PDFs that include it.
export async function exportAllPdfs(entries: readonly CommandEntry[], overviews: Record<string, DayOverview> | undefined, onProgress?: Progress) {
  const files = pdfBundle(entries);
  const dates = files.flatMap(file => file.overviewDate ? [file.overviewDate] : []);
  const total = entries.length + dates.length;
  let done = 0;
  onProgress?.(done, total);
  const drawn = new Map<string, Page[]>();
  for (const entry of entries) { drawn.set(entry.id, await capture(<PdfEntry entry={entry} />)); onProgress?.(++done, total); }
  const covers = new Map<string, Page[]>();
  for (const date of dates) {
    covers.set(date, await capture(<DayOverviewPanel date={date} entries={entries} overview={overviews?.[date]} onSave={async () => {}} onOpen={() => {}} />));
    onProgress?.(++done, total);
  }
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  for (const file of files) {
    const sections = [...(file.overviewDate ? [covers.get(file.overviewDate)!] : []), ...file.entries.map(entry => drawn.get(entry.id)!)];
    const pdf = await toPdf(sections, file.path.replace(/^.*\//, "").replace(/\.pdf$/, ""));
    zip.file(file.path, pdf.output("arraybuffer"));
  }
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = commandPdfBundleFilename();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
