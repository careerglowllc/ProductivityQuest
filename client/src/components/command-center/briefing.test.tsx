import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { commandImportSchema, type CommandBriefing, type CommandEntry } from "@shared/command-center";
import { EntryBoard } from "./entry-board";

const full: CommandBriefing = {
  northStar: "Focus", objective: "Decide well", principles: ["Nothing new enters Resolve until something exits."], metrics: [],
  businesses: [{ name: "Example", role: "Core", status: "Protect", thesis: "Keep it", pros: ["Stable"], cons: ["Slow"], actions: ["Measure"], decision: "Continue" }],
  creativeSprint: { budget: "Small", deliverables: ["A"], concepts: ["B"], avoid: [] },
  funnel: ["Visit", "Signup"], diagnostics: [{ signal: "Weak hook", interpretation: "Creative problem." }],
  delegation: { own: ["A"], delegate: ["B"], learn: ["C"], screening: ["D"] },
  capitalLadder: ["One", "Two"], compoundCycle: ["A", "B", "C"], success: ["Done"],
};
const { creativeSprint: _s, delegation: _d, capitalLadder: _l, compoundCycle: _c, success: _o, ...trimmed } = full;
const entry = (briefing: CommandBriefing, extra: Partial<CommandEntry> = {}): CommandEntry => ({
  id: "finance-2026-12-16", category: "finance", title: "Strategy", date: "2026-12-16", notes: "Notes", allocation: [], updatedAt: "2026-12-16T00:00:00.000Z", briefing, ...extra,
});
const render = (briefing: CommandBriefing, extra: Partial<CommandEntry> = {}) => renderToStaticMarkup(<EntryBoard entry={entry(briefing, extra)} onEdit={() => {}} />);
const numbers = (html: string) => Array.from(html.matchAll(/class="cc-section-number">([^<]+)</g), (m) => m[1]);

test("a full briefing shows every section, numbered 01 to 09 in order", () => {
  const html = render(full);
  for (const title of ["Operating principles", "Venture command map", "Creative sprint", "Conversion pathway", "Signal → response", "Founder’s responsibility matrix", "Capital ladder", "Compounding loop", "Definition of success"]) {
    assert.ok(html.includes(title), title);
  }
  assert.deepEqual(numbers(html).filter((n) => /^\d+$/.test(n)), ["01", "02", "03", "04", "05", "06", "07", "08", "09"]);
  for (const label of ["Creative", "Delegation", "Capital", "Success"]) assert.ok(html.includes(`>${label}</button>`), `${label} jump link`);
});

test("a briefing without the creative sprint, responsibility matrix, capital ladder, compounding loop and success shows none of them", () => {
  const html = render(trimmed);
  for (const title of ["Creative sprint", "Founder’s responsibility matrix", "Capital ladder", "Compounding loop", "Definition of success"]) {
    assert.ok(!html.includes(title), `${title} is left out`);
  }
  for (const title of ["Operating principles", "Venture command map", "Conversion pathway", "Signal → response"]) assert.ok(html.includes(title), `${title} stays`);
  for (const label of ["Creative", "Delegation", "Capital", "Success"]) assert.ok(!html.includes(`>${label}</button>`), `${label} jump link is left out`);
  assert.deepEqual(numbers(html).filter((n) => /^\d+$/.test(n)), ["01", "02", "03", "04"], "numbered with no gap where sections were left out");
});

test("empty lists count as left out too, and one of the capital pair can stand alone", () => {
  const html = render({ ...full, creativeSprint: undefined, delegation: undefined, success: [], capitalLadder: [], compoundCycle: ["A", "B"] });
  assert.ok(!html.includes("Capital ladder") && !html.includes("Definition of success") && html.includes("Compounding loop"));
  assert.ok(html.includes(">Capital</button>"), "the jump link still points at the loop");
});

test("an entry with no ventures, like a mental-health one, has no empty venture map or jump link", () => {
  const html = render({ ...trimmed, businesses: [] });
  assert.ok(!html.includes("Venture command map") && !html.includes(">Ventures</button>") && !html.includes('data-block="ventures"'));
  assert.ok(html.includes("Operating principles") && html.includes("Conversion pathway"));
  assert.deepEqual(numbers(html).filter((n) => /^\d+$/.test(n)), ["01", "02", "03"], "numbered with no gap");
});

test("an imported briefing may leave those sections out", () => {
  const body = { format: "command-center/v1", ownerEmail: "owner@example.test", entry: { ...entry(trimmed as CommandBriefing), updatedAt: undefined } };
  assert.equal(commandImportSchema.safeParse(body).success, true);
  assert.equal(commandImportSchema.safeParse({ ...body, entry: { ...body.entry, briefing: { ...trimmed, funnel: undefined } } }).success, false, "the sections that stay are still required");
});

const log = {
  title: "Example track", label: "Track", kicker: "Command log · next quarter", summary: "Why this track comes first.",
  groups: [{ heading: "Own the follow-up", kicker: "Ownership", items: ["Chase every action item.", "Escalate when there is no reply."] }, { heading: "Keep it short", items: ["One page per audience."] }],
};

test("a log section shows its kicker, summary, headed groups and items, numbered in order after the ventures", () => {
  const html = render({ ...trimmed, logs: [log] });
  for (const text of ["Example track", "Command log · next quarter", "Why this track comes first.", "Own the follow-up", "Ownership", "Chase every action item.", "Escalate when there is no reply.", "Keep it short", "One page per audience."]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.indexOf("Venture command map") < html.indexOf("Example track") && html.indexOf("Example track") < html.indexOf("Conversion pathway"));
  assert.deepEqual(numbers(html).filter((n) => /^\d+$/.test(n)), ["01", "02", "03", "04", "05"], "the log takes the next number and the rest follow");
});

test("a log gets a jump link, by its short label, right after Ventures", () => {
  const html = render({ ...trimmed, logs: [log, { ...log, title: "Second track", label: undefined }] });
  const jump = html.slice(html.indexOf('aria-label="Jump to a section"'), html.indexOf("</nav>"));
  assert.ok(jump.indexOf(">Ventures<") < jump.indexOf(">Track<") && jump.indexOf(">Track<") < jump.indexOf(">Second track<") && jump.indexOf(">Second track<") < jump.indexOf(">Funnel<"));
  assert.ok(html.includes('id="cc-log-example-track"'));
});

test("without logs nothing extra shows, and a log's shape is checked on import", () => {
  assert.ok(!render(trimmed).includes("cc-log-"));
  const body = (logs: unknown) => ({ format: "command-center/v1", ownerEmail: "owner@example.test", entry: { ...entry(trimmed as CommandBriefing), updatedAt: undefined, briefing: { ...trimmed, logs } } });
  assert.equal(commandImportSchema.safeParse(body([log])).success, true);
  assert.equal(commandImportSchema.safeParse(body([{ ...log, groups: [{ heading: "No items" }] }])).success, false);
});

const blockIds = (html: string) => Array.from(html.matchAll(/data-block="([^"]+)"/g), (m) => m[1]);
const titles = (html: string) => Array.from(html.matchAll(/<h3>([^<]+)<\/h3>/g), (m) => m[1]);
const noMission = { ...trimmed, northStar: undefined, objective: undefined } as CommandBriefing;

test("every section is a block with a drag grip, in the default order, ending with the private notes", () => {
  const html = render(full, { notes: "My notes" });
  assert.deepEqual(blockIds(html), ["north", "principles", "ventures", "cc-venture-example", "creative", "funnel", "diagnostics", "delegation", "capital", "loop", "success", "notes"]);
  assert.equal(blockIds(html).at(-1), "notes", "the notes are a block too, and last by default");
  assert.equal((html.match(/class="cc-grip"/g) ?? []).length, blockIds(html).length, "a grip on every block");
  assert.ok(html.includes('aria-label="Drag to move Operating principles"') && html.includes('data-testid="cc-rearrange"'));
  assert.ok(!html.includes("Move Operating principles up"), "the arrows only show while rearranging");
  assert.ok(!html.includes("cc-reset-order"), "nothing to reset in the default order");
});

test("a saved order puts the sections where they were left, and the numbering follows what is shown", () => {
  const html = render(noMission, { layout: ["diagnostics", "notes", "ventures", "funnel", "principles"] });
  assert.deepEqual(blockIds(html), ["diagnostics", "notes", "ventures", "cc-venture-example", "funnel", "principles"]);
  assert.deepEqual(titles(html), ["Signal → response", "Private field notes", "Venture command map", "Example", "Conversion pathway", "Operating principles"]);
  const numbered = Array.from(html.matchAll(/<h3>([^<]+)<\/h3><span class="cc-section-number">(\d+)<\/span>/g), (m) => [m[1], m[2]]);
  assert.deepEqual(numbered, [["Signal → response", "01"], ["Venture command map", "02"], ["Conversion pathway", "03"], ["Operating principles", "04"]]);
  assert.ok(html.includes("cc-reset-order"), "a changed order can be reset");
});

test("sections the saved order does not know about are not lost, and ones it names that are gone are ignored", () => {
  const html = render(noMission, { layout: ["success", "funnel", "principles", "gone"] });
  assert.deepEqual(blockIds(html), ["funnel", "diagnostics", "notes", "principles", "ventures", "cc-venture-example"], "each new one lands after the section that precedes it by default");
});

test("a saved order that still names the old attention block is not broken by it", () => {
  const html = render(noMission, { layout: ["attention", "ventures", "principles"] });
  assert.ok(!blockIds(html).includes("attention") && blockIds(html)[0] === "ventures");
});

test("two half-width sections sit side by side; one left alone takes the full width", () => {
  const paired = render(noMission);
  assert.equal((paired.match(/cc-block-half/g) ?? []).length, 2, "funnel + diagnostics");
  assert.match(paired, /data-block="principles" class="cc-block cc-block-full/, "principles has no half-width neighbour");
  const alone = render(noMission, { layout: ["ventures", "principles", "notes", "funnel", "diagnostics"] });
  assert.match(alone, /data-block="principles" class="cc-block cc-block-full/);
  assert.match(alone, /data-block="funnel" class="cc-block cc-block-half/);
  assert.match(alone, /data-block="diagnostics" class="cc-block cc-block-half/);
});

test("the attention plan is a compact donut and legend inside the venture map, with no separate section or gate tag", () => {
  const allocation = [{ name: "Identity", value: 60 }, { name: "Rest", value: 40 }];
  const html = render(noMission, { allocation });
  assert.ok(!html.includes('data-block="attention"') && !html.includes("Attention allocation</h3>") && !html.includes(">Attention</button>"));
  const ventures = html.slice(html.indexOf('id="cc-ventures"'));
  assert.ok(ventures.includes('class="cc-allocation"') && ventures.includes("Identity") && ventures.includes("60%") && ventures.includes("Edit allocation"));
  assert.ok(ventures.indexOf("cc-allocation") > ventures.indexOf("cc-lane"), "it sits under the venture lanes");
  assert.ok(!render(noMission).includes("cc-allocation"), "nothing is drawn when there is no allocation");
  assert.ok(!html.includes("cc-board-gate"), "the gate tag under the lanes is gone");
});

test("without ventures the attention plan stands alone when there is one, and is left out when there is none", () => {
  const bare = { ...noMission, businesses: [] };
  assert.ok(!blockIds(render(bare)).includes("attention"));
  assert.deepEqual(blockIds(render(bare, { allocation: [{ name: "All", value: 100 }] })).slice(0, 1), ["attention"]);
});

test("an entry without a briefing is a board too: its notes, and its attention plan only when it has one", () => {
  const plain = renderToStaticMarkup(<EntryBoard entry={{ ...entry(full), briefing: undefined, notes: "Plain notes" }} onEdit={() => {}} />);
  assert.deepEqual(blockIds(plain), ["notes"], "an essay log reads as just the essay");
  assert.ok(plain.includes("Plain notes") && !plain.includes('aria-label="Jump to a section"'));
  const planned = renderToStaticMarkup(<EntryBoard entry={{ ...entry(full), briefing: undefined, notes: "Plain notes", allocation: [{ name: "Focus", value: 100 }] }} onEdit={() => {}} />);
  assert.deepEqual(blockIds(planned), ["attention", "notes"]);
  const long = "Weekly Reflections Sync\n\nSeptember 13, 2026\n\n" + "A paragraph of the essay.\n\n".repeat(1200);
  const essay = renderToStaticMarkup(<EntryBoard entry={{ ...entry(full), briefing: undefined, notes: long }} onEdit={() => {}} />);
  assert.ok(essay.includes('<p class="cc-notes">Weekly Reflections Sync\n\nSeptember 13, 2026'), "paragraph breaks are kept as written");
});

test("the mission block shows only while the briefing has a north star or objective, and the venture map's objective follows", () => {
  const shown = render(full);
  assert.ok(shown.includes("Mission directive / north star") && shown.includes("Strategic objective") && blockIds(shown).includes("north"));
  const gone = render({ ...full, northStar: undefined, objective: undefined });
  assert.ok(!gone.includes("Mission directive") && !gone.includes("Strategic objective") && !blockIds(gone).includes("north"));
  const onlyStar = render({ ...full, objective: undefined });
  assert.ok(onlyStar.includes("Mission directive / north star") && onlyStar.includes("<h3>Focus</h3>"));
  assert.equal(commandImportSchema.safeParse({ format: "command-center/v1", ownerEmail: "owner@example.test", entry: { ...entry({ ...full, northStar: undefined, objective: undefined }), updatedAt: undefined } }).success, true);
});

test("two logs with the same title get their own ids", () => {
  const html = render({ ...trimmed, logs: [log, { ...log }] } as CommandBriefing);
  assert.ok(blockIds(html).includes("cc-log-example-track") && blockIds(html).includes("cc-log-example-track-2"));
});

test("a section with nothing in it is not shown: no signal responses, no funnel steps, no notes", () => {
  const emptied = render({ ...noMission, diagnostics: [] }, { notes: "" });
  assert.ok(!blockIds(emptied).includes("diagnostics") && !blockIds(emptied).includes("notes"));
  assert.ok(!emptied.includes("Signal → response") && !emptied.includes("Private field notes") && !emptied.includes("No notes added"));
  assert.ok(blockIds(emptied).includes("funnel"), "the conversion pathway stays");
  const noFunnel = render({ ...noMission, funnel: [] });
  assert.ok(!blockIds(noFunnel).includes("funnel") && !noFunnel.includes("Conversion pathway"));
  assert.ok(render(noMission, { notes: "Something" }).includes("Private field notes"), "notes show as soon as there are some");
});

test("with the signal section gone the conversion pathway is no longer left half-width, and numbering has no gap", () => {
  const html = render({ ...noMission, diagnostics: [] }, { notes: "" });
  assert.match(html, /data-block="funnel" class="cc-block cc-block-full/);
  const numbered = Array.from(html.matchAll(/<h3>([^<]+)<\/h3><span class="cc-section-number">(\d+)<\/span>/g), (m) => [m[1], m[2]]);
  assert.deepEqual(numbered, [["Operating principles", "01"], ["Venture command map", "02"], ["Conversion pathway", "03"]]);
});

test("the conversion pathway shows whatever steps the entry gives it, in order", () => {
  const html = render({ ...noMission, funnel: ["Lay the foundation", "Learn the material", "Drive the flagship project", "Decision"] });
  const steps = html.slice(html.indexOf('aria-label="Conversion pathway, first stage to last"'));
  const order = ["Lay the foundation", "Learn the material", "Drive the flagship project", "Decision"].map((s) => steps.indexOf(s));
  assert.ok(order.every((at, i) => at > -1 && (i === 0 || at > order[i - 1])));
});

test("every section has a collapse button, shown open by default, and the ones saved as folded come back folded", () => {
  const open = render(noMission);
  assert.equal((open.match(/class="cc-fold"/g) ?? []).length, blockIds(open).length, "a fold button on every block");
  assert.ok(open.includes('aria-label="Collapse Operating principles"') && open.includes('aria-expanded="true"'));
  assert.ok(!open.includes("cc-collapsed"));
  const folded = render(noMission, { notes: "My notes", collapsed: ["ventures", "notes", "gone"] });
  assert.match(folded, /data-block="ventures" class="cc-block cc-block-full cc-collapsed/);
  assert.match(folded, /data-block="notes" class="cc-block cc-block-full cc-collapsed/);
  assert.doesNotMatch(folded, /data-block="principles" class="[^"]*cc-collapsed/);
  assert.ok(folded.includes('aria-label="Expand Venture command map"') && folded.includes('aria-expanded="false"'));
});

test("a folded section keeps its heading in the page, so it can still be found, jumped to and expanded", () => {
  const html = render(noMission, { collapsed: ["ventures"] });
  assert.ok(html.includes("<h3>Venture command map</h3>") && html.includes('id="cc-ventures"'));
  assert.ok(html.includes(">Ventures</button>"), "its jump link is still there");
  const board = readFileSync(new URL("./entry-board.tsx", import.meta.url), "utf8");
  assert.ok(board.includes("const jumpTo = (id: string, anchor: string) =>") && board.includes("commit({ collapsed: collapsedIds.filter(other => other !== id) })"), "jumping to a folded section opens it first");
  const css = readFileSync(new URL("./command-center.css", import.meta.url), "utf8");
  assert.ok(css.includes(".cc-block.cc-collapsed > .cc-panel > :not(.cc-section-heading) { display:none; }"));
});

test("tapping a section's grip opens a pen and trash menu, and its trash deletes only that section, never the whole entry", () => {
  const html = render(noMission);
  assert.ok(html.includes('aria-haspopup="menu"') && html.includes('aria-expanded="false"'));
  assert.ok(!html.includes('role="menu"') && !html.includes("cc-grip-menu"), "nothing is open on load");
  const board = readFileSync(new URL("./entry-board.tsx", import.meta.url), "utf8");
  assert.ok(board.includes("onClick={() => setMenuId(current => current === block.id ? null : block.id)}"));
  assert.ok(board.includes('aria-label="Edit entry"') && board.includes("aria-label={`Delete ${block.label}`}") && board.includes("<Pencil") && board.includes("<Trash2"));
  assert.ok(board.includes("onRemoveSection(block.id, block.label);") && !board.includes("onDelete"), "the menu has no way to delete the entry");
  assert.ok(board.includes('e.key === "Escape"') && board.includes('closest?.(".cc-grip-menu, .cc-grip")'), "closes on Escape or a tap elsewhere");
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("onRemoveSection={(blockId, label) => void deleteSection(selected, blockId, label)}"));
  assert.ok(page.includes("removeSection.mutateAsync({ id: entry.id, blockId, label })"));
  assert.ok(page.includes("<Trash2 size={13} />Delete entry</button>"), "deleting the whole entry is its own, clearly named button");
});

test("a section in the Recycled bin is not shown, and everything else in the entry is", () => {
  const shown = blockIds(render(noMission));
  const html = render(noMission, { recycledSections: ["principles", "gone"] });
  assert.deepEqual(blockIds(html), shown.filter(id => id !== "principles"));
  assert.ok(!html.includes("Operating principles</h3>") && !html.includes(">Principles</button>"), "nor its jump link");
  assert.ok(html.includes("Venture command map") && html.includes("Conversion pathway"));
});

test("editing or deleting offers a 15 second Undo toast; a delete is undone from the Recycled bin, and delete no longer asks first", () => {
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("duration: 15000") && page.includes('<ToastAction altText="Undo"'));
  assert.ok(page.includes('offerUndo("Entry deleted", undoDelete(recycledId))') && page.includes("offerUndo(`“${label}” deleted`, undoDelete(recycledId))"));
  assert.ok(page.includes("const undoDelete = (recycledId: number) => async () => (await restoreRecycled.mutateAsync(recycledId)).entry;"), "Undo also takes it out of the bin");
  assert.ok(page.includes("onClick={() => void undoWith(undoEdit(before))}") && page.includes("await restore.mutateAsync(entry);") && !page.includes("AlertDialog"));
  const hook = readFileSync(new URL("./use-command-entries.ts", import.meta.url), "utf8");
  assert.ok(hook.includes('apiRequest("PUT", `/api/command-center/${encodeURIComponent(entry.id)}/restore`, entry)'));
  assert.ok(hook.includes('apiRequest("POST", `/api/command-center/recycled/${recycledId}/restore`)'));
});

test("the widget order is remembered on the entry in the account: saved on close, reported if it fails, and kept through an undo", () => {
  const board = readFileSync(new URL("./entry-board.tsx", import.meta.url), "utf8");
  assert.ok(board.includes('window.addEventListener("pagehide", flush)') && board.includes('document.addEventListener("visibilitychange", onHide)'), "a move just before closing the tab is sent");
  const hook = readFileSync(new URL("./use-command-entries.ts", import.meta.url), "utf8");
  assert.ok(hook.includes("{ layout, collapsed }, { keepalive: true }"), "and survives the page going away");
  assert.ok(hook.includes('title: "Could not save the section order"'), "a failed save is not silent");
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("{ ...previous, layout: current.layout, collapsed: current.collapsed, recycledSections: current.recycledSections }"), "undoing an edit does not roll the order back");
});

test("the log lists each date once, as just the date, and a date holds the four categories as tabs", () => {
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  const cell = page.slice(page.indexOf("<button key={d}"), page.indexOf("</button>", page.indexOf("<button key={d}")));
  assert.ok(cell.includes("formatDate(d)") && cell.includes("onClick={() => pickDate(d)}") && !cell.includes("<strong>") && !cell.includes("entry.title"));
  assert.ok(page.includes("const dates = entryDates(all);") && page.includes("{dates.map(d =>"), "one cell per date, not per entry");
  assert.ok(page.includes('className="cc-categories cc-day-tabs"') && page.includes("onClick={() => pickCategory(c.id)}"), "the categories are tabs inside the chosen date");
  assert.ok(page.includes("const inDay = dayEntries(all, activeDate, category);") && page.includes("<EntryBoard entry={selected}"), "the tab shows that date's entry");
  assert.ok(page.includes("openEditor(undefined, activeDate)") && page.includes("There is no {categoryLabel.toLowerCase()} entry for this date"), "an empty category offers to add one on that date");
  const form = readFileSync(new URL("./entry-form.tsx", import.meta.url), "utf8");
  assert.ok(form.includes("date: date ?? localDate()"), "a new entry can start on the date being viewed");
});

test("the page shows the board for the entry on screen and saves its order on its own route, not with the entry text", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const page = read("../../pages/command-center.tsx");
  assert.ok(page.includes("<EntryBoard entry={selected} onEdit={() => openEditor(selected)} onRemoveSection={(blockId, label) => void deleteSection(selected, blockId, label)} onLayoutChange={(id, view) => layout.mutate({ id, ...view })} />"));
  assert.ok(page.indexOf("<motion.article key={selected.id}") < page.indexOf("<EntryBoard"), "the board is keyed by the entry, so each entry starts from its own saved order");
  const hook = read("./use-command-entries.ts");
  assert.ok(hook.includes("`/api/command-center/${encodeURIComponent(id)}/layout`") && hook.includes("{ layout, collapsed }"));
  const board = read("./entry-board.tsx");
  assert.ok(board.includes("draggable") && board.includes("onDragStart") && board.includes("onDrop") && board.includes("aria-label={`Move ${block.label} up`}"), "drag on desktop, arrows for touch");
});

test("the Financial strategy category uses a dollar sign icon", () => {
  const categories = readFileSync(new URL("./categories.ts", import.meta.url), "utf8");
  assert.ok(categories.includes('code: "01 / CAPITAL", icon: DollarSign }') && !categories.includes("Wallet"));
});

test("the planning targets are one row of three columns, across the full board width like every other section", () => {
  const metrics = [{ label: "One", value: "$1", context: "a" }, { label: "Two", value: "$2", context: "b" }, { label: "Three", value: "$3", context: "c" }];
  const html = render({ ...trimmed, metrics });
  assert.match(html, /data-block="metrics" class="cc-block cc-block-full( |")/, "a full-width block");
  assert.ok(!html.includes("cc-block-narrow"), "not squeezed to a fraction of the width any more");
  assert.equal((html.match(/class="cc-metric"/g) ?? []).length, 3);
  const css = readFileSync(new URL("./command-center.css", import.meta.url), "utf8");
  assert.ok(css.includes(".cc-metrics { display:grid; grid-template-columns:repeat(3,minmax(0,1fr));"), "three columns, so three targets share one row");
  assert.ok(!css.includes("cc-block-narrow"), "and no narrow-widget styles left to shrink the type");
  assert.ok(css.includes("@media (max-width:600px) { .cc-metrics { grid-template-columns:1fr; } }"), "stacked on a phone");
});

test("the Command Center says it is the strategic planning journal, in a tag under the title, above the unchanged subheader copy", () => {
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  const hero = page.slice(page.indexOf('<header className="cc-hero">'), page.indexOf("</header>"));
  const title = hero.indexOf("<h1>Command Center</h1>"), tag = hero.indexOf('data-testid="cc-tag"'), copy = hero.indexOf("Step above the day-to-day.");
  assert.ok(title > 0 && tag > title && copy > tag, "title, then the tag, then the copy");
  assert.ok(hero.includes("Strategic planning journal</span>"));
  assert.ok(hero.includes("Step above the day-to-day. Debrief the decisions, trade-offs, and next moves that shape your macro goals."), "the copy is as it was");
  assert.ok(readFileSync(new URL("./command-center.css", import.meta.url), "utf8").includes(".cc-tag { display:inline-flex;"));
});

test("the Overview button and the category tabs share a sticky header, so they stay in view while an entry scrolls", () => {
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  const head = page.slice(page.indexOf('<div className="cc-sticky-head">'), page.indexOf("</nav></div>}", page.indexOf('<div className="cc-sticky-head">')));
  assert.ok(head.includes("cc-overview-button") && head.includes('className="cc-categories cc-day-tabs"'), "both are inside it");
  assert.ok(page.indexOf("<DayOverviewPanel") > page.indexOf('<div className="cc-sticky-head">'), "the content that scrolls comes after it");
  const css = readFileSync(new URL("./command-center.css", import.meta.url), "utf8");
  assert.ok(css.includes(".cc-sticky-head { position:sticky; top:64px; z-index:30;"), "pinned under the 64px top bar");
  assert.ok(css.includes("background:var(--cc-bg)"), "opaque, so scrolling content does not show through");
  assert.ok(/@media \(max-width:767px\) \{\s*\.cc-sticky-head \{ top:0;/.test(css), "pinned to the top on a phone, where there is no top bar");
  assert.ok(css.includes(".cc-sticky-head .cc-overview-button small, .cc-sticky-head .cc-category small { display:none; }"), "and made compact there");
  assert.ok(!/\.command-center[^{]*\{[^}]*overflow\s*:\s*(hidden|auto)/.test(css), "no scroll container above it that would stop it sticking");
});

test("ventures can be Primary, Secondary and Backup: they get the lane colours and order Protect, Resolve and Optionality had", () => {
  const venture = (name: string, status: string) => ({ name, role: "Role", status, thesis: "T", pros: [], cons: [], actions: [], decision: "D" });
  const html = render({ ...trimmed, businesses: [venture("GPR", "Backup"), venture("MailWisp", "Secondary"), venture("Apple", "Primary")] });
  const lanes = Array.from(html.matchAll(/class="cc-lane tone-(\w+)"[^>]*><div class="cc-lane-head"><span>([^<]+)<\/span>/g), m => [m[2], m[1]]);
  assert.deepEqual(lanes, [["Primary", "protect"], ["Secondary", "resolve"], ["Backup", "option"]], "Primary, then Secondary, then Backup, however they were listed");
  const old = render({ ...trimmed, businesses: [venture("A", "Optionality"), venture("B", "Protect"), venture("C", "Resolve")] });
  assert.deepEqual(Array.from(old.matchAll(/class="cc-lane tone-(\w+)"/g), m => m[1]), ["protect", "resolve", "option"], "the old words still work");
});

test("a log's groups sit in two condensed columns, stacking on a narrow screen", () => {
  const groups = ["Ownership", "Impedance project", "Desense Project", "Leadership"].map(heading => ({ heading, items: ["One thing.", "Another."] }));
  const html = render({ ...trimmed, logs: [{ title: "Apple promotion track", summary: "Why.", groups }] });
  const wrapper = html.slice(html.indexOf('<div class="cc-log-groups">'), html.indexOf("</div></section>", html.indexOf('<div class="cc-log-groups">')));
  assert.equal((wrapper.match(/<article class="cc-business"/g) ?? []).length, 4, "every group is inside the two-column wrapper");
  assert.ok(wrapper.indexOf("Ownership") < wrapper.indexOf("Impedance project") && wrapper.indexOf("Desense Project") < wrapper.indexOf("Leadership"), "in the order given");
  const css = readFileSync(new URL("./command-center.css", import.meta.url), "utf8");
  assert.ok(css.includes(".cc-log-groups { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }"));
  assert.ok(css.includes(".cc-log-groups .cc-business { margin:0; padding:12px 14px; }") && css.includes(".cc-log-groups .cc-business h4 { font-size:20px;"), "tighter cards and titles");
  assert.ok(css.includes("@media (max-width:900px) { .cc-log-groups { grid-template-columns:1fr; } }"));
});

test("each venture is its own block under the map, so it folds, moves, edits and deletes on its own", () => {
  const venture = (name: string, status: string) => ({ name, role: "Role", status, thesis: "Thesis", pros: ["P"], cons: ["C"], actions: ["A"], decision: "D" });
  const businesses = [venture("Apple", "Primary"), venture("MailWisp", "Secondary"), venture("GPR", "Backup")];
  const html = render({ ...noMission, businesses });
  assert.deepEqual(blockIds(html).slice(0, 5), ["principles", "ventures", "cc-venture-apple", "cc-venture-mailwisp", "cc-venture-gpr"]);
  const map = html.slice(html.indexOf('data-block="ventures"'), html.indexOf('data-block="cc-venture-apple"'));
  assert.ok(map.includes("cc-lane") && !map.includes("Decision gate"), "the map keeps the lanes and donut; the detail is not in it");
  assert.ok(html.includes('id="cc-venture-apple"') && html.includes('aria-label="Collapse Apple"') && html.includes('aria-label="Drag to move GPR"'));
  const folded = render({ ...noMission, businesses }, { collapsed: ["cc-venture-mailwisp"] });
  assert.match(folded, /data-block="cc-venture-mailwisp" class="[^"]*cc-collapsed/);
  assert.doesNotMatch(folded, /data-block="cc-venture-apple" class="[^"]*cc-collapsed/);
  const deleted = render({ ...noMission, businesses }, { recycledSections: ["cc-venture-apple"] });
  assert.ok(!blockIds(deleted).includes("cc-venture-apple") && blockIds(deleted).includes("cc-venture-gpr") && blockIds(deleted).includes("ventures"));
  assert.deepEqual(numbers(html).filter(n => /^\d+$/.test(n)), ["01", "02", "03", "04"], "principles, map, funnel and signals are numbered; the ventures are not");
});
