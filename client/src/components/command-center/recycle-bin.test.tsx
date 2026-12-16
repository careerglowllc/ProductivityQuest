import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { RecycledItem } from "@shared/command-center";
import { RecycleBin } from "./recycle-bin";
import { serverMessage } from "./use-command-entries";

const items: RecycledItem[] = [
  { id: 7, kind: "section", entryId: "finance-2026-12-16", blockId: "principles", label: "Operating principles", entryTitle: "Financial Strategy", entryDate: "2026-12-16", category: "finance", deletedAt: "2026-12-16T22:00:00.000Z" },
  { id: 3, kind: "entry", entryId: "fitness-2026-12-16", blockId: null, label: "Take the weightlifting seriously", entryTitle: "Take the weightlifting seriously", entryDate: "2026-12-16", category: "fitness", deletedAt: "2026-12-16T21:00:00.000Z" },
];
const render = (props: Partial<Parameters<typeof RecycleBin>[0]> = {}) =>
  renderToStaticMarkup(<RecycleBin items={items} onRestore={() => {}} onClose={() => {}} {...props} />);

test("the Recycled bin lists deleted entries and sections, newest first, each with a Restore button", () => {
  const html = render();
  assert.ok(html.includes("<h3 id=\"cc-bin-title\">Recycled</h3>") && html.includes("2 / 3,000"));
  assert.ok(html.indexOf("Operating principles") < html.indexOf("Take the weightlifting seriously"), "in the order given");
  assert.ok(html.includes("Section · Financial strategy") && html.includes("Entry · Physical fitness"));
  assert.ok(html.includes("From “Financial Strategy”"), "a section says which entry it came from");
  assert.ok(html.includes('aria-label="Restore Operating principles"') && html.includes('aria-label="Restore Take the weightlifting seriously"'));
  assert.ok(html.includes("up to 3,000"), "says how much it keeps");
});

test("while one item restores its button says so, and an empty or failed bin says that instead", () => {
  assert.ok(render({ restoringId: 7 }).includes("Restoring…"));
  assert.ok(render({ items: [] }).includes("Nothing recycled."));
  assert.ok(render({ error: true }).includes("could not be loaded"));
  assert.ok(render({ loading: true }).includes("Loading…"));
});

test("the strategy log has a Recycled button with a trash icon that opens the bin in place of the entry", () => {
  const page = readFileSync(new URL("../../pages/command-center.tsx", import.meta.url), "utf8");
  const button = page.slice(page.indexOf('className={`cc-bin-button'), page.indexOf("</button>", page.indexOf('className={`cc-bin-button')));
  assert.ok(button.includes("<Trash2 aria-hidden size={14} />Recycled") && button.includes("setBinOpen(open => !open)"));
  assert.ok(page.includes("{binOpen ? <RecycleBin items={recycled.data ?? []}"), "the bin replaces the entry view");
  assert.ok(page.includes("show((await restoreRecycled.mutateAsync(item.id)).entry);"), "restoring shows what came back");
  assert.ok(page.includes('description: serverMessage(error) ?? "Please try again."'), "and explains when it cannot");
});

test("the server's reason for a failed restore is shown to the user", () => {
  assert.equal(serverMessage(new Error('409: {"message":"Restore the entry “Strategy” first; this section belongs to it."}')), "Restore the entry “Strategy” first; this section belongs to it.");
  assert.equal(serverMessage(new Error("500: Internal Server Error")), undefined);
  assert.equal(serverMessage("nope"), undefined);
});
