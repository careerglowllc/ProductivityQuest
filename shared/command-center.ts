import { z } from "zod";

export const commandCategories = ["finance", "mental-health", "fitness", "relationships"] as const;
export const commandCategoryLabels: Record<(typeof commandCategories)[number], string> = {
  finance: "Financial strategy", "mental-health": "Mental health", fitness: "Physical fitness", relationships: "Relationships",
};
export const allocationSchema = z.object({
  name: z.string().min(1).max(80),
  value: z.number().min(0).max(100),
});
export const commandEntryInput = z.object({
  category: z.enum(commandCategories),
  title: z.string().trim().min(1).max(160),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
    const d = new Date(`${v}T12:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Choose a valid date"),
  notes: z.string().max(40000),
  allocation: z.array(allocationSchema).max(5).refine(a => !a.length || Math.abs(a.reduce((s, v) => s + v.value, 0) - 100) < 0.01, "Allocation must total 100%"),
});
export type CommandEntryInput = z.infer<typeof commandEntryInput>;
export type BusinessBranch = {
  name: string; role: string; status: string; thesis: string;
  pros: string[]; cons: string[]; actions: string[]; decision: string;
};
export type BriefingLog = {
  title: string; label?: string; kicker?: string; summary: string;
  groups: { heading: string; kicker?: string; items: string[] }[];
};
export type CommandBriefing = {
  // The mission block shows only when one of these is set.
  northStar?: string;
  objective?: string;
  principles: string[];
  metrics: { label: string; value: string; context: string }[];
  businesses: BusinessBranch[];
  // Free-form log sections (a titled summary plus headed lists), shown after the venture map.
  logs?: BriefingLog[];
  // These sections can be left out of an entry; the page only shows the ones that are there.
  creativeSprint?: { budget: string; deliverables: string[]; concepts: string[]; avoid: string[] };
  funnel: string[];
  diagnostics: { signal: string; interpretation: string }[];
  delegation?: { own: string[]; delegate: string[]; learn: string[]; screening: string[] };
  capitalLadder?: string[];
  compoundCycle?: string[];
  success?: string[];
};
export type CommandEntry = CommandEntryInput & {
  id: string; updatedAt: string; briefing?: CommandBriefing;
  // Order of the entry's sections as the user arranged them (block ids), and the ones folded down to their heading;
  // both save on their own, not with the entry text.
  layout?: string[];
  collapsed?: string[];
  // Sections deleted from the entry (block ids); they wait in the Recycled bin until restored.
  recycledSections?: string[];
};
const blockIds = z.array(z.string().max(60)).max(60);
export const commandLayoutInput = z.object({ layout: blockIds, collapsed: blockIds.optional() });

// The Recycled bin keeps this many deleted entries and sections per account; past it the oldest go.
export const COMMAND_RECYCLE_CAP = 3000;
export type RecycledItem = {
  id: number; kind: "entry" | "section"; entryId: string; blockId: string | null;
  label: string; entryTitle: string; entryDate: string; category: CommandEntry["category"]; deletedAt: string;
};
export const commandSectionRecycleInput = z.object({ label: z.string().trim().min(1).max(160) });
export const blockIdPattern = /^[a-zA-Z0-9_-]{1,60}$/;

const shortText = z.string().max(2000);
const textList = z.array(shortText).max(50);
export const commandBriefingSchema: z.ZodType<CommandBriefing> = z.object({
  northStar: shortText.optional(), objective: shortText.optional(), principles: textList,
  metrics: z.array(z.object({ label: shortText, value: shortText, context: shortText })).max(20),
  businesses: z.array(z.object({
    name: shortText, role: shortText, status: shortText, thesis: shortText,
    pros: textList, cons: textList, actions: textList, decision: shortText,
  })).max(20),
  logs: z.array(z.object({
    title: shortText, label: z.string().max(40).optional(), kicker: shortText.optional(), summary: z.string().max(4000),
    groups: z.array(z.object({ heading: shortText, kicker: shortText.optional(), items: textList })).max(20),
  })).max(10).optional(),
  creativeSprint: z.object({ budget: shortText, deliverables: textList, concepts: textList, avoid: textList }).optional(),
  funnel: textList,
  diagnostics: z.array(z.object({ signal: shortText, interpretation: shortText })).max(30),
  delegation: z.object({ own: textList, delegate: textList, learn: textList, screening: textList }).optional(),
  capitalLadder: textList.optional(), compoundCycle: textList.optional(), success: textList.optional(),
});
export const commandImportSchema = z.object({
  format: z.literal("command-center/v1"),
  ownerEmail: z.string().email(),
  entry: commandEntryInput.extend({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    briefing: commandBriefingSchema.optional(),
  }),
});
// An entry exactly as it was, put back by Undo after an edit or a delete.
export const commandRestoreSchema = commandImportSchema.shape.entry.extend({
  updatedAt: z.string().max(40), layout: blockIds.optional(), collapsed: blockIds.optional(), recycledSections: blockIds.optional(),
});

// A date's Overview: how its attention is weighted across the four categories (percent, totalling 100) and, optionally,
// a one-line goal for each category in place of the one taken from that day's entry.
export const commandDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, "Choose a valid date");
const weight = z.number().min(0).max(100);
export const dayOverviewInput = z.object({
  weights: z.object({ finance: weight, "mental-health": weight, fitness: weight, relationships: weight })
    .refine(w => Math.abs(w.finance + w["mental-health"] + w.fitness + w.relationships - 100) < 0.01, "Priorities must total 100%"),
  goals: z.object({
    finance: z.string().trim().max(300), "mental-health": z.string().trim().max(300), fitness: z.string().trim().max(300), relationships: z.string().trim().max(300),
  }).partial().optional(),
});
export type DayOverviewInput = z.infer<typeof dayOverviewInput>;
export type DayOverview = DayOverviewInput & { updatedAt: string };

// How the Overview's chart widgets are arranged for the account: their order, and the ones folded down to a heading.
export const overviewLayoutInput = z.object({ order: z.array(z.string().max(30)).max(10), collapsed: z.array(z.string().max(30)).max(10) });
export type OverviewLayout = z.infer<typeof overviewLayoutInput>;
